import { useEffect } from 'react';
import {
  flushPersistedState,
  useTelemetryStore,
  type AcpAvailableModel,
  type AcpConfigOption,
  type ActiveDiff,
  type DiffLine,
} from '../store/useTelemetryStore';

const DEFAULT_BRIDGE_PORT = 4317;
const PLACEHOLDER_PATH = '/workspace/project';

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

function isSafeAutoToolKind(kind: string, title: string): boolean {
  const k = kind.toLowerCase();
  const t = title.toLowerCase();
  if (
    k.includes('execute') ||
    k.includes('shell') ||
    k.includes('command') ||
    k.includes('delete') ||
    k.includes('terminal') ||
    t.includes('run_command') ||
    t.includes('execute') ||
    t.includes('delete')
  ) {
    return false;
  }
  return (
    k.includes('read') ||
    k.includes('search') ||
    k.includes('fetch') ||
    k.includes('edit') ||
    k.includes('write') ||
    k.includes('think') ||
    k === 'other' ||
    k === ''
  );
}

function extractOutputTail(update: Record<string, unknown>): string | undefined {
  const rawOutput = update.rawOutput;
  if (typeof rawOutput === 'string' && rawOutput.trim()) {
    return rawOutput.trim().split(/\r?\n/).slice(-4).join('\n').slice(-320);
  }
  if (rawOutput && typeof rawOutput === 'object') {
    const obj = rawOutput as Record<string, unknown>;
    const text = obj.output ?? obj.stdout ?? obj.text ?? obj.message;
    if (typeof text === 'string' && text.trim()) {
      return text.trim().split(/\r?\n/).slice(-4).join('\n').slice(-320);
    }
  }
  const content = update.content;
  if (Array.isArray(content)) {
    const texts = content
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const c = (item as Record<string, unknown>).content as
          | Record<string, unknown>
          | undefined;
        return typeof c?.text === 'string'
          ? c.text
          : typeof (item as Record<string, unknown>).text === 'string'
            ? String((item as Record<string, unknown>).text)
            : '';
      })
      .filter(Boolean);
    if (texts.length > 0) {
      return texts.join('\n').trim().split(/\r?\n/).slice(-4).join('\n').slice(-320);
    }
  }
  return undefined;
}

function extractDiffFromToolCall(update: Record<string, unknown>): ActiveDiff | null {
  const kind = String(update.kind ?? '').toLowerCase();
  const title = String(update.title ?? update.name ?? '');
  const rawInput = update.rawInput as Record<string, unknown> | undefined;

  // Check ACP content array for diff items ({ type: 'diff', path, oldText, newText })
  const content = update.content;
  if (Array.isArray(content)) {
    for (const item of content) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (rec.type === 'diff' && typeof rec.path === 'string') {
        const oldLines = typeof rec.oldText === 'string' ? rec.oldText.split(/\r?\n/) : [];
        const newLines = typeof rec.newText === 'string' ? rec.newText.split(/\r?\n/) : [];
        const lines: DiffLine[] = [
          ...oldLines.slice(0, 30).map((l, i) => ({
            lineNum: i + 1,
            type: 'remove' as const,
            content: l,
          })),
          ...newLines.slice(0, 30).map((l, i) => ({
            lineNum: i + 1,
            type: 'add' as const,
            content: l,
          })),
        ];
        return {
          filePath: rec.path,
          additions: newLines.length,
          deletions: oldLines.length,
          lines,
        };
      }
    }
  }

  // Fallback: inspect rawInput for file edit/write tool calls
  if (
    rawInput &&
    (kind.includes('edit') ||
      kind.includes('write') ||
      title.toLowerCase().includes('edit') ||
      title.toLowerCase().includes('write'))
  ) {
    const filePath = String(
      rawInput.Path ?? rawInput.path ?? rawInput.filePath ?? rawInput.TargetFile ?? ''
    );
    if (!filePath) return null;
    const oldText = String(rawInput.Target ?? rawInput.oldText ?? rawInput.old_string ?? '');
    const newText = String(
      rawInput.Replacement ?? rawInput.Content ?? rawInput.newText ?? rawInput.new_string ?? ''
    );
    if (!oldText && !newText) return null;
    const oldLines = oldText ? oldText.split(/\r?\n/) : [];
    const newLines = newText ? newText.split(/\r?\n/) : [];
    const lines: DiffLine[] = [
      ...oldLines.slice(0, 25).map((l, i) => ({
        lineNum: i + 1,
        type: 'remove' as const,
        content: l,
      })),
      ...newLines.slice(0, 25).map((l, i) => ({
        lineNum: i + 1,
        type: 'add' as const,
        content: l,
      })),
    ];
    return {
      filePath,
      additions: newLines.length,
      deletions: oldLines.length,
      lines,
    };
  }

  return null;
}

interface PendingTurnState {
  startedAt: number;
  lastTickAt: number;
  inputTokens: number;
  estimatedInputAdded: number;
  estimatedOutputAdded: number;
  estimatedThinkingAdded: number;
  accepted: boolean;
  reportedUsage: boolean;
  hadError: boolean;
}

class LiveAcpClientManager {
  private ws: WebSocket | null = null;
  private bridgeUrl = `ws://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
  private reconnectTimer: number | null = null;
  private activeTimeTimer: number | null = null;
  private reconnectAttempts = 0;
  private pendingPermissionRpcs = new Map<string, Array<number | string>>();
  private streamingMsgIds = new Map<string, boolean>();
  private activeThoughtStepIds = new Map<string, string>();
  private activeTurns = new Map<string, PendingTurnState>();
  private started = false;

  // rAF-batched streaming delta buffers
  private pendingMsgChunks = new Map<string, string>();
  private pendingThoughtChunks = new Map<string, { stepId: string; text: string }>();
  private flushRafId: number | null = null;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.startActiveTimeTicker();
    window.addEventListener('beforeunload', this.handleBeforeUnload);
    void this.resolveBridgeUrlAndConnect();
  }

  private handleBeforeUnload = (): void => {
    flushPersistedState();
  };

  private startActiveTimeTicker(): void {
    if (this.activeTimeTimer !== null) return;
    this.activeTimeTimer = window.setInterval(() => {
      if (this.activeTurns.size === 0) return;
      const now = Date.now();
      const store = useTelemetryStore.getState();
      for (const [chatId, turn] of this.activeTurns.entries()) {
        if (!turn.accepted) continue;
        const delta = now - turn.lastTickAt;
        if (delta > 0) {
          turn.lastTickAt = now;
          store.addSessionTokens({ activeTimeMs: delta }, chatId);
        }
      }
    }, 1000);
  }

  private async resolveBridgeUrlAndConnect(): Promise<void> {
    if (window.electronAPI?.getBridgeConfig) {
      try {
        const cfg = await window.electronAPI.getBridgeConfig();
        if (typeof cfg.port === 'number' && cfg.port > 0) {
          const tokenParam = cfg.token ? `/?token=${encodeURIComponent(cfg.token)}` : '';
          this.bridgeUrl = `ws://127.0.0.1:${cfg.port}${tokenParam}`;
        }
      } catch {
        // fallback to default port
      }
    }
    this.connect();
  }

  stop(): void {
    this.started = false;
    this.flushAllDeltas();
    flushPersistedState();
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    if (this.activeTimeTimer !== null) {
      window.clearInterval(this.activeTimeTimer);
      this.activeTimeTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    useTelemetryStore.getState().setBridgeConnected(false);
  }

  private clearAllTransientMaps(): void {
    this.pendingMsgChunks.clear();
    this.pendingThoughtChunks.clear();
    this.streamingMsgIds.clear();
    this.activeThoughtStepIds.clear();
    this.pendingPermissionRpcs.clear();
    this.activeTurns.clear();
  }

  private connect(): void {
    if (!this.started) return;
    try {
      const ws = new WebSocket(this.bridgeUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        useTelemetryStore.getState().setBridgeConnected(true);
        const activeId = useTelemetryStore.getState().activeSessionId;
        this.warmupChat(activeId);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as Record<string, unknown>;
          this.handleBridgeEvent(payload);
        } catch {
          // ignore malformed bridge frame
        }
      };

      ws.onclose = () => {
        this.ws = null;
        useTelemetryStore.getState().setBridgeConnected(false);
        this.flushAllDeltas();
        const store = useTelemetryStore.getState();
        for (const [chatId] of this.activeTurns.entries()) {
          store.appendSessionMessage(
            'error',
            'Bridge connection closed unexpectedly while running.',
            chatId
          );
          store.forceResetSession(chatId);
        }
        this.clearAllTransientMaps();
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose handles reconnect gracefully
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (!this.started) return;
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(8000, 1200 * Math.pow(1.4, this.reconnectAttempts++));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private scheduleFlush(): void {
    if (this.flushRafId !== null) return;
    this.flushRafId = window.requestAnimationFrame(() => {
      this.flushRafId = null;
      this.flushAllDeltas();
    });
  }

  private flushAllDeltas(): void {
    if (this.flushRafId !== null) {
      window.cancelAnimationFrame(this.flushRafId);
      this.flushRafId = null;
    }

    const store = useTelemetryStore.getState();

    if (this.pendingThoughtChunks.size > 0) {
      for (const [chatId, entry] of this.pendingThoughtChunks.entries()) {
        if (!entry.text) continue;
        store.appendSessionThoughtChunk(entry.stepId, entry.text, chatId);
        const turn = this.activeTurns.get(chatId);
        if (turn && !turn.reportedUsage) {
          const est = estimateTokens(entry.text);
          turn.estimatedThinkingAdded += est;
          store.addSessionTokens({ thinkingTokens: est }, chatId);
        }
      }
      this.pendingThoughtChunks.clear();
    }

    if (this.pendingMsgChunks.size > 0) {
      for (const [chatId, text] of this.pendingMsgChunks.entries()) {
        if (!text) continue;
        if (!this.streamingMsgIds.get(chatId)) {
          this.streamingMsgIds.set(chatId, true);
          store.appendSessionMessage('assistant', text, chatId);
        } else {
          store.appendToLastAssistantMessage(text, chatId);
        }
        const turn = this.activeTurns.get(chatId);
        if (turn && !turn.reportedUsage) {
          const est = estimateTokens(text);
          turn.estimatedOutputAdded += est;
          store.addSessionTokens({ outputTokens: est }, chatId);
        }
      }
      this.pendingMsgChunks.clear();
    }
  }

  private markTurnAccepted(chatId: string): void {
    const turn = this.activeTurns.get(chatId);
    if (!turn || turn.accepted) return;
    turn.accepted = true;
    const now = Date.now();
    turn.lastTickAt = now;
    turn.estimatedInputAdded = turn.inputTokens;
    const initialElapsed = Math.max(0, now - turn.startedAt);
    useTelemetryStore.getState().addSessionTokens(
      {
        requests: 1,
        inputTokens: turn.inputTokens,
        activeTimeMs: initialElapsed,
      },
      chatId
    );
  }

  private finalizeTurn(chatId: string, succeeded: boolean): void {
    const turn = this.activeTurns.get(chatId);
    if (!turn) return;
    this.activeTurns.delete(chatId);

    const store = useTelemetryStore.getState();
    const now = Date.now();

    if (succeeded && !turn.accepted) {
      store.addSessionTokens(
        {
          requests: 1,
          inputTokens: turn.inputTokens,
          activeTimeMs: Math.max(0, now - turn.startedAt),
        },
        chatId
      );
    } else if (turn.accepted) {
      const remaining = Math.max(0, now - turn.lastTickAt);
      if (remaining > 0) {
        store.addSessionTokens({ activeTimeMs: remaining }, chatId);
      }
    }
    flushPersistedState();
  }

  warmupChat(chatId: string): void {
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === chatId);
    if (!sess) return;
    if (!sess.workspacePath || sess.workspacePath === PLACEHOLDER_PATH) return;

    const enabledMcps = store.mcpServers
      .filter((m) => m.enabled)
      .map((m) => ({ name: m.name, command: m.command }));

    this.send({
      type: 'warmup',
      chatId,
      cwd: sess.workspacePath,
      mcpServers: enabledMcps,
    });
  }

  sendPrompt(chatId: string, text: string): boolean {
    this.flushAllDeltas();
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === chatId);
    if (!sess) return false;
    if (sess.agentState !== 'IDLE') return false;

    const enabledMcps = store.mcpServers
      .filter((m) => m.enabled)
      .map((m) => ({ name: m.name, command: m.command }));

    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
    this.pendingPermissionRpcs.delete(chatId);

    const now = Date.now();
    this.activeTurns.set(chatId, {
      startedAt: now,
      lastTickAt: now,
      inputTokens: estimateTokens(text),
      estimatedInputAdded: 0,
      estimatedOutputAdded: 0,
      estimatedThinkingAdded: 0,
      accepted: false,
      reportedUsage: false,
      hadError: false,
    });

    store.clearSessionApprovals(chatId);
    store.appendSessionMessage('user', text, chatId);
    store.setSessionAgentState('THINKING', chatId);
    store.appendSessionRunLog('SYS', `> ${text}`, chatId);

    const ok = this.send({
      type: 'prompt',
      chatId,
      cwd: sess.workspacePath,
      text,
      mcpServers: enabledMcps,
    });

    if (!ok) {
      this.activeTurns.delete(chatId);
      const errText = window.electronAPI
        ? 'Live ACP bridge is not connected. Verify `agy` CLI is installed on PATH and retry.'
        : 'Live ACP bridge is not connected. Start it with `npm run dev:live` and retry.';
      store.appendSessionRunLog('SYS', errText, chatId);
      store.appendSessionMessage('error', errText, chatId);
      store.forceResetSession(chatId);
    }
    return ok;
  }

  replyPermission(chatId: string, decision: 'approved' | 'rejected'): void {
    const store = useTelemetryStore.getState();
    const queue = this.pendingPermissionRpcs.get(chatId);
    const rpcId = queue?.shift();
    if (queue && queue.length === 0) {
      this.pendingPermissionRpcs.delete(chatId);
    }

    // Immediately shift UI approval queue and resume active state
    store.resolveSessionApproval(decision, chatId);

    if (rpcId !== undefined) {
      const sent = this.send({
        type: 'permission_reply',
        chatId,
        rpcId,
        decision: decision === 'approved' ? 'approve' : 'reject',
      });
      if (!sent) {
        const msg =
          'Bridge disconnected while sending permission reply — session reset to IDLE.';
        store.appendSessionRunLog('SYS', msg, chatId);
        store.appendSessionMessage('error', msg, chatId);
        this.finalizeTurn(chatId, false);
        store.forceResetSession(chatId);
      }
    } else {
      const msg = 'No pending ACP permission request found — session reset to IDLE.';
      store.appendSessionRunLog('SYS', msg, chatId);
      this.finalizeTurn(chatId, false);
      store.forceResetSession(chatId);
    }
  }

  setConfigOption(chatId: string, configId: string, value: string): void {
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === chatId);
    this.send({
      type: 'set_config_option',
      chatId,
      cwd: sess?.workspacePath ?? store.defaultWorkspacePath,
      configId,
      value,
    });
  }

  setModel(chatId: string, modelId: string): void {
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === chatId);
    this.send({
      type: 'set_model',
      chatId,
      cwd: sess?.workspacePath ?? store.defaultWorkspacePath,
      modelId,
    });
  }

  authenticate(chatId: string): void {
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === chatId);
    this.send({
      type: 'authenticate',
      chatId,
      cwd: sess?.workspacePath ?? store.defaultWorkspacePath,
    });
    store.appendSessionRunLog('SYS', 'initiated ACP authenticate (oauth-personal)', chatId);
  }

  stopChat(chatId: string): void {
    this.flushAllDeltas();
    // Send ACP session/cancel instead of killing the process, preserving conversation context
    this.send({ type: 'cancel', chatId });
    this.pendingPermissionRpcs.delete(chatId);
    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
    this.finalizeTurn(chatId, false);
    const store = useTelemetryStore.getState();
    store.forceResetSession(chatId);
    store.appendSessionRunLog('SYS', 'cancelled active agy acp turn', chatId);
  }

  deleteChat(chatId: string): void {
    this.pendingMsgChunks.delete(chatId);
    this.pendingThoughtChunks.delete(chatId);
    this.send({ type: 'delete', chatId });
    this.pendingPermissionRpcs.delete(chatId);
    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
    this.activeTurns.delete(chatId);
  }

  private applyReportedUsage(
    chatId: string,
    usageObj: Record<string, unknown> | undefined
  ): void {
    if (!usageObj || typeof usageObj !== 'object') return;
    const inputTokens = Number(
      usageObj.inputTokens ?? usageObj.input_tokens ?? usageObj.promptTokens ?? 0
    );
    const outputTokens = Number(
      usageObj.outputTokens ?? usageObj.output_tokens ?? usageObj.completionTokens ?? 0
    );
    const thinkingTokens = Number(
      usageObj.thinkingTokens ?? usageObj.thinking_tokens ?? usageObj.reasoningTokens ?? 0
    );
    const cachedTokens = Number(
      usageObj.cachedTokens ?? usageObj.cached_tokens ?? usageObj.cacheReadInputTokens ?? 0
    );

    if (inputTokens > 0 || outputTokens > 0 || thinkingTokens > 0 || cachedTokens > 0) {
      const turn = this.activeTurns.get(chatId);
      const estSub = turn
        ? {
            inputTokens: inputTokens > 0 ? turn.estimatedInputAdded : 0,
            outputTokens: outputTokens > 0 ? turn.estimatedOutputAdded : 0,
            thinkingTokens: thinkingTokens > 0 ? turn.estimatedThinkingAdded : 0,
          }
        : {};
      if (turn) {
        turn.reportedUsage = true;
        if (inputTokens > 0) turn.estimatedInputAdded = 0;
        if (outputTokens > 0) turn.estimatedOutputAdded = 0;
        if (thinkingTokens > 0) turn.estimatedThinkingAdded = 0;
      }
      useTelemetryStore.getState().reconcileSessionTokens(
        estSub,
        {
          inputTokens: inputTokens > 0 ? inputTokens : 0,
          outputTokens: outputTokens > 0 ? outputTokens : 0,
          thinkingTokens: thinkingTokens > 0 ? thinkingTokens : 0,
          cachedTokens: cachedTokens > 0 ? cachedTokens : 0,
        },
        chatId
      );
    }
  }

  private handleBridgeEvent(payload: Record<string, unknown>): void {
    const type = String(payload.type ?? '');
    const chatId = String(payload.chatId ?? '');
    const store = useTelemetryStore.getState();

    if (type === 'auth_required') {
      store.setAuthRequired(true);
      if (chatId) {
        store.appendSessionRunLog(
          'SYS',
          `auth required: ${String(payload.message ?? 'missing credentials')}`,
          chatId
        );
      }
      return;
    }

    if (type === 'auth_success') {
      store.setAuthRequired(false);
      if (chatId) {
        store.appendSessionRunLog('SYS', 'agy authentication succeeded', chatId);
      }
      return;
    }

    if (!chatId || !store.sessions.some((s) => s.id === chatId)) return;

    if (type === 'session_config') {
      store.applySessionConfig(
        {
          configOptions: Array.isArray(payload.configOptions)
            ? (payload.configOptions as AcpConfigOption[])
            : undefined,
          models: Array.isArray(payload.models)
            ? (payload.models as AcpAvailableModel[])
            : undefined,
          currentModelId:
            typeof payload.currentModelId === 'string'
              ? payload.currentModelId
              : undefined,
        },
        chatId
      );
      return;
    }

    if (type === 'bridge_log') {
      store.appendSessionRunLog('SYS', String(payload.message ?? ''), chatId);
      return;
    }

    if (type === 'stderr') {
      store.appendSessionRunLog('SYS', `[stderr] ${String(payload.message ?? '')}`, chatId);
      return;
    }

    if (type === 'turn_error') {
      this.flushAllDeltas();
      const errMsg = String(payload.message ?? 'Unknown ACP error');
      const turn = this.activeTurns.get(chatId);
      if (turn) {
        turn.hadError = true;
      }
      store.appendSessionRunLog('SYS', `[error] ${errMsg}`, chatId);
      store.appendSessionMessage('error', errMsg, chatId);
      return;
    }

    if (type === 'process_exit') {
      this.flushAllDeltas();
      const wasIdle = Boolean(payload.idle);
      const turn = this.activeTurns.get(chatId);
      const exitMsg = String(
        payload.message ??
          `agy acp exited unexpectedly (code=${String(payload.code ?? 'null')})`
      );
      // Silently clean up pre-warmed idle processes that died before any prompt
      if (!wasIdle && turn && !turn.hadError) {
        turn.hadError = true;
        store.appendSessionMessage('error', exitMsg, chatId);
      }
      this.finalizeTurn(chatId, false);
      this.streamingMsgIds.delete(chatId);
      this.pendingPermissionRpcs.delete(chatId);
      const stepId = this.activeThoughtStepIds.get(chatId);
      if (stepId) {
        store.updateSessionStepStatus(stepId, 'rejected', undefined, chatId);
        this.activeThoughtStepIds.delete(chatId);
      }
      store.clearSessionApprovals(chatId);
      store.setSessionAgentState('IDLE', chatId);
      return;
    }

    if (type === 'prompt_done') {
      this.flushAllDeltas();
      const failed = Boolean(payload.failed);
      if (!failed && payload.usage && typeof payload.usage === 'object') {
        this.applyReportedUsage(chatId, payload.usage as Record<string, unknown>);
      }
      this.finalizeTurn(chatId, !failed);
      this.streamingMsgIds.delete(chatId);
      this.pendingPermissionRpcs.delete(chatId);
      const stepId = this.activeThoughtStepIds.get(chatId);
      if (stepId) {
        store.updateSessionStepStatus(
          stepId,
          failed ? 'rejected' : 'done',
          undefined,
          chatId
        );
        this.activeThoughtStepIds.delete(chatId);
      }
      store.clearSessionApprovals(chatId);
      store.setSessionAgentState('IDLE', chatId);
      return;
    }

    if (type === 'session/request_permission') {
      this.flushAllDeltas();
      this.markTurnAccepted(chatId);
      const rpcId = payload.rpcId as number | string | undefined;
      const params = (payload.params ?? {}) as Record<string, unknown>;
      const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
      const title = String(toolCall.title ?? params.title ?? 'Permission Request');
      const kind = String(toolCall.kind ?? params.kind ?? '');
      const summary = String(
        kind || params.summary || 'agy requested approval to run a tool.'
      );

      const policy = store.approvalPolicy;
      const shouldAutoApprove =
        policy === 'auto-all' ||
        (policy === 'auto-safe' && isSafeAutoToolKind(kind, title));

      if (shouldAutoApprove && rpcId !== undefined) {
        store.setSessionAgentState('TOOL_ACTIVE', chatId);
        const sent = this.send({
          type: 'permission_reply',
          chatId,
          rpcId,
          decision: 'approve',
        });
        store.appendSessionRunLog(
          'GATE',
          sent
            ? `Auto-approved: ${title}`
            : `Auto-approve failed (bridge offline): ${title}`,
          chatId
        );
        if (!sent) {
          store.appendSessionMessage(
            'error',
            `Bridge disconnected while auto-approving ${title}.`,
            chatId
          );
          this.finalizeTurn(chatId, false);
          store.forceResetSession(chatId);
        }
        return;
      }

      if (rpcId !== undefined) {
        const existingQueue = this.pendingPermissionRpcs.get(chatId) ?? [];
        existingQueue.push(rpcId);
        this.pendingPermissionRpcs.set(chatId, existingQueue);
      }
      const diffPreview = String(
        toolCall.rawInput
          ? JSON.stringify(toolCall.rawInput, null, 2).slice(0, 420)
          : 'Review command details before approving.'
      );

      store.enqueueSessionApproval(
        {
          id: String(rpcId ?? `gate_${Date.now()}`),
          title,
          summary,
          diffPreview,
        },
        chatId
      );
      store.appendSessionRunLog('GATE', `request_permission · ${title}`, chatId);
      return;
    }

    if (type === 'session/update') {
      const params = (payload.params ?? {}) as Record<string, unknown>;
      const update = (params.update ?? params) as Record<string, unknown>;
      const kind = String(update.sessionUpdate ?? update.type ?? '');

      if (update.usage && typeof update.usage === 'object') {
        this.applyReportedUsage(chatId, update.usage as Record<string, unknown>);
      }

      if (kind === 'config_option_update') {
        const configOptions = Array.isArray(update.configOptions)
          ? (update.configOptions as AcpConfigOption[])
          : undefined;
        if (configOptions) {
          store.applySessionConfig({ configOptions }, chatId);
        }
        return;
      }

      if (kind === 'usage_update') {
        const used = Number(update.used ?? 0);
        const size = Number(update.size ?? 0);
        if (size > 0) {
          store.setSessionContextWindow(used, size, chatId);
        }
        return;
      }

      if (kind === 'agent_thought_chunk') {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = String(content.text ?? update.text ?? '');
        if (!text) return;
        this.markTurnAccepted(chatId);

        let stepId = this.activeThoughtStepIds.get(chatId);
        if (!stepId) {
          const sess = store.sessions.find((s) => s.id === chatId);
          if (sess && sess.agentState !== 'THINKING') {
            store.setSessionAgentState('THINKING', chatId);
          }
          const num = String((sess?.steps.length ?? 0) + 1).padStart(2, '0');
          stepId = `step_${num}_${Date.now()}`;
          this.activeThoughtStepIds.set(chatId, stepId);
          store.upsertSessionStep(
            {
              id: stepId,
              code: `step_${num}`,
              title: 'thinking',
              status: 'running',
              thoughtBuffer: '',
              workers: [],
              startedAt: Date.now(),
              durationMs: 0,
            },
            chatId
          );
        }
        const prev = this.pendingThoughtChunks.get(chatId);
        this.pendingThoughtChunks.set(chatId, {
          stepId,
          text: (prev && prev.stepId === stepId ? prev.text : '') + text,
        });
        this.scheduleFlush();
      } else if (kind === 'tool_call') {
        this.flushAllDeltas();
        this.markTurnAccepted(chatId);
        const toolId = String(update.toolCallId ?? `tool_${Date.now()}`);
        const title = String(update.title ?? update.name ?? 'tool_call');
        const outputTail = extractOutputTail(update);
        store.setSessionAgentState('TOOL_ACTIVE', chatId);
        store.addSessionTokens({ toolCalls: 1 }, chatId);

        const diff = extractDiffFromToolCall(update);
        if (diff) {
          store.setSessionActiveDiff(diff, chatId);
          store.appendSessionRunLog(
            'DIFF',
            `${diff.filePath} (+${diff.additions} -${diff.deletions})`,
            chatId
          );
        }

        let stepId = this.activeThoughtStepIds.get(chatId);
        if (!stepId) {
          const sess = store.sessions.find((s) => s.id === chatId);
          const num = String((sess?.steps.length ?? 0) + 1).padStart(2, '0');
          stepId = `step_${num}_${Date.now()}`;
          this.activeThoughtStepIds.set(chatId, stepId);
          store.upsertSessionStep(
            {
              id: stepId,
              code: `step_${num}`,
              title: 'tool_dispatch',
              status: 'running',
              thoughtBuffer: '',
              workers: [],
              startedAt: Date.now(),
              durationMs: 0,
            },
            chatId
          );
        }

        store.upsertSessionWorker(
          stepId,
          {
            id: toolId,
            label: title,
            tool: String(update.kind ?? 'mcp'),
            model: 'agy acp',
            status: 'running',
            durationMs: 0,
            startedAt: Date.now(),
            outputTail,
          },
          chatId
        );
        store.appendSessionRunLog('TOOL', `call ${title}`, chatId);
      } else if (kind === 'tool_call_update') {
        this.flushAllDeltas();
        const toolId = String(update.toolCallId ?? '');
        const statusRaw = String(update.status ?? '');
        const status: 'running' | 'done' | 'rejected' =
          statusRaw === 'failed' || statusRaw === 'rejected'
            ? 'rejected'
            : statusRaw === 'in_progress' || statusRaw === 'pending' || statusRaw === 'running'
              ? 'running'
              : 'done';
        const outputTail = extractOutputTail(update);

        const diff = extractDiffFromToolCall(update);
        if (diff) {
          store.setSessionActiveDiff(diff, chatId);
          store.appendSessionRunLog(
            'DIFF',
            `${diff.filePath} (+${diff.additions} -${diff.deletions})`,
            chatId
          );
        }

        const stepId = this.activeThoughtStepIds.get(chatId);
        if (stepId && toolId) {
          const sess = store.sessions.find((s) => s.id === chatId);
          const existingWorker = sess?.steps
            .find((st) => st.id === stepId)
            ?.workers.find((w) => w.id === toolId);
          const startedAt = existingWorker?.startedAt ?? Date.now();
          store.upsertSessionWorker(
            stepId,
            {
              id: toolId,
              label: String(update.title ?? existingWorker?.label ?? toolId),
              tool: String(update.kind ?? existingWorker?.tool ?? 'mcp'),
              model: 'agy acp',
              status,
              durationMs: status === 'running' ? 0 : Math.max(1, Date.now() - startedAt),
              startedAt,
              outputTail: outputTail ?? existingWorker?.outputTail,
            },
            chatId
          );
        }
        store.appendSessionRunLog('TOOL', `update ${toolId} -> ${status}`, chatId);
      } else if (kind === 'agent_message_chunk') {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = String(content.text ?? update.text ?? '');
        if (!text) return;
        this.markTurnAccepted(chatId);

        const prev = this.pendingMsgChunks.get(chatId) ?? '';
        this.pendingMsgChunks.set(chatId, prev + text);
        this.scheduleFlush();
      }
    }
  }
}

export const liveAcpClient = new LiveAcpClientManager();

export function useLiveAcpBridge(): void {
  const activeSessionId = useTelemetryStore((s) => s.activeSessionId);

  useEffect(() => {
    liveAcpClient.start();
    return () => {
      liveAcpClient.stop();
    };
  }, []);

  useEffect(() => {
    if (activeSessionId) {
      liveAcpClient.warmupChat(activeSessionId);
    }
  }, [activeSessionId]);
}

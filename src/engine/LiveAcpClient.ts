import { useEffect } from 'react';
import { useTelemetryStore } from '../store/useTelemetryStore';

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

class LiveAcpClientManager {
  private ws: WebSocket | null = null;
  private bridgeUrl = `ws://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private activePermissionRpc = new Map<string, number | string>();
  private streamingMsgIds = new Map<string, boolean>();
  private activeThoughtStepIds = new Map<string, string>();
  private turnStartTimes = new Map<string, number>();
  private turnReportedUsage = new Set<string>();
  private started = false;

  // rAF-batched streaming delta buffers
  private pendingMsgChunks = new Map<string, string>();
  private pendingThoughtChunks = new Map<string, { stepId: string; text: string }>();
  private flushRafId: number | null = null;

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.resolveBridgeUrlAndConnect();
  }

  private async resolveBridgeUrlAndConnect(): Promise<void> {
    if (window.electronAPI?.getBridgePort) {
      try {
        const port = await window.electronAPI.getBridgePort();
        if (typeof port === 'number' && port > 0) {
          this.bridgeUrl = `ws://127.0.0.1:${port}`;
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

  private connect(): void {
    if (!this.started) return;
    try {
      const ws = new WebSocket(this.bridgeUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        useTelemetryStore.getState().setBridgeConnected(true);
        // Pre-warm active session in the background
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
        if (!this.turnReportedUsage.has(chatId)) {
          store.addSessionTokens(
            { thinkingTokens: estimateTokens(entry.text) },
            chatId
          );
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
        if (!this.turnReportedUsage.has(chatId)) {
          store.addSessionTokens({ outputTokens: estimateTokens(text) }, chatId);
        }
      }
      this.pendingMsgChunks.clear();
    }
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

    const enabledMcps = store.mcpServers
      .filter((m) => m.enabled)
      .map((m) => ({ name: m.name, command: m.command }));

    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
    this.turnReportedUsage.delete(chatId);
    this.turnStartTimes.set(chatId, Date.now());

    store.setSessionPendingApproval(null, chatId);
    store.appendSessionMessage('user', text, chatId);
    store.setSessionAgentState('THINKING', chatId);
    store.appendSessionRunLog('SYS', `> ${text}`, chatId);
    store.addSessionTokens(
      { requests: 1, inputTokens: estimateTokens(text) },
      chatId
    );

    const ok = this.send({
      type: 'prompt',
      chatId,
      cwd: sess.workspacePath,
      text,
      mcpServers: enabledMcps,
    });

    if (!ok) {
      this.turnStartTimes.delete(chatId);
      store.forceResetSession(chatId);
      const hint = window.electronAPI
        ? 'Embedded ACP bridge is reconnecting — check that `agy` CLI is installed on PATH.'
        : 'Live ACP bridge offline — start it with `npm run dev:live`.';
      store.appendSessionRunLog('SYS', hint, chatId);
      store.appendSessionMessage(
        'assistant',
        `Live ACP bridge (\`${this.bridgeUrl}\`) is not connected. ${
          window.electronAPI
            ? 'Verify `agy` CLI is installed on `PATH` and try again.'
            : 'Start the local bridge with `npm run dev:live` and try again.'
        }`,
        chatId
      );
    }
    return ok;
  }

  replyPermission(chatId: string, decision: 'approved' | 'rejected'): void {
    const store = useTelemetryStore.getState();
    const rpcId = this.activePermissionRpc.get(chatId);

    // Immediately transition UI out of APPROVAL_GATE so chat never freezes
    store.resolveSessionApproval(decision, chatId);

    if (rpcId !== undefined) {
      this.activePermissionRpc.delete(chatId);
      const sent = this.send({
        type: 'permission_reply',
        chatId,
        rpcId,
        decision: decision === 'approved' ? 'approve' : 'reject',
      });
      if (!sent) {
        store.appendSessionRunLog(
          'SYS',
          'Bridge disconnected while sending permission reply — resetting session to IDLE.',
          chatId
        );
        store.forceResetSession(chatId);
      }
    } else {
      store.appendSessionRunLog(
        'SYS',
        'No pending ACP permission RPC ID found — resetting session to IDLE.',
        chatId
      );
      store.forceResetSession(chatId);
    }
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
    this.send({ type: 'stop', chatId });
    this.activePermissionRpc.delete(chatId);
    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
    this.finishTurnTiming(chatId);
    const store = useTelemetryStore.getState();
    store.forceResetSession(chatId);
    store.appendSessionRunLog('SYS', 'stopped agy acp turn (forced IDLE)', chatId);
  }

  deleteChat(chatId: string): void {
    this.pendingMsgChunks.delete(chatId);
    this.pendingThoughtChunks.delete(chatId);
    this.send({ type: 'delete', chatId });
    this.activePermissionRpc.delete(chatId);
    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
    this.turnStartTimes.delete(chatId);
    this.turnReportedUsage.delete(chatId);
  }

  private finishTurnTiming(chatId: string): void {
    const startedAt = this.turnStartTimes.get(chatId);
    if (startedAt !== undefined) {
      this.turnStartTimes.delete(chatId);
      const elapsed = Math.max(0, Date.now() - startedAt);
      useTelemetryStore.getState().addSessionTokens({ activeTimeMs: elapsed }, chatId);
    }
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
      this.turnReportedUsage.add(chatId);
      useTelemetryStore.getState().addSessionTokens(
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
          `auth required: ${String(payload.message ?? 'missing ~/.gemini/antigravity-acp/ credentials')}`,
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

    if (type === 'stderr') {
      store.appendSessionRunLog('SYS', `[stderr] ${String(payload.message ?? '')}`, chatId);
      return;
    }

    if (type === 'prompt_done' || type === 'process_exit') {
      this.flushAllDeltas();
      if (payload.usage && typeof payload.usage === 'object') {
        this.applyReportedUsage(chatId, payload.usage as Record<string, unknown>);
      }
      this.finishTurnTiming(chatId);
      this.streamingMsgIds.delete(chatId);
      this.activePermissionRpc.delete(chatId);
      const stepId = this.activeThoughtStepIds.get(chatId);
      if (stepId) {
        store.updateSessionStepStatus(stepId, 'done', undefined, chatId);
        this.activeThoughtStepIds.delete(chatId);
      }
      store.setSessionPendingApproval(null, chatId);
      store.setSessionAgentState('IDLE', chatId);
      return;
    }

    if (type === 'session/request_permission') {
      this.flushAllDeltas();
      const rpcId = payload.rpcId as number | string | undefined;
      const params = (payload.params ?? {}) as Record<string, unknown>;
      const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
      const title = String(toolCall.title ?? params.title ?? 'Permission Request');
      const kind = String(toolCall.kind ?? params.kind ?? '');
      const summary = String(
        kind || params.summary || 'agy requested approval to run a tool.'
      );

      // Enforce Approval Policy: auto-all or auto-safe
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
          store.forceResetSession(chatId);
        }
        return;
      }

      if (rpcId !== undefined) {
        this.activePermissionRpc.set(chatId, rpcId);
      }
      const diffPreview = String(
        toolCall.rawInput
          ? JSON.stringify(toolCall.rawInput, null, 2).slice(0, 420)
          : 'Review command details before approving.'
      );

      store.setSessionAgentState('APPROVAL_GATE', chatId);
      store.setSessionPendingApproval(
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

      if (kind === 'agent_thought_chunk') {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = String(content.text ?? update.text ?? '');
        if (!text) return;
        store.setSessionAgentState('THINKING', chatId);
        let stepId = this.activeThoughtStepIds.get(chatId);
        if (!stepId) {
          const sess = store.sessions.find((s) => s.id === chatId);
          const num = String((sess?.steps.length ?? 0) + 1).padStart(2, '0');
          stepId = `step_${num}`;
          this.activeThoughtStepIds.set(chatId, stepId);
          store.upsertSessionStep(
            {
              id: stepId,
              code: stepId,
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
        const toolId = String(update.toolCallId ?? `tool_${Date.now()}`);
        const title = String(update.title ?? update.name ?? 'tool_call');
        store.setSessionAgentState('TOOL_ACTIVE', chatId);
        store.triggerPulse();
        store.addSessionTokens({ toolCalls: 1 }, chatId);

        let stepId = this.activeThoughtStepIds.get(chatId);
        if (!stepId) {
          const sess = store.sessions.find((s) => s.id === chatId);
          const num = String((sess?.steps.length ?? 0) + 1).padStart(2, '0');
          stepId = `step_${num}`;
          this.activeThoughtStepIds.set(chatId, stepId);
          store.upsertSessionStep(
            {
              id: stepId,
              code: stepId,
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
          },
          chatId
        );
        store.appendSessionRunLog('TOOL', `call ${title}`, chatId);
      } else if (kind === 'tool_call_update') {
        this.flushAllDeltas();
        const toolId = String(update.toolCallId ?? '');
        const statusRaw = String(update.status ?? 'completed');
        const status =
          statusRaw === 'failed' || statusRaw === 'rejected' ? 'rejected' : 'done';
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
              durationMs: Math.max(1, Date.now() - startedAt),
              startedAt,
            },
            chatId
          );
        }
        store.appendSessionRunLog('TOOL', `update ${toolId} -> ${status}`, chatId);
      } else if (kind === 'agent_message_chunk') {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = String(content.text ?? update.text ?? '');
        if (!text) return;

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

  // Pre-warm agy acp whenever the user switches to or creates a chat
  useEffect(() => {
    if (activeSessionId) {
      liveAcpClient.warmupChat(activeSessionId);
    }
  }, [activeSessionId]);
}

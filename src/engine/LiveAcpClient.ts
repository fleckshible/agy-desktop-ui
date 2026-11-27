import { useEffect } from 'react';
import { useTelemetryStore } from '../store/useTelemetryStore';

const DEFAULT_BRIDGE_PORT = 4317;

class LiveAcpClientManager {
  private ws: WebSocket | null = null;
  private bridgeUrl = `ws://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private activePermissionRpc = new Map<string, number | string>();
  private streamingMsgIds = new Map<string, boolean>();
  private activeThoughtStepIds = new Map<string, string>();
  private started = false;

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
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  sendPrompt(chatId: string, text: string): boolean {
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === chatId);
    if (!sess) return false;

    const enabledMcps = store.mcpServers
      .filter((m) => m.enabled)
      .map((m) => ({ name: m.name, command: m.command }));

    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);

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
      store.setSessionAgentState('IDLE', chatId);
      const hint = window.electronAPI
        ? 'Embedded ACP bridge is reconnecting — check that `agy` CLI is installed on PATH or enable Demo Mode in Settings.'
        : 'Live ACP bridge offline — run `npm run dev:live` or enable Demo Mode in Settings.';
      store.appendSessionRunLog('SYS', hint, chatId);
      store.appendSessionMessage(
        'assistant',
        `Live ACP bridge (\`${this.bridgeUrl}\`) is not connected. ${
          window.electronAPI
            ? 'Verify `agy` CLI is installed on `PATH` or re-enable **Demo Mode** in Settings.'
            : 'Start it with `npm run dev:live` or re-enable **Demo Mode** in Settings.'
        }`,
        chatId
      );
    }
    return ok;
  }

  replyPermission(chatId: string, decision: 'approved' | 'rejected'): void {
    const rpcId = this.activePermissionRpc.get(chatId);
    if (rpcId !== undefined) {
      this.send({
        type: 'permission_reply',
        chatId,
        rpcId,
        decision: decision === 'approved' ? 'approve' : 'reject',
      });
      this.activePermissionRpc.delete(chatId);
    }
    useTelemetryStore.getState().resolveSessionApproval(decision, chatId);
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
    this.send({ type: 'stop', chatId });
    this.streamingMsgIds.delete(chatId);
    useTelemetryStore.getState().setSessionAgentState('IDLE', chatId);
    useTelemetryStore.getState().appendSessionRunLog('SYS', 'stopped agy acp process', chatId);
  }

  deleteChat(chatId: string): void {
    this.send({ type: 'delete', chatId });
    this.activePermissionRpc.delete(chatId);
    this.streamingMsgIds.delete(chatId);
    this.activeThoughtStepIds.delete(chatId);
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
      this.streamingMsgIds.delete(chatId);
      const stepId = this.activeThoughtStepIds.get(chatId);
      if (stepId) {
        store.updateSessionStepStatus(stepId, 'done', undefined, chatId);
        this.activeThoughtStepIds.delete(chatId);
      }
      store.setSessionAgentState('IDLE', chatId);
      return;
    }

    if (type === 'session/request_permission') {
      const rpcId = payload.rpcId as number | string | undefined;
      if (rpcId !== undefined) {
        this.activePermissionRpc.set(chatId, rpcId);
      }
      const params = (payload.params ?? {}) as Record<string, unknown>;
      const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
      const title = String(toolCall.title ?? params.title ?? 'Permission Request');
      const summary = String(toolCall.kind ?? params.summary ?? 'agy requested approval to run a tool.');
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
        store.appendSessionThoughtChunk(stepId, text, chatId);
      } else if (kind === 'tool_call') {
        const toolId = String(update.toolCallId ?? `tool_${Date.now()}`);
        const title = String(update.title ?? update.name ?? 'tool_call');
        store.setSessionAgentState('TOOL_ACTIVE', chatId);
        store.triggerPulse();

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
        const toolId = String(update.toolCallId ?? '');
        const statusRaw = String(update.status ?? 'completed');
        const status =
          statusRaw === 'failed' || statusRaw === 'rejected' ? 'rejected' : 'done';
        const stepId = this.activeThoughtStepIds.get(chatId);
        if (stepId && toolId) {
          store.upsertSessionWorker(
            stepId,
            {
              id: toolId,
              label: String(update.title ?? toolId),
              tool: String(update.kind ?? 'mcp'),
              model: 'agy acp',
              status,
              durationMs: 450,
              startedAt: Date.now() - 450,
            },
            chatId
          );
        }
        store.appendSessionRunLog('TOOL', `update ${toolId} -> ${status}`, chatId);
      } else if (kind === 'agent_message_chunk') {
        const content = (update.content ?? {}) as Record<string, unknown>;
        const text = String(content.text ?? update.text ?? '');
        if (!text) return;

        if (!this.streamingMsgIds.get(chatId)) {
          this.streamingMsgIds.set(chatId, true);
          store.appendSessionMessage('assistant', text, chatId);
        } else {
          store.appendToLastAssistantMessage(text, chatId);
        }
      }
    }
  }
}

export const liveAcpClient = new LiveAcpClientManager();

export function useLiveAcpBridge(): void {
  const demoEnabled = useTelemetryStore((s) => s.demoEnabled);

  useEffect(() => {
    if (!demoEnabled) {
      liveAcpClient.start();
    } else {
      liveAcpClient.stop();
    }
    return () => {
      liveAcpClient.stop();
    };
  }, [demoEnabled]);
}

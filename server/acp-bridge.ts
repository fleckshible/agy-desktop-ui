import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, WebSocket } from 'ws';

const DEFAULT_PORT = 4317;
const DEFAULT_HOST = '127.0.0.1';

export function isSelfExecutable(candidatePath: string): boolean {
  const resolved = path.resolve(candidatePath).toLowerCase();
  const selfExec = path.resolve(process.execPath).toLowerCase();
  const selfDir = path.resolve(path.dirname(process.execPath)).toLowerCase();
  return resolved === selfExec || resolved.startsWith(`${selfDir}${path.sep}`);
}

export function buildEnhancedEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  if (process.platform !== 'win32') {
    return env;
  }

  const home = os.homedir();
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');

  const extraDirs = [
    path.join(appData, 'npm'),
    path.join(localAppData, 'Programs'),
    path.join(home, '.local', 'bin'),
  ];

  // Normalize Windows PATH key (may be Path or PATH)
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const currentPath = env[pathKey] ?? '';
  const existing = new Set(
    currentPath
      .split(path.delimiter)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean)
  );

  const additions = extraDirs.filter(
    (dir) => !existing.has(dir.toLowerCase()) && fs.existsSync(dir)
  );

  if (additions.length > 0) {
    const merged = currentPath
      ? `${currentPath}${path.delimiter}${additions.join(path.delimiter)}`
      : additions.join(path.delimiter);
    env[pathKey] = merged;
    if (pathKey !== 'PATH') {
      env.PATH = merged;
    }
  }

  return env;
}

function rankWinCandidate(filePath: string): number {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) return 0;
  if (lower.endsWith('.exe')) return 1;
  return 2;
}

export function resolveAgyCliPath(
  env: NodeJS.ProcessEnv = buildEnhancedEnv()
): Promise<string | null> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const lookupCmd = isWin ? 'where.exe' : 'which';

    execFile(
      lookupCmd,
      ['agy'],
      {
        env,
        cwd: os.homedir(),
        timeout: 5000,
        windowsHide: true,
      },
      (err, stdout) => {
        const candidates: string[] = [];

        if (!err && stdout) {
          for (const rawLine of stdout.split(/\r?\n/)) {
            const trimmed = rawLine.trim();
            if (!trimmed) continue;
            if (!fs.existsSync(trimmed)) continue;
            if (isSelfExecutable(trimmed)) continue;
            if (isWin && trimmed.toLowerCase().endsWith('.ps1')) continue;
            candidates.push(trimmed);
          }
        }

        if (isWin) {
          const home = os.homedir();
          const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
          const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
          const fallbackPaths = [
            path.join(appData, 'npm', 'agy.cmd'),
            path.join(localAppData, 'Programs', 'agy', 'agy.exe'),
            path.join(home, '.local', 'bin', 'agy.cmd'),
            path.join(home, '.local', 'bin', 'agy.exe'),
          ];
          for (const fb of fallbackPaths) {
            if (fs.existsSync(fb) && !isSelfExecutable(fb)) {
              candidates.push(fb);
            }
          }

          candidates.sort((a, b) => rankWinCandidate(a) - rankWinCandidate(b));
        }

        resolve(candidates[0] ?? null);
      }
    );
  });
}

interface RpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface McpConfigInput {
  name: string;
  command: string;
}

export interface AcpBridgeHandle {
  port: number;
  host: string;
  stop: () => Promise<void>;
}

interface PermissionOption {
  optionId?: string;
  id?: string;
  kind?: string;
  name?: string;
}

class AgySessionProcess {
  readonly chatId: string;
  cwd: string;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rpcSeq = 0;
  private acpSessionId: string | null = null;
  private readyPromise: Promise<void> | null = null;
  private pendingRpc = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  private pendingPermissions = new Map<string, PermissionOption[]>();
  private broadcast: (payload: Record<string, unknown>) => void;

  constructor(
    chatId: string,
    cwd: string,
    broadcast: (payload: Record<string, unknown>) => void
  ) {
    this.chatId = chatId;
    this.cwd = cwd;
    this.broadcast = broadcast;
  }

  async ensureStarted(cwd: string, mcpServers: McpConfigInput[] = []): Promise<void> {
    if (this.proc && this.cwd !== cwd) {
      this.kill();
    }
    this.cwd = cwd;

    if (this.readyPromise && this.proc) {
      return this.readyPromise;
    }

    this.readyPromise = this.spawnAndHandshake(mcpServers);
    try {
      await this.readyPromise;
    } catch (err) {
      this.readyPromise = null;
      throw err;
    }
  }

  private async spawnAndHandshake(mcpServers: McpConfigInput[]): Promise<void> {
    const isWin = process.platform === 'win32';
    const env = buildEnhancedEnv();
    const agyPath = await resolveAgyCliPath(env);

    if (!agyPath || isSelfExecutable(agyPath)) {
      throw new Error('agy CLI was not found on PATH');
    }

    const needsShell = isWin && /\.(cmd|bat)$/i.test(agyPath);
    const command = needsShell ? `"${agyPath}"` : agyPath;

    const proc = spawn(command, ['acp'], {
      cwd: this.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: needsShell,
      env,
      windowsHide: true,
    });
    this.proc = proc;

    proc.on('error', (err) => {
      this.broadcast({
        type: 'stderr',
        chatId: this.chatId,
        message: `Failed to spawn agy acp: ${err.message}`,
      });
      this.cleanup();
    });

    proc.on('exit', (code, signal) => {
      this.broadcast({
        type: 'process_exit',
        chatId: this.chatId,
        code,
        signal,
      });
      this.cleanup();
    });

    const stdoutRl = createInterface({ input: proc.stdout });
    stdoutRl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as RpcMessage;
        this.handleRpcMessage(msg);
      } catch {
        this.broadcast({
          type: 'stderr',
          chatId: this.chatId,
          message: trimmed,
        });
      }
    });

    const stderrRl = createInterface({ input: proc.stderr });
    stderrRl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (
        trimmed.includes('antigravity-acp') ||
        trimmed.toLowerCase().includes('unauthenticated') ||
        trimmed.toLowerCase().includes('missing credentials') ||
        trimmed.toLowerCase().includes('not authenticated')
      ) {
        this.broadcast({
          type: 'auth_required',
          chatId: this.chatId,
          message: trimmed,
        });
      }
      this.broadcast({
        type: 'stderr',
        chatId: this.chatId,
        message: trimmed,
      });
    });

    // ACP JSON-RPC 2.0 handshake: initialize -> session/new
    await this.sendRequest('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
      },
    });

    const sessionResult = (await this.sendRequest('session/new', {
      cwd: this.cwd,
      mcpServers: mcpServers.map((s) => ({
        name: s.name,
        command: s.command.split(' ')[0],
        args: s.command.split(' ').slice(1),
      })),
    })) as { sessionId?: string } | null;

    this.acpSessionId = sessionResult?.sessionId ?? null;
  }

  private handleRpcMessage(msg: RpcMessage): void {
    // Response to our outgoing JSON-RPC request
    if (msg.id !== undefined && msg.method === undefined) {
      const numId = Number(msg.id);
      const pending = this.pendingRpc.get(numId);
      if (pending) {
        this.pendingRpc.delete(numId);
        if (msg.error) {
          const errMsg = msg.error.message ?? 'ACP RPC Error';
          if (
            errMsg.toLowerCase().includes('auth') ||
            errMsg.includes('antigravity-acp') ||
            msg.error.code === -32000
          ) {
            this.broadcast({
              type: 'auth_required',
              chatId: this.chatId,
              message: errMsg,
            });
          }
          pending.reject(new Error(errMsg));
        } else {
          pending.resolve(msg.result);
        }
      }
      return;
    }

    // Incoming notification or request from agy acp
    if (msg.method === 'session/update') {
      this.broadcast({
        type: 'session/update',
        chatId: this.chatId,
        params: msg.params ?? {},
      });
    } else if (msg.method === 'session/request_permission') {
      const params = msg.params ?? {};
      const options = Array.isArray(params.options)
        ? (params.options as PermissionOption[])
        : [];
      if (msg.id !== undefined) {
        this.pendingPermissions.set(String(msg.id), options);
      }
      this.broadcast({
        type: 'session/request_permission',
        chatId: this.chatId,
        rpcId: msg.id,
        params,
      });
    }
  }

  private sendRaw(obj: Record<string, unknown>): void {
    if (!this.proc || this.proc.killed) {
      throw new Error('agy acp process is not running');
    }
    this.proc.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  sendRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = ++this.rpcSeq;
    return new Promise((resolve, reject) => {
      this.pendingRpc.set(id, { resolve, reject });
      try {
        this.sendRaw({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        this.pendingRpc.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async sendPrompt(text: string): Promise<unknown> {
    return await this.sendRequest('session/prompt', {
      sessionId: this.acpSessionId,
      prompt: [{ type: 'text', text }],
    });
  }

  async authenticate(): Promise<void> {
    await this.sendRequest('authenticate', { methodId: 'oauth-personal' });
  }

  private pickOptionId(
    options: PermissionOption[],
    decision: 'approve' | 'reject'
  ): string | null {
    const getId = (opt: PermissionOption): string | null =>
      typeof opt.optionId === 'string' && opt.optionId.length > 0
        ? opt.optionId
        : typeof opt.id === 'string' && opt.id.length > 0
          ? opt.id
          : null;

    if (decision === 'approve') {
      const preferredKinds = ['allow_once', 'allow_always'];
      for (const kind of preferredKinds) {
        const match = options.find((o) => o.kind === kind);
        const id = match ? getId(match) : null;
        if (id) return id;
      }
      const anyAllow = options.find(
        (o) =>
          (o.kind && o.kind.toLowerCase().includes('allow')) ||
          (o.name && o.name.toLowerCase().includes('allow'))
      );
      if (anyAllow) {
        const id = getId(anyAllow);
        if (id) return id;
      }
      const firstId = options[0] ? getId(options[0]) : null;
      return firstId ?? 'allow_once';
    } else {
      const preferredKinds = ['reject_once', 'reject_always'];
      for (const kind of preferredKinds) {
        const match = options.find((o) => o.kind === kind);
        const id = match ? getId(match) : null;
        if (id) return id;
      }
      const anyReject = options.find(
        (o) =>
          (o.kind && o.kind.toLowerCase().includes('reject')) ||
          (o.name &&
            (o.name.toLowerCase().includes('reject') ||
              o.name.toLowerCase().includes('deny')))
      );
      return anyReject ? getId(anyReject) : null;
    }
  }

  replyPermission(rpcId: number | string, decision: 'approve' | 'reject'): void {
    const key = String(rpcId);
    const options = this.pendingPermissions.get(key) ?? [];
    this.pendingPermissions.delete(key);

    const chosenId = this.pickOptionId(options, decision);
    const outcome =
      chosenId !== null
        ? { outcome: 'selected', optionId: chosenId }
        : { outcome: 'cancelled' };

    try {
      this.sendRaw({
        jsonrpc: '2.0',
        id: rpcId,
        result: { outcome },
      });
    } catch (err) {
      this.broadcast({
        type: 'stderr',
        chatId: this.chatId,
        message: `Failed to write permission reply: ${err instanceof Error ? err.message : String(err)}`,
      });
      this.broadcast({ type: 'prompt_done', chatId: this.chatId });
    }
  }

  kill(): void {
    const proc = this.proc;
    if (proc && !proc.killed) {
      if (process.platform === 'win32' && proc.pid) {
        try {
          spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
        } catch {
          proc.kill('SIGTERM');
        }
      } else {
        proc.kill('SIGTERM');
      }
    }
    this.cleanup();
  }

  private cleanup(): void {
    for (const pending of this.pendingRpc.values()) {
      pending.reject(new Error('agy acp process closed'));
    }
    this.pendingRpc.clear();
    this.pendingPermissions.clear();
    this.proc = null;
    this.acpSessionId = null;
    this.readyPromise = null;
  }
}

function createBridgeServer(port: number, host: string): Promise<AcpBridgeHandle> {
  return new Promise((resolve, reject) => {
    const sessions = new Map<string, AgySessionProcess>();
    const clients = new Set<WebSocket>();
    let stopped = false;

    const broadcast = (payload: Record<string, unknown>): void => {
      const data = JSON.stringify(payload);
      for (const ws of clients) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(data);
        }
      }
    };

    const wss = new WebSocketServer({ host, port });

    const onError = (err: NodeJS.ErrnoException) => {
      wss.removeListener('listening', onListening);
      reject(err);
    };

    const onListening = () => {
      wss.removeListener('error', onError);
      const addr = wss.address() as AddressInfo | null;
      const actualPort = addr?.port ?? port;

      wss.on('connection', (ws) => {
        clients.add(ws);
        ws.send(JSON.stringify({ type: 'bridge_ready', port: actualPort }));

        ws.on('message', async (raw) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(raw.toString()) as Record<string, unknown>;
          } catch {
            return;
          }

          const type = String(msg.type ?? '');
          const chatId = String(msg.chatId ?? '');
          if (!chatId) return;

          if (type === 'warmup') {
            const cwd = String(msg.cwd ?? '');
            if (!cwd || !fs.existsSync(cwd)) return;
            const mcpServers = Array.isArray(msg.mcpServers)
              ? (msg.mcpServers as McpConfigInput[])
              : [];
            let proc = sessions.get(chatId);
            if (!proc) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }
            proc.ensureStarted(cwd, mcpServers).catch(() => {
              // Silent warmup failure — real prompt will surface errors if needed
            });
          } else if (type === 'prompt') {
            const cwd = String(msg.cwd ?? process.cwd());
            const text = String(msg.text ?? '');
            const mcpServers = Array.isArray(msg.mcpServers)
              ? (msg.mcpServers as McpConfigInput[])
              : [];

            let proc = sessions.get(chatId);
            if (!proc) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }

            try {
              await proc.ensureStarted(cwd, mcpServers);
              const promptResult = await proc.sendPrompt(text);
              const usage =
                promptResult && typeof promptResult === 'object'
                  ? (promptResult as Record<string, unknown>).usage
                  : undefined;
              broadcast({
                type: 'prompt_done',
                chatId,
                ...(usage ? { usage } : {}),
              });
            } catch (err) {
              broadcast({
                type: 'stderr',
                chatId,
                message: err instanceof Error ? err.message : String(err),
              });
              broadcast({ type: 'prompt_done', chatId });
            }
          } else if (type === 'permission_reply') {
            const proc = sessions.get(chatId);
            const rpcId = msg.rpcId as number | string | undefined;
            const decision = msg.decision === 'approve' ? 'approve' : 'reject';
            if (proc && rpcId !== undefined) {
              proc.replyPermission(rpcId, decision);
            }
          } else if (type === 'authenticate') {
            const cwd = String(msg.cwd ?? process.cwd());
            let proc = sessions.get(chatId);
            if (!proc) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }
            try {
              await proc.ensureStarted(cwd, []);
              await proc.authenticate();
              broadcast({ type: 'auth_success', chatId });
            } catch (err) {
              broadcast({
                type: 'stderr',
                chatId,
                message: `Auth error: ${err instanceof Error ? err.message : String(err)}`,
              });
            }
          } else if (type === 'stop' || type === 'delete') {
            const proc = sessions.get(chatId);
            if (proc) {
              proc.kill();
              sessions.delete(chatId);
            }
          }
        });

        ws.on('close', () => {
          clients.delete(ws);
        });
      });

      const stop = async (): Promise<void> => {
        if (stopped) return;
        stopped = true;
        for (const proc of sessions.values()) {
          proc.kill();
        }
        sessions.clear();
        for (const ws of clients) {
          try {
            ws.terminate();
          } catch {
            // ignore
          }
        }
        clients.clear();
        await new Promise<void>((res) => {
          wss.close(() => res());
        });
      };

      resolve({ port: actualPort, host, stop });
    };

    wss.once('error', onError);
    wss.once('listening', onListening);
  });
}

export async function startAcpBridge(
  port = DEFAULT_PORT,
  host = DEFAULT_HOST
): Promise<AcpBridgeHandle> {
  try {
    return await createBridgeServer(port, host);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'EADDRINUSE' && port !== 0) {
      return await createBridgeServer(0, host);
    }
    throw err;
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  typeof process.argv[1] === 'string' &&
  /acp-bridge\.(ts|js|cjs|mjs)$/.test(process.argv[1]);

if (isDirectRun) {
  startAcpBridge(DEFAULT_PORT, DEFAULT_HOST)
    .then((handle) => {
      console.log(`[acp-bridge] listening on ws://${handle.host}:${handle.port}`);
      const shutdown = () => {
        void handle.stop().finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[acp-bridge] failed to start:', err);
      process.exit(1);
    });
}

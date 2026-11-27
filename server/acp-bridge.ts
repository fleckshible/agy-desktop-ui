import {
  execFile,
  spawn,
  spawnSync,
  type ChildProcessWithoutNullStreams,
} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface, type Interface as ReadlineInterface } from 'node:readline';
import { WebSocketServer, WebSocket } from 'ws';

const DEFAULT_PORT = 4317;
const DEFAULT_HOST = '127.0.0.1';
const ORPHAN_CLEANUP_DELAY_MS = 10_000;

export function isSelfExecutable(candidatePath: string): boolean {
  return (
    path.resolve(candidatePath).toLowerCase() ===
    path.resolve(process.execPath).toLowerCase()
  );
}

function queryRegPathValue(hiveKey: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['query', hiveKey, '/v', 'Path'],
      { timeout: 3000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve('');
          return;
        }
        const match = stdout.match(/Path\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
        resolve(match ? match[1].trim() : '');
      }
    );
  });
}

export async function refreshWindowsRegistryPath(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  const [sysPath, userPath] = await Promise.all([
    queryRegPathValue(
      'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'
    ),
    queryRegPathValue('HKCU\\Environment'),
  ]);
  const combined = [sysPath, userPath].filter(Boolean).join(path.delimiter);
  return combined || null;
}

export function buildEnhancedEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  extraPathOverride?: string | null
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  let currentPath = '';

  // Deduplicate case-insensitive Windows PATH / Path keys into a single PATH key
  for (const [key, val] of Object.entries(baseEnv)) {
    if (process.platform === 'win32' && key.toLowerCase() === 'path') {
      if (val) {
        currentPath = currentPath ? `${currentPath}${path.delimiter}${val}` : val;
      }
      continue;
    }
    env[key] = val;
  }

  if (process.platform !== 'win32') {
    return env;
  }

  const home = os.homedir();
  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');

  const mergedRaw = [
    extraPathOverride || '',
    currentPath,
    path.join(appData, 'npm'),
    path.join(localAppData, 'agy', 'bin'),
    path.join(localAppData, 'Programs'),
    path.join(home, '.local', 'bin'),
  ]
    .filter(Boolean)
    .join(path.delimiter);

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const rawDir of mergedRaw.split(path.delimiter)) {
    const dir = rawDir.trim();
    if (!dir) continue;
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(dir);
  }

  env.PATH = deduped.join(path.delimiter);
  return env;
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
        const seen = new Set<string>();

        const addCandidate = (p: string) => {
          const trimmed = p.trim();
          if (!trimmed) return;
          const norm = path.resolve(trimmed).toLowerCase();
          if (seen.has(norm)) return;
          if (!fs.existsSync(trimmed)) return;
          if (isSelfExecutable(trimmed)) return;
          if (isWin) {
            // Skip extensionless POSIX npm shims and PowerShell scripts; require runnable Windows binary/batch
            if (!/\.(exe|cmd|bat)$/i.test(trimmed)) return;
          }
          seen.add(norm);
          candidates.push(trimmed);
        };

        // Respect user's PATH order from where.exe / which first
        if (!err && stdout) {
          for (const rawLine of stdout.split(/\r?\n/)) {
            addCandidate(rawLine);
          }
        }

        if (isWin) {
          const home = os.homedir();
          const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
          const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
          const fallbackPaths = [
            path.join(localAppData, 'agy', 'bin', 'agy.exe'),
            path.join(appData, 'npm', 'agy.cmd'),
            path.join(localAppData, 'Programs', 'agy', 'agy.exe'),
            path.join(home, '.local', 'bin', 'agy.exe'),
            path.join(home, '.local', 'bin', 'agy.cmd'),
          ];
          for (const fb of fallbackPaths) {
            addCandidate(fb);
          }
        }

        resolve(candidates[0] ?? null);
      }
    );
  });
}

function parseCommandLine(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    args.push(current);
  }
  return args;
}

function isExplicitAuthError(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('unauthenticated') ||
    lower.includes('not authenticated') ||
    lower.includes('missing credentials') ||
    lower.includes('authentication required') ||
    lower.includes('login required') ||
    lower.includes('invalid api key') ||
    lower.includes('please authenticate')
  );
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

interface PendingRpcEntry {
  method: string;
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout | null;
}

class AgySessionProcess {
  readonly chatId: string;
  cwd: string;
  private mcpSignature = '';
  private proc: ChildProcessWithoutNullStreams | null = null;
  private stdoutRl: ReadlineInterface | null = null;
  private stderrRl: ReadlineInterface | null = null;
  private rpcSeq = 0;
  private acpSessionId: string | null = null;
  private readyPromise: Promise<void> | null = null;
  private pendingRpc = new Map<number, PendingRpcEntry>();
  private pendingPermissions = new Map<string, PermissionOption[]>();
  private recentStderr: string[] = [];
  private cancelKillTimer: NodeJS.Timeout | null = null;
  private hasActivePrompt = false;
  private promptReceivedOutput = false;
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

  private logLifecycle(message: string): void {
    this.broadcast({
      type: 'bridge_log',
      chatId: this.chatId,
      message,
    });
  }

  private isAlive(): boolean {
    return (
      this.proc !== null &&
      !this.proc.killed &&
      this.proc.exitCode === null &&
      this.proc.signalCode === null
    );
  }

  async ensureStarted(cwd: string, mcpServers: McpConfigInput[] = []): Promise<void> {
    const trimmedCwd = cwd.trim();
    let isValidDir = false;
    try {
      isValidDir = Boolean(trimmedCwd) && fs.statSync(trimmedCwd).isDirectory();
    } catch {
      isValidDir = false;
    }
    if (!isValidDir) {
      throw new Error(
        `Workspace directory does not exist or is not a folder: ${trimmedCwd || '(empty)'}`
      );
    }

    const nextMcpSig = JSON.stringify(mcpServers);
    const configChanged =
      (this.cwd !== '' && this.cwd !== trimmedCwd) ||
      (this.mcpSignature !== '' && this.mcpSignature !== nextMcpSig);

    // If a startup/warmup promise is already in flight for the same config, await it (even before proc is assigned!)
    if (this.readyPromise && !configChanged && (!this.proc || this.isAlive())) {
      await this.readyPromise;
      if (this.isAlive() && this.acpSessionId) {
        return;
      }
      this.kill();
    } else if (this.proc && (!this.isAlive() || configChanged)) {
      this.logLifecycle(
        !this.isAlive()
          ? 'discarding exited agy acp process; respawning'
          : 'workspace or MCP config changed; restarting agy acp'
      );
      this.kill();
    }

    this.cwd = trimmedCwd;
    this.mcpSignature = nextMcpSig;

    const promise = this.spawnAndHandshake(mcpServers);
    this.readyPromise = promise;
    try {
      await promise;
    } catch (err) {
      if (this.readyPromise === promise) {
        this.readyPromise = null;
      }
      this.kill();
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

    this.recentStderr = [];
    const isBatch = isWin && /\.(cmd|bat)$/i.test(agyPath);

    this.logLifecycle(`spawn: ${agyPath} acp (cwd: ${this.cwd})`);

    // Avoid shell injection on special chars (&, %, ^, !) by never passing shell: true
    const proc = isBatch
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', agyPath, 'acp'], {
          cwd: this.cwd,
          stdio: ['pipe', 'pipe', 'pipe'],
          shell: false,
          env,
          windowsHide: true,
        })
      : spawn(agyPath, ['acp'], {
          cwd: this.cwd,
          stdio: ['pipe', 'pipe', 'pipe'],
          shell: false,
          env,
          windowsHide: true,
        });

    this.proc = proc;
    let didEmitExit = false;

    const emitSingleExit = (
      code: number | null,
      signal: NodeJS.Signals | null,
      errPrefix?: string
    ) => {
      if (didEmitExit) return;
      didEmitExit = true;
      const tailLines = this.recentStderr.slice(-5);
      const base =
        errPrefix ??
        `agy acp exited (code=${code ?? 'null'}, signal=${signal ?? 'none'})`;
      const detail =
        tailLines.length > 0 ? `${base}\n${tailLines.join('\n')}` : base;
      const wasIdle = !this.hasActivePrompt;
      this.logLifecycle(base);
      this.broadcast({
        type: 'process_exit',
        chatId: this.chatId,
        code,
        signal,
        idle: wasIdle,
        message: detail,
      });
      this.cleanup(detail);
    };

    // Prevent EPIPE on stdin from crashing the Electron main process
    proc.stdin.on('error', (err) => {
      this.logLifecycle(`stdin error: ${err.message}`);
    });

    proc.on('error', (err) => {
      const msg = `Failed to spawn agy acp: ${err.message}`;
      this.broadcast({
        type: 'stderr',
        chatId: this.chatId,
        message: msg,
      });
      emitSingleExit(null, null, msg);
    });

    proc.on('exit', (code, signal) => {
      emitSingleExit(code, signal);
    });

    this.stdoutRl = createInterface({ input: proc.stdout });
    this.stdoutRl.on('line', (line) => {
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

    this.stderrRl = createInterface({ input: proc.stderr });
    this.stderrRl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      this.recentStderr.push(trimmed);
      if (this.recentStderr.length > 10) {
        this.recentStderr.shift();
      }
      if (isExplicitAuthError(trimmed)) {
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

    // ACP JSON-RPC 2.0 handshake: do not advertise unimplemented fs capabilities
    await this.sendRequest(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: {},
      },
      15_000
    );
    this.logLifecycle('initialize ok');

    const formattedMcps = mcpServers
      .filter((s) => s.name && s.command)
      .map((s) => {
        const parts = parseCommandLine(s.command.trim());
        return {
          name: s.name,
          command: parts[0] ?? s.command.trim(),
          args: parts.slice(1),
          env: [] as Array<{ name: string; value: string }>,
        };
      });

    const sessionResult = (await this.sendRequest(
      'session/new',
      {
        cwd: this.cwd,
        mcpServers: formattedMcps,
      },
      30_000
    )) as {
      sessionId?: string;
      configOptions?: unknown[];
      models?: { availableModels?: unknown[]; currentModelId?: string };
    } | null;

    if (!sessionResult?.sessionId) {
      throw new Error('ACP session/new succeeded without returning a sessionId');
    }

    this.acpSessionId = sessionResult.sessionId;
    this.logLifecycle(`session/new ok (${this.acpSessionId.slice(0, 8)})`);

    // Broadcast live model & config options discovered from agy acp
    this.broadcast({
      type: 'session_config',
      chatId: this.chatId,
      configOptions: Array.isArray(sessionResult.configOptions)
        ? sessionResult.configOptions
        : undefined,
      models: sessionResult.models?.availableModels,
      currentModelId: sessionResult.models?.currentModelId,
    });
  }

  private handleRpcMessage(msg: RpcMessage): void {
    // Response to our outgoing JSON-RPC request
    if (msg.id !== undefined && msg.method === undefined) {
      const numId = Number(msg.id);
      const pending = this.pendingRpc.get(numId);
      if (pending) {
        this.pendingRpc.delete(numId);
        if (pending.timer) clearTimeout(pending.timer);
        if (msg.error) {
          const errMsg =
            msg.error.message ?? `ACP RPC Error (code ${msg.error.code ?? 'unknown'})`;
          this.logLifecycle(`rpc error (${pending.method}): ${errMsg}`);
          if (isExplicitAuthError(errMsg)) {
            this.broadcast({
              type: 'auth_required',
              chatId: this.chatId,
              message: errMsg,
            });
          }
          pending.reject(new Error(`${pending.method}: ${errMsg}`));
        } else {
          pending.resolve(msg.result);
        }
      }
      return;
    }

    if (msg.method === 'session/update') {
      if (this.hasActivePrompt) {
        this.promptReceivedOutput = true;
      }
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
    } else if (msg.id !== undefined && msg.method) {
      // Unhandled server-to-client request: return JSON-RPC -32601 Method not found
      try {
        this.sendRaw({
          jsonrpc: '2.0',
          id: msg.id,
          error: {
            code: -32601,
            message: `Method not found: ${msg.method}`,
          },
        });
      } catch {
        // ignore if stdin closed
      }
    }
  }

  private sendRaw(obj: Record<string, unknown>): void {
    if (!this.isAlive() || !this.proc || !this.proc.stdin.writable) {
      throw new Error('agy acp process is not running');
    }
    this.proc.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  sendRequest(
    method: string,
    params: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<unknown> {
    const id = ++this.rpcSeq;
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      if (timeoutMs && timeoutMs > 0) {
        timer = setTimeout(() => {
          const entry = this.pendingRpc.get(id);
          if (entry) {
            this.pendingRpc.delete(id);
            reject(new Error(`${method}: timed out after ${Math.round(timeoutMs / 1000)}s`));
          }
        }, timeoutMs);
      }
      this.pendingRpc.set(id, { method, resolve, reject, timer });
      try {
        this.sendRaw({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        this.pendingRpc.delete(id);
        if (timer) clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async sendPrompt(text: string): Promise<unknown> {
    if (!this.acpSessionId) {
      throw new Error('ACP session is not initialized (missing sessionId)');
    }
    if (this.cancelKillTimer) {
      clearTimeout(this.cancelKillTimer);
      this.cancelKillTimer = null;
    }
    this.hasActivePrompt = true;
    this.promptReceivedOutput = false;
    this.logLifecycle(`prompt sent (${text.length} chars)`);
    try {
      return await this.sendRequest('session/prompt', {
        sessionId: this.acpSessionId,
        prompt: [{ type: 'text', text }],
      });
    } finally {
      this.hasActivePrompt = false;
      if (this.cancelKillTimer) {
        clearTimeout(this.cancelKillTimer);
        this.cancelKillTimer = null;
      }
    }
  }

  didReceivePromptOutput(): boolean {
    return this.promptReceivedOutput;
  }

  async setConfigOption(configId: string, value: string): Promise<void> {
    if (!this.acpSessionId) {
      throw new Error('ACP session is not initialized');
    }
    const res = (await this.sendRequest(
      'session/set_config_option',
      {
        sessionId: this.acpSessionId,
        configId,
        value,
      },
      15_000
    )) as { configOptions?: unknown[] } | null;
    this.logLifecycle(`config ${configId} -> ${value}`);
    if (res && Array.isArray(res.configOptions)) {
      this.broadcast({
        type: 'session_config',
        chatId: this.chatId,
        configOptions: res.configOptions,
      });
    }
  }

  async setModel(modelId: string): Promise<void> {
    if (!this.acpSessionId) {
      throw new Error('ACP session is not initialized');
    }
    await this.sendRequest(
      'session/set_model',
      {
        sessionId: this.acpSessionId,
        modelId,
      },
      15_000
    );
    this.logLifecycle(`model -> ${modelId}`);
    this.broadcast({
      type: 'session_config',
      chatId: this.chatId,
      currentModelId: modelId,
    });
  }

  cancelTurn(): void {
    if (!this.isAlive() || !this.acpSessionId) {
      this.kill();
      return;
    }
    this.logLifecycle('sending session/cancel');
    try {
      this.sendRaw({
        jsonrpc: '2.0',
        method: 'session/cancel',
        params: { sessionId: this.acpSessionId },
      });
    } catch {
      this.kill();
      return;
    }

    // Fallback force-kill only if session/cancel does not settle within 3.5s
    if (this.cancelKillTimer) clearTimeout(this.cancelKillTimer);
    this.cancelKillTimer = setTimeout(() => {
      this.cancelKillTimer = null;
      if (this.pendingRpc.size > 0) {
        this.logLifecycle('session/cancel timed out; terminating agy acp');
        this.kill();
      }
    }, 3500);
  }

  async authenticate(): Promise<void> {
    await this.sendRequest('authenticate', { methodId: 'oauth-personal' }, 120_000);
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
      const msg = `Failed to write permission reply: ${err instanceof Error ? err.message : String(err)}`;
      this.broadcast({
        type: 'turn_error',
        chatId: this.chatId,
        message: msg,
      });
      this.broadcast({ type: 'prompt_done', chatId: this.chatId, failed: true });
    }
  }

  kill(sync = false): void {
    if (this.cancelKillTimer) {
      clearTimeout(this.cancelKillTimer);
      this.cancelKillTimer = null;
    }
    const proc = this.proc;
    this.proc = null;
    if (proc && !proc.killed && proc.exitCode === null) {
      if (process.platform === 'win32' && proc.pid) {
        try {
          if (sync) {
            spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
              stdio: 'ignore',
              windowsHide: true,
              timeout: 4000,
            });
          } else {
            spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {
              stdio: 'ignore',
              windowsHide: true,
            });
          }
        } catch {
          proc.kill('SIGTERM');
        }
      } else {
        proc.kill('SIGTERM');
      }
    }
    this.cleanup('agy acp process closed');
  }

  private cleanup(reason: string): void {
    if (this.cancelKillTimer) {
      clearTimeout(this.cancelKillTimer);
      this.cancelKillTimer = null;
    }
    if (this.stdoutRl) {
      try {
        this.stdoutRl.close();
      } catch {
        // ignore
      }
      this.stdoutRl = null;
    }
    if (this.stderrRl) {
      try {
        this.stderrRl.close();
      } catch {
        // ignore
      }
      this.stderrRl = null;
    }
    for (const pending of this.pendingRpc.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pendingRpc.clear();
    this.pendingPermissions.clear();
    this.proc = null;
    this.acpSessionId = null;
    this.readyPromise = null;
  }
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin || origin === 'null' || origin.startsWith('file://')) return true;
  return (
    origin.startsWith('http://localhost:') ||
    origin === 'http://localhost' ||
    origin.startsWith('http://127.0.0.1:') ||
    origin === 'http://127.0.0.1'
  );
}

function verifyBearerToken(req: IncomingMessage, expectedToken?: string): boolean {
  if (!expectedToken) return true;
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const provided = url.searchParams.get('token') ?? '';
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expectedToken, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function createBridgeServer(
  port: number,
  host: string,
  authToken?: string
): Promise<AcpBridgeHandle> {
  return new Promise((resolve, reject) => {
    const sessions = new Map<string, AgySessionProcess>();
    const clients = new Set<WebSocket>();
    let stopped = false;
    let orphanTimer: NodeJS.Timeout | null = null;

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

      wss.on('connection', (ws, req) => {
        if (
          !isAllowedOrigin(req.headers.origin) ||
          !verifyBearerToken(req, authToken)
        ) {
          ws.close(1008, 'Unauthorized');
          return;
        }

        if (orphanTimer) {
          clearTimeout(orphanTimer);
          orphanTimer = null;
        }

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
            try {
              if (!cwd || !fs.statSync(cwd).isDirectory()) return;
            } catch {
              return;
            }
            const mcpServers = Array.isArray(msg.mcpServers)
              ? (msg.mcpServers as McpConfigInput[])
              : [];
            let proc = sessions.get(chatId);
            if (!proc) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }
            proc.ensureStarted(cwd, mcpServers).catch((err) => {
              broadcast({
                type: 'bridge_log',
                chatId,
                message: `warmup deferred: ${err instanceof Error ? err.message : String(err)}`,
              });
            });
          } else if (type === 'prompt') {
            const cwd = String(msg.cwd ?? '');
            const text = String(msg.text ?? '');
            const mcpServers = Array.isArray(msg.mcpServers)
              ? (msg.mcpServers as McpConfigInput[])
              : [];

            let proc = sessions.get(chatId);
            const wasExisting = Boolean(proc);
            if (!proc) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }

            try {
              await proc.ensureStarted(cwd, mcpServers);
              let promptResult: unknown;
              try {
                promptResult = await proc.sendPrompt(text);
              } catch (firstErr) {
                // Auto-recover once if a stale/pre-warmed process died with 0 output received
                if (wasExisting && !proc.didReceivePromptOutput()) {
                  broadcast({
                    type: 'bridge_log',
                    chatId,
                    message: 'stale session exited with 0 output; respawning fresh agy acp and retrying once',
                  });
                  proc.kill();
                  proc = new AgySessionProcess(chatId, cwd, broadcast);
                  sessions.set(chatId, proc);
                  await proc.ensureStarted(cwd, mcpServers);
                  promptResult = await proc.sendPrompt(text);
                } else {
                  throw firstErr;
                }
              }
              const usage =
                promptResult && typeof promptResult === 'object'
                  ? (promptResult as Record<string, unknown>).usage
                  : undefined;
              broadcast({
                type: 'prompt_done',
                chatId,
                failed: false,
                ...(usage ? { usage } : {}),
              });
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              broadcast({
                type: 'turn_error',
                chatId,
                message: errMsg,
              });
              broadcast({ type: 'prompt_done', chatId, failed: true });
            }
          } else if (type === 'set_config_option') {
            const configId = String(msg.configId ?? '');
            const value = String(msg.value ?? '');
            const cwd = String(msg.cwd ?? '');
            if (!configId || !value) return;
            let proc = sessions.get(chatId);
            if (!proc && cwd) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }
            if (proc) {
              try {
                if (cwd) await proc.ensureStarted(cwd, []);
                await proc.setConfigOption(configId, value);
              } catch (err) {
                broadcast({
                  type: 'bridge_log',
                  chatId,
                  message: `set_config_option failed: ${err instanceof Error ? err.message : String(err)}`,
                });
              }
            }
          } else if (type === 'set_model') {
            const modelId = String(msg.modelId ?? '');
            const cwd = String(msg.cwd ?? '');
            if (!modelId) return;
            let proc = sessions.get(chatId);
            if (!proc && cwd) {
              proc = new AgySessionProcess(chatId, cwd, broadcast);
              sessions.set(chatId, proc);
            }
            if (proc) {
              try {
                if (cwd) await proc.ensureStarted(cwd, []);
                await proc.setModel(modelId);
              } catch (err) {
                broadcast({
                  type: 'bridge_log',
                  chatId,
                  message: `set_model failed: ${err instanceof Error ? err.message : String(err)}`,
                });
              }
            }
          } else if (type === 'permission_reply') {
            const proc = sessions.get(chatId);
            const rpcId = msg.rpcId as number | string | undefined;
            const decision = msg.decision === 'approve' ? 'approve' : 'reject';
            if (proc && rpcId !== undefined) {
              proc.replyPermission(rpcId, decision);
            }
          } else if (type === 'authenticate') {
            const cwd = String(msg.cwd ?? os.homedir());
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
                type: 'turn_error',
                chatId,
                message: `Authentication failed: ${err instanceof Error ? err.message : String(err)}`,
              });
            }
          } else if (type === 'cancel') {
            const proc = sessions.get(chatId);
            if (proc) {
              proc.cancelTurn();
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
          if (clients.size === 0 && !stopped && !orphanTimer) {
            orphanTimer = setTimeout(() => {
              orphanTimer = null;
              if (clients.size === 0) {
                for (const proc of sessions.values()) {
                  proc.cancelTurn();
                }
              }
            }, ORPHAN_CLEANUP_DELAY_MS);
          }
        });
      });

      const stop = async (): Promise<void> => {
        if (stopped) return;
        stopped = true;
        if (orphanTimer) {
          clearTimeout(orphanTimer);
          orphanTimer = null;
        }
        for (const proc of sessions.values()) {
          proc.kill(true);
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
  host = DEFAULT_HOST,
  authToken?: string
): Promise<AcpBridgeHandle> {
  try {
    return await createBridgeServer(port, host, authToken);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'EADDRINUSE' && port !== 0) {
      return await createBridgeServer(0, host, authToken);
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

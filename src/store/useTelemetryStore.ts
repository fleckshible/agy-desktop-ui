import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export type AgentState = 'IDLE' | 'THINKING' | 'TOOL_ACTIVE' | 'APPROVAL_GATE';
export type StepStatus = 'running' | 'done' | 'rejected';
export type NavTab = 'chat' | 'models' | 'plugins' | 'usage' | 'settings';
export type ThinkingLevel = string;
export type ApprovalPolicy = 'always-ask' | 'auto-safe' | 'auto-all';
export type InspectorTab = 'changes' | 'tasks' | 'activity';
export type RunLogTag = 'THOUGHT' | 'TOOL' | 'DIFF' | 'GATE' | 'SYS';

export interface AcpConfigOptionValue {
  value: string;
  name: string;
  description?: string;
}

export interface AcpConfigOption {
  id: string;
  name: string;
  category?: string;
  type?: string;
  currentValue?: string;
  options?: AcpConfigOptionValue[];
}

export interface AcpAvailableModel {
  modelId: string;
  name: string;
  description?: string;
}

export interface EffortOption {
  value: string;
  label: string;
  compositeModelId?: string;
}

export interface LiveModelEntry {
  id: string;
  name: string;
  description?: string;
  effortOptions: EffortOption[];
}

export interface ContextWindowUsage {
  used: number;
  size: number;
}

export interface WorkerRow {
  id: string;
  label: string;
  tool: string;
  model: string;
  status: StepStatus;
  durationMs: number;
  startedAt: number;
  outputTail?: string;
}

export interface StepItem {
  id: string;
  code: string;
  title: string;
  status: StepStatus;
  thoughtBuffer: string;
  workers: WorkerRow[];
  startedAt: number;
  durationMs: number;
}

export interface PendingApproval {
  id: string;
  title: string;
  summary: string;
  diffPreview: string;
}

export interface RunLogEntry {
  id: string;
  timestamp: string;
  tag: RunLogTag;
  message: string;
}

export interface DiffLine {
  lineNum: number | null;
  type: 'context' | 'add' | 'remove' | 'hunk';
  content: string;
}

export interface ActiveDiff {
  filePath: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface FeedMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  timestamp: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cachedTokens: number;
  requests: number;
  toolCalls: number;
  activeTimeMs: number;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
  workspacePath: string;
  selectedModel: string;
  plannerModel: string;
  executorModel: string;
  thinkingLevel: ThinkingLevel;
  swarmEnabled: boolean;
  agentState: AgentState;
  messages: FeedMessage[];
  steps: StepItem[];
  activeDiff: ActiveDiff | null;
  pendingApproval: PendingApproval | null;
  pendingApprovals: PendingApproval[];
  runLog: RunLogEntry[];
  tokenUsage: TokenUsage;
  contextWindow: ContextWindowUsage | null;
}

export interface ModelOption {
  id: string;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  contextWindow: string;
  latency: string;
}

export interface RoutingModelOption {
  id: string;
  name: string;
  shortName: string;
  note: string;
}

export interface ExtensionPlugin {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
}

export interface McpServerItem {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  toolsCount: number;
  command: string;
}

const EFFORT_SUFFIX_RE = /-(xhigh|high|medium|low)$/i;
const EFFORT_NAME_RE = /\s*\((xhigh|extra|high|medium|low)\)\s*$/i;

function formatEffortLabel(val: string): string {
  const lower = val.toLowerCase();
  if (lower === 'xhigh') return 'Extra';
  if (lower === 'high') return 'High';
  if (lower === 'medium') return 'Medium';
  if (lower === 'low') return 'Low';
  return val.charAt(0).toUpperCase() + val.slice(1);
}

export function formatModelIdFallback(modelId: string): string {
  if (!modelId) return 'Default';
  return modelId
    .split('-')
    .map((p) => (p.length > 0 ? p[0].toUpperCase() + p.slice(1) : p))
    .join(' ');
}

function parseSessionConfigToModels(payload: {
  configOptions?: AcpConfigOption[];
  models?: AcpAvailableModel[];
  currentModelId?: string;
}): {
  liveModels: LiveModelEntry[];
  modelConfigId: string | null;
  effortConfigId: string | null;
  effortOptions: EffortOption[];
  currentModel: string | null;
  currentEffort: string | null;
} {
  const configOptions = Array.isArray(payload.configOptions)
    ? payload.configOptions
    : [];
  const availableModels = Array.isArray(payload.models) ? payload.models : [];

  const modelCfg = configOptions.find(
    (c) => c.category === 'model' || c.id === 'model'
  );
  const effortCfg = configOptions.find(
    (c) =>
      c.category === 'thought_level' ||
      c.id === 'thought_level' ||
      c.category === 'effort' ||
      c.id === 'effort'
  );

  // Build per-base-model effort map from composite availableModels (if provided)
  const compositeEffortsByBase = new Map<string, EffortOption[]>();
  const compositeNamesByBase = new Map<string, string>();
  for (const m of availableModels) {
    const suffixMatch = EFFORT_SUFFIX_RE.exec(m.modelId);
    if (suffixMatch) {
      const effortVal = suffixMatch[1].toLowerCase();
      const baseId = m.modelId.slice(0, -suffixMatch[0].length);
      const baseName = m.name.replace(EFFORT_NAME_RE, '').trim() || baseId;
      compositeNamesByBase.set(baseId, baseName);
      const list = compositeEffortsByBase.get(baseId) ?? [];
      if (!list.some((e) => e.value === effortVal)) {
        list.push({
          value: effortVal,
          label: formatEffortLabel(effortVal),
          compositeModelId: m.modelId,
        });
      }
      compositeEffortsByBase.set(baseId, list);
    }
  }

  const globalEfforts: EffortOption[] = (effortCfg?.options ?? []).map((opt) => ({
    value: opt.value,
    label: opt.name || formatEffortLabel(opt.value),
  }));

  let liveModels: LiveModelEntry[] = [];

  if (modelCfg && Array.isArray(modelCfg.options) && modelCfg.options.length > 0) {
    liveModels = modelCfg.options.map((opt) => {
      const specificEfforts = compositeEffortsByBase.get(opt.value);
      return {
        id: opt.value,
        name: opt.name || formatModelIdFallback(opt.value),
        description: opt.description,
        effortOptions:
          specificEfforts && specificEfforts.length > 0
            ? specificEfforts
            : globalEfforts,
      };
    });
  } else if (availableModels.length > 0) {
    // Collapse effort-qualified composite model IDs cleanly into single model entries
    const grouped = new Map<string, LiveModelEntry>();
    for (const m of availableModels) {
      const suffixMatch = EFFORT_SUFFIX_RE.exec(m.modelId);
      if (suffixMatch) {
        const effortVal = suffixMatch[1].toLowerCase();
        const baseId = m.modelId.slice(0, -suffixMatch[0].length);
        const existing = grouped.get(baseId);
        const effOpt: EffortOption = {
          value: effortVal,
          label: formatEffortLabel(effortVal),
          compositeModelId: m.modelId,
        };
        if (existing) {
          if (!existing.effortOptions.some((e) => e.value === effortVal)) {
            existing.effortOptions.push(effOpt);
          }
        } else {
          grouped.set(baseId, {
            id: baseId,
            name: compositeNamesByBase.get(baseId) || m.name.replace(EFFORT_NAME_RE, '').trim(),
            description: m.description,
            effortOptions: [effOpt],
          });
        }
      } else {
        grouped.set(m.modelId, {
          id: m.modelId,
          name: m.name || formatModelIdFallback(m.modelId),
          description: m.description,
          effortOptions: [],
        });
      }
    }
    liveModels = Array.from(grouped.values());
  }

  let currentModel = modelCfg?.currentValue ?? null;
  let currentEffort = effortCfg?.currentValue ?? null;

  if (!currentModel && payload.currentModelId) {
    const suffixMatch = EFFORT_SUFFIX_RE.exec(payload.currentModelId);
    if (suffixMatch) {
      currentModel = payload.currentModelId.slice(0, -suffixMatch[0].length);
      if (!currentEffort) currentEffort = suffixMatch[1].toLowerCase();
    } else {
      currentModel = payload.currentModelId;
    }
  }

  return {
    liveModels,
    modelConfigId: modelCfg?.id ?? null,
    effortConfigId: effortCfg?.id ?? null,
    effortOptions: globalEfforts,
    currentModel,
    currentEffort,
  };
}

const INITIAL_EXTENSIONS: ExtensionPlugin[] = [
  {
    id: 'ext-format-lint',
    name: 'Auto-Format & Lint',
    description: 'Runs Prettier and ESLint automatically after staged file patches.',
    version: 'v1.4.2',
    enabled: true,
  },
  {
    id: 'ext-compactor',
    name: 'Context Compactor',
    description: 'Summarizes long conversation history to preserve cache hits and token budget.',
    version: 'v2.1.0',
    enabled: true,
  },
  {
    id: 'ext-git-commit',
    name: 'Git Commit Assistant',
    description: 'Generates conventional commit messages and pre-flight diff summaries.',
    version: 'v1.2.0',
    enabled: true,
  },
  {
    id: 'ext-slash-cmds',
    name: 'Custom Slash Commands',
    description: 'Registers workspace-local `/review`, `/bench`, and `/ship` shortcuts.',
    version: 'v1.0.8',
    enabled: true,
  },
];

const INITIAL_MCP_SERVERS: McpServerItem[] = [
  {
    id: 'blender-mcp',
    name: 'blender-mcp',
    description: 'Live 3D scene inspection, mesh scripting, and PBR asset generation via Blender.',
    enabled: false,
    toolsCount: 11,
    command: 'uvx blender-mcp',
  },
  {
    id: 'filesystem',
    name: 'filesystem',
    description: 'Scoped workspace read/write, atomic patching, and AST-aware file search.',
    enabled: false,
    toolsCount: 8,
    command: 'npx @modelcontextprotocol/server-filesystem',
  },
  {
    id: 'git',
    name: 'git',
    description: 'Branch inspection, hunk-level diff staging, blame lookup, and commit history.',
    enabled: false,
    toolsCount: 9,
    command: 'uvx mcp-server-git',
  },
  {
    id: 'vercel-deploy',
    name: 'vercel-deploy',
    description: 'Preview deployments, runtime logs, and environment variable sync.',
    enabled: false,
    toolsCount: 5,
    command: 'npx @vercel/mcp',
  },
];

const DEFAULT_PATH = '/workspace/project';
const MAX_RUN_LOG = 120;
const MAX_STEPS_PER_CHAT = 60;
const MAX_THOUGHT_CHARS = 4000;
const PERSIST_DEBOUNCE_MS = 1500;

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatTimestamp(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export function getFolderBasename(fullPath: string): string {
  const cleaned = fullPath.replace(/[\\/]+$/, '');
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || cleaned || 'workspace';
}

function emptyUsage(): TokenUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    cachedTokens: 0,
    requests: 0,
    toolCalls: 0,
    activeTimeMs: 0,
  };
}

function boundSteps(steps: StepItem[]): StepItem[] {
  const sliced = steps.length > MAX_STEPS_PER_CHAT ? steps.slice(-MAX_STEPS_PER_CHAT) : steps;
  return sliced.map((st, idx) => {
    const isOld = idx < sliced.length - 6;
    if (isOld && st.thoughtBuffer.length > MAX_THOUGHT_CHARS) {
      return {
        ...st,
        thoughtBuffer: `${st.thoughtBuffer.slice(0, MAX_THOUGHT_CHARS)}…`,
      };
    }
    return st;
  });
}

// Debounced persistence driver (Electron userData JSON file with localStorage fallback)
let pendingPersistName: string | null = null;
let pendingPersistValue: string | null = null;
let persistTimer: number | null = null;

function writeStorageNow(name: string, value: string): void {
  if (typeof window !== 'undefined' && window.electronAPI?.savePersistedState) {
    void window.electronAPI.savePersistedState(value).catch(() => {
      try {
        window.localStorage.setItem(name, value);
      } catch {
        // ignore quota errors
      }
    });
    return;
  }
  try {
    window.localStorage.setItem(name, value);
  } catch {
    // ignore quota errors
  }
}

export function flushPersistedState(): void {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (pendingPersistName !== null && pendingPersistValue !== null) {
    const n = pendingPersistName;
    const v = pendingPersistValue;
    pendingPersistName = null;
    pendingPersistValue = null;
    writeStorageNow(n, v);
  }
}

const debouncedStateStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof window !== 'undefined' && window.electronAPI?.loadPersistedState) {
      try {
        const fromDisk = await window.electronAPI.loadPersistedState();
        if (fromDisk) return fromDisk;
      } catch {
        // fallback to localStorage
      }
    }
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string): void => {
    pendingPersistName = name;
    pendingPersistValue = value;
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
    }
    persistTimer = window.setTimeout(() => {
      persistTimer = null;
      flushPersistedState();
    }, PERSIST_DEBOUNCE_MS);
  },
  removeItem: (name: string): void => {
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    pendingPersistName = null;
    pendingPersistValue = null;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // ignore
    }
  },
};

const INITIAL_SESSIONS: ChatSession[] = [
  {
    id: makeId('session'),
    title: 'New chat',
    updatedAt: 'Just now',
    workspacePath: DEFAULT_PATH,
    selectedModel: '',
    plannerModel: '',
    executorModel: '',
    thinkingLevel: '',
    swarmEnabled: true,
    agentState: 'IDLE',
    messages: [],
    steps: [],
    activeDiff: null,
    pendingApproval: null,
    pendingApprovals: [],
    runLog: [],
    tokenUsage: emptyUsage(),
    contextWindow: null,
  },
];

export interface TelemetryState {
  // Global UI & Navigation
  activeTab: NavTab;
  sidebarOpen: boolean;
  ambientCoreEnabled: boolean;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  bridgeConnected: boolean;
  authRequired: boolean;
  agyInstalled: boolean | null;
  agyVersion: string | null;

  // Live ACP Model & Effort Catalog (ephemeral, populated from agy acp)
  liveModels: LiveModelEntry[];
  modelConfigId: string | null;
  effortConfigId: string | null;
  effortOptions: EffortOption[];
  acpConfigLoaded: boolean;

  // Global Defaults & Settings
  userDisplayName: string;
  defaultWorkspacePath: string;
  recentPaths: string[];
  approvalPolicy: ApprovalPolicy;

  // Extensions & MCP Servers
  extensions: ExtensionPlugin[];
  mcpServers: McpServerItem[];

  // Multi-Session Chats
  sessions: ChatSession[];
  activeSessionId: string;

  // Global UI Actions
  setActiveTab: (tab: NavTab) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  toggleAmbientCore: () => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  openInspectorTab: (tab: InspectorTab) => void;
  setBridgeConnected: (connected: boolean) => void;
  setAuthRequired: (required: boolean) => void;
  setAgyStatus: (installed: boolean, version?: string) => void;
  applySessionConfig: (
    payload: {
      configOptions?: AcpConfigOption[];
      models?: AcpAvailableModel[];
      currentModelId?: string;
    },
    sessionId?: string
  ) => void;
  setSessionContextWindow: (used: number, size: number, sessionId?: string) => void;
  setUserDisplayName: (name: string) => void;
  hydrateDefaultWorkspacePath: (path: string) => void;
  setDefaultWorkspacePath: (path: string) => void;
  setApprovalPolicy: (policy: ApprovalPolicy) => void;

  // Extensions & MCP Actions
  toggleExtension: (id: string) => void;
  addExtension: (ext: { name: string; description: string; version?: string }) => void;
  toggleMcpServer: (id: string) => void;
  addMcpServer: (server: { name: string; description: string; command: string }) => void;

  // Session Management
  selectSession: (sessionId: string) => void;
  createNewSession: (options?: { workspacePath?: string; title?: string }) => void;
  renameSession: (sessionId: string, title: string) => void;
  deleteSession: (sessionId: string) => void;

  // Per-Session Actions
  setSessionWorkspacePath: (path: string, sessionId?: string) => void;
  setSessionModel: (modelId: string, sessionId?: string) => void;
  setSessionPlannerModel: (modelId: string, sessionId?: string) => void;
  setSessionExecutorModel: (modelId: string, sessionId?: string) => void;
  setSessionThinkingLevel: (level: ThinkingLevel, sessionId?: string) => void;
  cycleSessionThinkingLevel: (sessionId?: string) => void;
  toggleSessionSwarm: (sessionId?: string) => void;
  setSessionAgentState: (state: AgentState, sessionId?: string) => void;
  appendSessionMessage: (role: 'user' | 'assistant' | 'error', content: string, sessionId?: string) => void;
  appendToLastAssistantMessage: (chunk: string, sessionId?: string) => void;
  upsertSessionStep: (step: StepItem, sessionId?: string) => void;
  appendSessionThoughtChunk: (stepId: string, chunk: string, sessionId?: string) => void;
  upsertSessionWorker: (stepId: string, worker: WorkerRow, sessionId?: string) => void;
  updateSessionStepStatus: (
    stepId: string,
    status: StepStatus,
    durationMs?: number,
    sessionId?: string
  ) => void;
  enqueueSessionApproval: (approval: PendingApproval, sessionId?: string) => void;
  clearSessionApprovals: (sessionId?: string) => void;
  resolveSessionApproval: (decision: 'approved' | 'rejected', sessionId?: string) => void;
  forceResetSession: (sessionId?: string) => void;
  appendSessionRunLog: (tag: RunLogTag, message: string, sessionId?: string) => void;
  setSessionActiveDiff: (diff: ActiveDiff | null, sessionId?: string) => void;
  addSessionTokens: (delta: Partial<TokenUsage>, sessionId?: string) => void;
  reconcileSessionTokens: (
    subtractEstimated: Partial<TokenUsage>,
    addAuthoritative: Partial<TokenUsage>,
    sessionId?: string
  ) => void;
  resetUsageStats: () => void;
}

export function getActiveSession(state: TelemetryState): ChatSession {
  return (
    state.sessions.find((s) => s.id === state.activeSessionId) ??
    state.sessions[0]
  );
}

function updateSessionById(
  sessions: ChatSession[],
  targetId: string,
  updater: (session: ChatSession) => ChatSession
): ChatSession[] {
  return sessions.map((sess) => (sess.id === targetId ? updater(sess) : sess));
}

function sanitizeRehydratedSessions(sessions: ChatSession[]): ChatSession[] {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return INITIAL_SESSIONS;
  }
  const seenSessionIds = new Set<string>();

  return sessions.map((sess) => {
    const rawId = typeof sess.id === 'string' ? sess.id.trim() : '';
    const sessionId = !rawId || seenSessionIds.has(rawId) ? makeId('session') : rawId;
    seenSessionIds.add(sessionId);

    const seenMsgIds = new Set<string>();
    const messages = (sess.messages ?? []).map((m) => {
      const mId = typeof m.id === 'string' ? m.id.trim() : '';
      const nextId = !mId || seenMsgIds.has(mId) ? makeId('msg') : mId;
      seenMsgIds.add(nextId);
      return nextId === m.id ? m : { ...m, id: nextId };
    });

    const seenStepIds = new Set<string>();
    const steps = boundSteps(
      (sess.steps ?? []).map((st) => {
        const sId = typeof st.id === 'string' ? st.id.trim() : '';
        const nextStepId = !sId || seenStepIds.has(sId) ? makeId('step') : sId;
        seenStepIds.add(nextStepId);

        const seenWorkerIds = new Set<string>();
        const workers = (st.workers ?? []).map((w) => {
          const wId = typeof w.id === 'string' ? w.id.trim() : '';
          const nextWId = !wId || seenWorkerIds.has(wId) ? makeId('worker') : wId;
          seenWorkerIds.add(nextWId);
          return {
            ...w,
            id: nextWId,
            status: w.status === 'running' ? ('rejected' as StepStatus) : w.status,
          };
        });

        return {
          ...st,
          id: nextStepId,
          status: st.status === 'running' ? ('rejected' as StepStatus) : st.status,
          workers,
        };
      })
    );

    const wasInterrupted = sess.agentState !== 'IDLE';
    const usage = sess.tokenUsage ?? emptyUsage();
    return {
      ...sess,
      id: sessionId,
      agentState: 'IDLE',
      pendingApproval: null,
      pendingApprovals: [],
      messages,
      contextWindow: sess.contextWindow ?? null,
      tokenUsage: {
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
        thinkingTokens: usage.thinkingTokens ?? 0,
        cachedTokens: usage.cachedTokens ?? 0,
        requests: usage.requests ?? 0,
        toolCalls: usage.toolCalls ?? 0,
        activeTimeMs: usage.activeTimeMs ?? 0,
      },
      steps,
      runLog: wasInterrupted
        ? [
            ...(sess.runLog ?? []).slice(-(MAX_RUN_LOG - 1)),
            {
              id: makeId('log'),
              timestamp: formatTimestamp(),
              tag: 'SYS' as RunLogTag,
              message: 'session restored after reload (previous run interrupted)',
            },
          ]
        : sess.runLog ?? [],
    };
  });
}

export const useTelemetryStore = create<TelemetryState>()(
  persist(
    (set) => ({
      activeTab: 'chat',
      sidebarOpen: true,
      ambientCoreEnabled: true,
      inspectorOpen: false,
      inspectorTab: 'changes',
      bridgeConnected: false,
      authRequired: false,
      agyInstalled: null,
      agyVersion: null,

      liveModels: [],
      modelConfigId: null,
      effortConfigId: null,
      effortOptions: [],
      acpConfigLoaded: false,

      userDisplayName: '',
      defaultWorkspacePath: DEFAULT_PATH,
      recentPaths: [DEFAULT_PATH],
      approvalPolicy: 'always-ask',

      extensions: INITIAL_EXTENSIONS,
      mcpServers: INITIAL_MCP_SERVERS,

      sessions: INITIAL_SESSIONS,
      activeSessionId: INITIAL_SESSIONS[0].id,

      setActiveTab: (activeTab) => set({ activeTab }),
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      toggleAmbientCore: () => set((s) => ({ ambientCoreEnabled: !s.ambientCoreEnabled })),
      setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
      toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
      openInspectorTab: (inspectorTab) => set({ inspectorOpen: true, inspectorTab }),
      setBridgeConnected: (bridgeConnected) =>
        set((s) => (s.bridgeConnected === bridgeConnected ? s : { bridgeConnected })),
      setAuthRequired: (authRequired) =>
        set((s) => (s.authRequired === authRequired ? s : { authRequired })),
      setAgyStatus: (agyInstalled, version) =>
        set({ agyInstalled, agyVersion: version ?? null }),
      applySessionConfig: (payload, sessionId) =>
        set((s) => {
          const parsed = parseSessionConfigToModels(payload);
          const targetId = sessionId ?? s.activeSessionId;
          const nextLiveModels =
            parsed.liveModels.length > 0 ? parsed.liveModels : s.liveModels;
          const nextModelConfigId = parsed.modelConfigId ?? s.modelConfigId;
          const nextEffortConfigId = parsed.effortConfigId ?? s.effortConfigId;
          const nextEffortOptions =
            parsed.effortOptions.length > 0 ? parsed.effortOptions : s.effortOptions;

          return {
            liveModels: nextLiveModels,
            modelConfigId: nextModelConfigId,
            effortConfigId: nextEffortConfigId,
            effortOptions: nextEffortOptions,
            acpConfigLoaded: nextLiveModels.length > 0 || s.acpConfigLoaded,
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              selectedModel: parsed.currentModel ?? sess.selectedModel,
              thinkingLevel: parsed.currentEffort ?? sess.thinkingLevel,
            })),
          };
        }),
      setSessionContextWindow: (used, size, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              contextWindow: size > 0 ? { used, size } : sess.contextWindow,
            })),
          };
        }),
      setUserDisplayName: (userDisplayName) => set({ userDisplayName }),
      hydrateDefaultWorkspacePath: (homePath) =>
        set((s) => {
          const clean = homePath.trim();
          if (!clean) return s;
          const shouldUpdateDefault = s.defaultWorkspacePath === DEFAULT_PATH;
          return {
            defaultWorkspacePath: shouldUpdateDefault ? clean : s.defaultWorkspacePath,
            recentPaths: [
              clean,
              ...s.recentPaths.filter((p) => p !== DEFAULT_PATH && p !== clean),
            ].slice(0, 6),
            sessions: s.sessions.map((sess) =>
              sess.workspacePath === DEFAULT_PATH
                ? { ...sess, workspacePath: clean }
                : sess
            ),
          };
        }),
      setDefaultWorkspacePath: (defaultWorkspacePath) => set({ defaultWorkspacePath }),
      setApprovalPolicy: (approvalPolicy) => set({ approvalPolicy }),

      toggleExtension: (id) =>
        set((s) => ({
          extensions: s.extensions.map((ext) =>
            ext.id === id ? { ...ext, enabled: !ext.enabled } : ext
          ),
        })),

      addExtension: ({ name, description, version }) =>
        set((s) => {
          const clean = name.trim();
          if (!clean) return s;
          const next: ExtensionPlugin = {
            id: makeId('ext'),
            name: clean,
            description: description.trim() || 'Custom agy workspace plugin.',
            version: version?.trim() || 'v1.0.0',
            enabled: true,
          };
          return { extensions: [next, ...s.extensions] };
        }),

      toggleMcpServer: (id) =>
        set((s) => ({
          mcpServers: s.mcpServers.map((srv) =>
            srv.id === id ? { ...srv, enabled: !srv.enabled } : srv
          ),
        })),

      addMcpServer: ({ name, description, command }) =>
        set((s) => {
          const clean = name.trim();
          if (!clean) return s;
          const next: McpServerItem = {
            id: makeId('mcp'),
            name: clean,
            description: description.trim() || 'Custom MCP server integration.',
            enabled: true,
            toolsCount: 4,
            command: command.trim() || `npx ${clean}`,
          };
          return { mcpServers: [next, ...s.mcpServers] };
        }),

      selectSession: (sessionId) =>
        set((s) => {
          if (!s.sessions.some((sess) => sess.id === sessionId)) return s;
          return { activeSessionId: sessionId, activeTab: 'chat' };
        }),

      createNewSession: (options) =>
        set((s) => {
          const id = makeId('session');
          const chosenPath = options?.workspacePath?.trim() || s.defaultWorkspacePath;
          const folder = getFolderBasename(chosenPath);
          const chosenTitle = options?.title?.trim() || folder || 'New chat';
          const recentPaths = [
            chosenPath,
            ...s.recentPaths.filter((p) => p !== chosenPath),
          ].slice(0, 6);

          const newSess: ChatSession = {
            id,
            title: chosenTitle,
            updatedAt: 'Just now',
            workspacePath: chosenPath,
            selectedModel: s.liveModels[0]?.id ?? '',
            plannerModel: '',
            executorModel: '',
            thinkingLevel: s.effortOptions[0]?.value ?? '',
            swarmEnabled: true,
            agentState: 'IDLE',
            messages: [],
            steps: [],
            activeDiff: null,
            pendingApproval: null,
            pendingApprovals: [],
            runLog: [],
            tokenUsage: emptyUsage(),
            contextWindow: null,
          };
          return {
            recentPaths,
            sessions: [newSess, ...s.sessions],
            activeSessionId: id,
            activeTab: 'chat',
          };
        }),

      renameSession: (sessionId, title) =>
        set((s) => {
          const clean = title.trim();
          if (!clean) return s;
          return {
            sessions: updateSessionById(s.sessions, sessionId, (sess) => ({
              ...sess,
              title: clean,
            })),
          };
        }),

      deleteSession: (sessionId) => {
        set((s) => {
          const remaining = s.sessions.filter((sess) => sess.id !== sessionId);
          if (remaining.length === 0) {
            const freshId = makeId('session');
            const fresh: ChatSession = {
              id: freshId,
              title: 'New chat',
              updatedAt: 'Just now',
              workspacePath: s.defaultWorkspacePath,
              selectedModel: s.liveModels[0]?.id ?? '',
              plannerModel: '',
              executorModel: '',
              thinkingLevel: s.effortOptions[0]?.value ?? '',
              swarmEnabled: true,
              agentState: 'IDLE',
              messages: [],
              steps: [],
              activeDiff: null,
              pendingApproval: null,
              pendingApprovals: [],
              runLog: [],
              tokenUsage: emptyUsage(),
              contextWindow: null,
            };
            return {
              sessions: [fresh],
              activeSessionId: freshId,
              activeTab: 'chat',
            };
          }
          const nextActive =
            s.activeSessionId === sessionId ? remaining[0].id : s.activeSessionId;
          return {
            sessions: remaining,
            activeSessionId: nextActive,
          };
        });
        // Flush immediately so deleting a chat is persisted right away
        window.setTimeout(() => flushPersistedState(), 0);
      },

      setSessionWorkspacePath: (path, sessionId) =>
        set((s) => {
          const clean = path.trim();
          if (!clean) return s;
          const targetId = sessionId ?? s.activeSessionId;
          const recentPaths = [
            clean,
            ...s.recentPaths.filter((p) => p !== clean),
          ].slice(0, 6);
          return {
            recentPaths,
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              workspacePath: clean,
              runLog: [
                ...sess.runLog.slice(-(MAX_RUN_LOG - 1)),
                {
                  id: makeId('log'),
                  timestamp: formatTimestamp(),
                  tag: 'SYS',
                  message: `workspace path -> ${clean}`,
                },
              ],
            })),
          };
        }),

      setSessionModel: (modelId, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              selectedModel: modelId,
              runLog: [
                ...sess.runLog.slice(-(MAX_RUN_LOG - 1)),
                {
                  id: makeId('log'),
                  timestamp: formatTimestamp(),
                  tag: 'SYS',
                  message: `model -> ${modelId}`,
                },
              ],
            })),
          };
        }),

      setSessionPlannerModel: (plannerModel, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              plannerModel,
            })),
          };
        }),

      setSessionExecutorModel: (executorModel, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              executorModel,
            })),
          };
        }),

      setSessionThinkingLevel: (thinkingLevel, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              thinkingLevel,
            })),
          };
        }),

      cycleSessionThinkingLevel: (sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          const order: ThinkingLevel[] = ['low', 'medium', 'high'];
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              thinkingLevel: order[(order.indexOf(sess.thinkingLevel) + 1) % order.length],
            })),
          };
        }),

      toggleSessionSwarm: (sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              swarmEnabled: !sess.swarmEnabled,
            })),
          };
        }),

      setSessionAgentState: (agentState, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          const existing = s.sessions.find((sess) => sess.id === targetId);
          if (!existing || existing.agentState === agentState) return s;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              agentState,
            })),
          };
        }),

      appendSessionMessage: (role, content, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          const msg: FeedMessage = {
            id: makeId('msg'),
            role,
            content,
            timestamp: formatTimestamp(),
          };
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => {
              const shouldRename =
                role === 'user' &&
                (sess.title === 'New chat' || sess.title.startsWith('New Chat'));
              return {
                ...sess,
                title: shouldRename
                  ? content.slice(0, 28) + (content.length > 28 ? '…' : '')
                  : sess.title,
                updatedAt: 'Just now',
                messages: [...sess.messages.slice(-49), msg],
              };
            }),
          };
        }),

      appendToLastAssistantMessage: (chunk, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => {
              if (sess.messages.length === 0) return sess;
              const lastIdx = sess.messages.length - 1;
              const last = sess.messages[lastIdx];
              if (last.role !== 'assistant') return sess;
              const nextMessages = [...sess.messages];
              nextMessages[lastIdx] = { ...last, content: last.content + chunk };
              return { ...sess, messages: nextMessages };
            }),
          };
        }),

      upsertSessionStep: (step, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => {
              const idx = sess.steps.findIndex((st) => st.id === step.id);
              const nextSteps =
                idx === -1
                  ? [...sess.steps, step]
                  : sess.steps.map((st, i) => (i === idx ? { ...st, ...step } : st));
              return { ...sess, steps: boundSteps(nextSteps) };
            }),
          };
        }),

      appendSessionThoughtChunk: (stepId, chunk, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              steps: sess.steps.map((st) =>
                st.id === stepId
                  ? {
                      ...st,
                      thoughtBuffer: (st.thoughtBuffer + chunk).slice(-MAX_THOUGHT_CHARS * 2),
                      durationMs: Date.now() - st.startedAt,
                    }
                  : st
              ),
            })),
          };
        }),

      upsertSessionWorker: (stepId, worker, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              steps: sess.steps.map((st) => {
                if (st.id !== stepId) return st;
                const idx = st.workers.findIndex((w) => w.id === worker.id);
                const workers =
                  idx === -1
                    ? [...st.workers, worker]
                    : st.workers.map((w, i) => (i === idx ? { ...w, ...worker } : w));
                return { ...st, workers, durationMs: Date.now() - st.startedAt };
              }),
            })),
          };
        }),

      updateSessionStepStatus: (stepId, status, durationMs, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              steps: sess.steps.map((st) =>
                st.id === stepId
                  ? { ...st, status, durationMs: durationMs ?? Date.now() - st.startedAt }
                  : st
              ),
            })),
          };
        }),

      enqueueSessionApproval: (approval, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => {
              const queue = [...(sess.pendingApprovals ?? []), approval];
              return {
                ...sess,
                pendingApprovals: queue,
                pendingApproval: queue[0] ?? null,
                agentState: 'APPROVAL_GATE',
              };
            }),
          };
        }),

      clearSessionApprovals: (sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          const existing = s.sessions.find((sess) => sess.id === targetId);
          if (
            !existing ||
            (existing.pendingApproval === null && existing.pendingApprovals.length === 0)
          ) {
            return s;
          }
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              pendingApproval: null,
              pendingApprovals: [],
            })),
          };
        }),

      resolveSessionApproval: (decision, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => {
              const queue = sess.pendingApprovals ?? [];
              const pending = queue[0] ?? sess.pendingApproval;
              const remaining = queue.slice(1);
              const logEntry: RunLogEntry = {
                id: makeId('log'),
                timestamp: formatTimestamp(),
                tag: 'GATE',
                message: pending
                  ? `${decision.toUpperCase()} · ${pending.id} (${pending.title})`
                  : `${decision.toUpperCase()} · permission gate cleared`,
              };
              const nextState: AgentState =
                remaining.length > 0
                  ? 'APPROVAL_GATE'
                  : decision === 'approved'
                    ? 'TOOL_ACTIVE'
                    : 'THINKING';
              return {
                ...sess,
                pendingApprovals: remaining,
                pendingApproval: remaining[0] ?? null,
                agentState: nextState,
                updatedAt: 'Just now',
                runLog: [...sess.runLog.slice(-(MAX_RUN_LOG - 1)), logEntry],
              };
            }),
          };
        }),

      forceResetSession: (sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              agentState: 'IDLE',
              pendingApproval: null,
              pendingApprovals: [],
              steps: sess.steps.map((st) => ({
                ...st,
                status: st.status === 'running' ? 'done' : st.status,
                durationMs:
                  st.status === 'running' ? Date.now() - st.startedAt : st.durationMs,
                workers: st.workers.map((w) =>
                  w.status === 'running'
                    ? {
                        ...w,
                        status: 'rejected' as StepStatus,
                        durationMs: Date.now() - w.startedAt,
                      }
                    : w
                ),
              })),
            })),
          };
        }),

      appendSessionRunLog: (tag, message, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              runLog: [
                ...sess.runLog.slice(-(MAX_RUN_LOG - 1)),
                {
                  id: makeId('log'),
                  timestamp: formatTimestamp(),
                  tag,
                  message,
                },
              ],
            })),
          };
        }),

      setSessionActiveDiff: (activeDiff, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              activeDiff,
            })),
          };
        }),

      addSessionTokens: (delta, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              contextWindow: sess.contextWindow ?? null,
      tokenUsage: {
                inputTokens: sess.tokenUsage.inputTokens + (delta.inputTokens ?? 0),
                outputTokens: sess.tokenUsage.outputTokens + (delta.outputTokens ?? 0),
                thinkingTokens:
                  sess.tokenUsage.thinkingTokens + (delta.thinkingTokens ?? 0),
                cachedTokens: sess.tokenUsage.cachedTokens + (delta.cachedTokens ?? 0),
                requests: sess.tokenUsage.requests + (delta.requests ?? 0),
                toolCalls: sess.tokenUsage.toolCalls + (delta.toolCalls ?? 0),
                activeTimeMs: sess.tokenUsage.activeTimeMs + (delta.activeTimeMs ?? 0),
              },
            })),
          };
        }),

      reconcileSessionTokens: (subtractEstimated, addAuthoritative, sessionId) =>
        set((s) => {
          const targetId = sessionId ?? s.activeSessionId;
          return {
            sessions: updateSessionById(s.sessions, targetId, (sess) => ({
              ...sess,
              contextWindow: sess.contextWindow ?? null,
      tokenUsage: {
                ...sess.tokenUsage,
                inputTokens: Math.max(
                  0,
                  sess.tokenUsage.inputTokens -
                    (subtractEstimated.inputTokens ?? 0) +
                    (addAuthoritative.inputTokens ?? 0)
                ),
                outputTokens: Math.max(
                  0,
                  sess.tokenUsage.outputTokens -
                    (subtractEstimated.outputTokens ?? 0) +
                    (addAuthoritative.outputTokens ?? 0)
                ),
                thinkingTokens: Math.max(
                  0,
                  sess.tokenUsage.thinkingTokens -
                    (subtractEstimated.thinkingTokens ?? 0) +
                    (addAuthoritative.thinkingTokens ?? 0)
                ),
                cachedTokens:
                  sess.tokenUsage.cachedTokens + (addAuthoritative.cachedTokens ?? 0),
              },
            })),
          };
        }),

      resetUsageStats: () =>
        set((s) => ({
          sessions: s.sessions.map((sess) => ({
            ...sess,
            tokenUsage: emptyUsage(),
          })),
        })),
    }),
    {
      name: 'agy-desktop-store-v1',
      version: 4,
      storage: createJSONStorage(() => debouncedStateStorage),
      migrate: (persistedState: unknown, version: number) => {
        const state = (persistedState ?? {}) as Partial<TelemetryState>;
        if (version < 2 && Array.isArray(state.mcpServers)) {
          const placeholderIds = new Set([
            'blender-mcp',
            'filesystem',
            'git',
            'browser-cdp',
            'vercel-deploy',
          ]);
          state.mcpServers = state.mcpServers
            .filter((srv) => srv.id !== 'browser-cdp')
            .map((srv) =>
              placeholderIds.has(srv.id) ? { ...srv, enabled: false } : srv
            );
        }
        if (version < 4 && Array.isArray(state.sessions)) {
          state.sessions = sanitizeRehydratedSessions(state.sessions);
        }
        return state;
      },
      partialize: (state) => ({
        sessions: state.sessions,
        activeSessionId: state.activeSessionId,
        userDisplayName: state.userDisplayName,
        defaultWorkspacePath: state.defaultWorkspacePath,
        recentPaths: state.recentPaths,
        approvalPolicy: state.approvalPolicy,
        ambientCoreEnabled: state.ambientCoreEnabled,
        extensions: state.extensions,
        mcpServers: state.mcpServers,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<TelemetryState>;
        const sanitizedSessions = persisted.sessions
          ? sanitizeRehydratedSessions(persisted.sessions)
          : currentState.sessions;
        const activeId =
          persisted.activeSessionId &&
          sanitizedSessions.some((s) => s.id === persisted.activeSessionId)
            ? persisted.activeSessionId
            : sanitizedSessions[0].id;
        return {
          ...currentState,
          ...persisted,
          sessions: sanitizedSessions,
          activeSessionId: activeId,
        };
      },
    }
  )
);

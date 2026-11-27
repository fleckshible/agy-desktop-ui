import { create } from 'zustand';

export type AgentState = 'IDLE' | 'THINKING' | 'TOOL_ACTIVE' | 'APPROVAL_GATE';
export type StepStatus = 'running' | 'done' | 'rejected';
export type NavTab = 'chat' | 'models' | 'plugins' | 'usage' | 'settings';
export type ThinkingLevel = 'low' | 'medium' | 'high';
export type ApprovalPolicy = 'always-ask' | 'auto-safe' | 'auto-all';
export type InspectorTab = 'changes' | 'tasks' | 'activity';
export type RunLogTag = 'THOUGHT' | 'TOOL' | 'DIFF' | 'GATE' | 'SYS';

export interface WorkerRow {
  id: string;
  label: string;
  tool: string;
  model: string;
  status: StepStatus;
  durationMs: number;
  startedAt: number;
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
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  requests: number;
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
  runLog: RunLogEntry[];
  tokenUsage: TokenUsage;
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

export const MODEL_CATALOG: ModelOption[] = [
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    shortName: 'Neon',
    badge: 'Thinking',
    description: 'Deep multi-step reasoning, code architecture, and shader synthesis.',
    contextWindow: '2M tokens',
    latency: 'Balanced',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    shortName: 'Hydrogen',
    badge: 'Fast',
    description: 'Ultra-low latency edits, rapid diffs, and instant workspace queries.',
    contextWindow: '1M tokens',
    latency: 'Instant',
  },
  {
    id: 'orchestrator-auto',
    name: 'Orchestrator',
    shortName: 'Orchestrator',
    badge: 'Auto',
    description: 'Routes planning & decomposition to a Planner and parallel edits to an Executor.',
    contextWindow: '2M tokens',
    latency: 'Adaptive',
  },
];

export const PLANNER_MODELS: RoutingModelOption[] = [
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', shortName: 'Neon', note: 'Deep reasoning & architecture' },
  { id: 'gemini-4-pro', name: 'Gemini 4 Pro', shortName: 'Pro', note: 'Max-context long-horizon plans' },
  { id: 'claude-sonnet', name: 'Claude Sonnet', shortName: 'Sonnet', note: 'Nuanced refactoring & review' },
];

export const EXECUTOR_MODELS: RoutingModelOption[] = [
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', shortName: 'Hydrogen', note: 'Ultra-fast diffs & worker swarms' },
  { id: 'gemini-4-flash', name: 'Gemini 4 Flash', shortName: 'Flash', note: 'High-throughput parallel execution' },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', shortName: 'Neon', note: 'High-precision code edits' },
];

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
    id: 'ext-blender-helpers',
    name: 'Blender Scene Helpers',
    description: 'Prompt macros and camera-rig templates for PBR MuJoCo & Blender workflows.',
    version: 'v0.9.5',
    enabled: false,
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
    enabled: true,
    toolsCount: 11,
    command: 'uvx blender-mcp',
  },
  {
    id: 'filesystem',
    name: 'filesystem',
    description: 'Scoped workspace read/write, atomic patching, and AST-aware file search.',
    enabled: true,
    toolsCount: 8,
    command: 'npx @modelcontextprotocol/server-filesystem',
  },
  {
    id: 'git',
    name: 'git',
    description: 'Branch inspection, hunk-level diff staging, blame lookup, and commit history.',
    enabled: true,
    toolsCount: 9,
    command: 'uvx mcp-server-git',
  },
  {
    id: 'browser-cdp',
    name: 'browser-cdp',
    description: 'Headless Chromium DevTools bridge for live DOM inspection and visual checks.',
    enabled: true,
    toolsCount: 6,
    command: 'npx @agy/mcp-browser-cdp',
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

let logSeq = 0;
let msgSeq = 0;
let sessionSeq = 3;

const INITIAL_SESSIONS: ChatSession[] = [
  {
    id: 'session-shader',
    title: 'Shader Refactor',
    updatedAt: 'Just now',
    workspacePath: DEFAULT_PATH,
    selectedModel: 'orchestrator-auto',
    plannerModel: 'gemini-4-neon',
    executorModel: 'gemini-4-hydrogen',
    thinkingLevel: 'high',
    swarmEnabled: true,
    agentState: 'IDLE',
    messages: [
      {
        id: `msg-${++msgSeq}`,
        role: 'assistant',
        timestamp: formatTimestamp(),
        content:
          'Ready in your workspace. **Orchestrator** is routing planning to **Gemini 4 Neon** and parallel edits to **Gemini 4 Hydrogen**.\n\n- Ask a question or paste a task below to start a run\n- Toggle **Demo Mode** off in Settings to connect live `agy acp` sessions\n\n```ts\n// Live ACP JSON-RPC 2.0 bridge\nconst bridge = "ws://127.0.0.1:4317";\n```',
      },
    ],
    steps: [],
    activeDiff: null,
    pendingApproval: null,
    runLog: [
      {
        id: `log-${++logSeq}`,
        timestamp: formatTimestamp(),
        tag: 'SYS',
        message: 'session initialized · Orchestrator (Neon -> Hydrogen)',
      },
    ],
    tokenUsage: {
      inputTokens: 48200,
      outputTokens: 14600,
      cachedTokens: 38400,
      requests: 12,
    },
  },
  {
    id: 'session-quota',
    title: 'Quota Audit',
    updatedAt: '2h ago',
    workspacePath: '/workspace/billing-service',
    selectedModel: 'gemini-4-hydrogen',
    plannerModel: 'gemini-4-neon',
    executorModel: 'gemini-4-hydrogen',
    thinkingLevel: 'low',
    swarmEnabled: false,
    agentState: 'IDLE',
    messages: [
      {
        id: `msg-${++msgSeq}`,
        role: 'user',
        timestamp: '14:12:04',
        content: 'Audit our prompt cache hit ratio and check if any workers are idling.',
      },
      {
        id: `msg-${++msgSeq}`,
        role: 'assistant',
        timestamp: '14:12:19',
        content:
          'Cache hit rate is holding steady at 82.1% across billing-service. All worker slots are healthy with zero stalled dispatches.',
      },
    ],
    steps: [],
    activeDiff: null,
    pendingApproval: null,
    runLog: [
      {
        id: `log-${++logSeq}`,
        timestamp: '14:12:04',
        tag: 'SYS',
        message: 'quota audit completed · 82.1% cache hit',
      },
    ],
    tokenUsage: {
      inputTokens: 31400,
      outputTokens: 8200,
      cachedTokens: 25800,
      requests: 9,
    },
  },
  {
    id: 'session-blender',
    title: 'Blender MCP Setup',
    updatedAt: 'Yesterday',
    workspacePath: '/workspace/blender-rig',
    selectedModel: 'gemini-4-neon',
    plannerModel: 'gemini-4-neon',
    executorModel: 'gemini-4-flash',
    thinkingLevel: 'medium',
    swarmEnabled: true,
    agentState: 'IDLE',
    messages: [
      {
        id: `msg-${++msgSeq}`,
        role: 'user',
        timestamp: '19:40:11',
        content: 'Verify blender-mcp connection and list available scene tools.',
      },
      {
        id: `msg-${++msgSeq}`,
        role: 'assistant',
        timestamp: '19:40:22',
        content:
          'Connected to blender-mcp (11 tools registered: get_scene_info, execute_blender_code, generate_3d, import_asset, and viewport look). Ready for scene scripting.',
      },
    ],
    steps: [],
    activeDiff: null,
    pendingApproval: null,
    runLog: [
      {
        id: `log-${++logSeq}`,
        timestamp: '19:40:22',
        tag: 'TOOL',
        message: 'blender-mcp handshake ok (11 tools)',
      },
    ],
    tokenUsage: {
      inputTokens: 62900,
      outputTokens: 19400,
      cachedTokens: 46100,
      requests: 15,
    },
  },
];

export interface TelemetryState {
  // Global UI & Navigation
  activeTab: NavTab;
  sidebarOpen: boolean;
  ambientCoreEnabled: boolean;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  demoEnabled: boolean;
  bridgeConnected: boolean;
  authRequired: boolean;
  agyInstalled: boolean | null;
  agyVersion: string | null;
  pulseNonce: number;

  // Global Defaults & Settings
  defaultWorkspacePath: string;
  recentPaths: string[];
  approvalPolicy: ApprovalPolicy;

  // Extensions & MCP Servers (separated)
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
  setDemoEnabled: (enabled: boolean) => void;
  toggleDemo: () => void;
  setBridgeConnected: (connected: boolean) => void;
  setAuthRequired: (required: boolean) => void;
  setAgyStatus: (installed: boolean, version?: string) => void;
  hydrateDefaultWorkspacePath: (path: string) => void;
  setDefaultWorkspacePath: (path: string) => void;
  setApprovalPolicy: (policy: ApprovalPolicy) => void;
  triggerPulse: () => void;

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

  // Per-Session Actions (optional sessionId defaults to activeSessionId)
  setSessionWorkspacePath: (path: string, sessionId?: string) => void;
  setSessionModel: (modelId: string, sessionId?: string) => void;
  setSessionPlannerModel: (modelId: string, sessionId?: string) => void;
  setSessionExecutorModel: (modelId: string, sessionId?: string) => void;
  setSessionThinkingLevel: (level: ThinkingLevel, sessionId?: string) => void;
  cycleSessionThinkingLevel: (sessionId?: string) => void;
  toggleSessionSwarm: (sessionId?: string) => void;
  setSessionAgentState: (state: AgentState, sessionId?: string) => void;
  appendSessionMessage: (role: 'user' | 'assistant', content: string, sessionId?: string) => void;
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
  setSessionPendingApproval: (approval: PendingApproval | null, sessionId?: string) => void;
  resolveSessionApproval: (decision: 'approved' | 'rejected', sessionId?: string) => void;
  appendSessionRunLog: (tag: RunLogTag, message: string, sessionId?: string) => void;
  setSessionActiveDiff: (diff: ActiveDiff | null, sessionId?: string) => void;
  addSessionTokens: (delta: Partial<TokenUsage>, sessionId?: string) => void;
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

export const useTelemetryStore = create<TelemetryState>((set) => ({
  activeTab: 'chat',
  sidebarOpen: true,
  ambientCoreEnabled: true,
  inspectorOpen: false,
  inspectorTab: 'changes',
  demoEnabled: true,
  bridgeConnected: false,
  authRequired: false,
  agyInstalled: null,
  agyVersion: null,
  pulseNonce: 0,

  defaultWorkspacePath: DEFAULT_PATH,
  recentPaths: [
    DEFAULT_PATH,
    '/workspace/billing-service',
    '/workspace/blender-rig',
  ],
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
  setDemoEnabled: (demoEnabled) => set({ demoEnabled }),
  toggleDemo: () => set((s) => ({ demoEnabled: !s.demoEnabled })),
  setBridgeConnected: (bridgeConnected) => set({ bridgeConnected }),
  setAuthRequired: (authRequired) => set({ authRequired }),
  setAgyStatus: (agyInstalled, version) =>
    set({ agyInstalled, agyVersion: version ?? null }),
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
  triggerPulse: () => set((s) => ({ pulseNonce: s.pulseNonce + 1 })),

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
        id: `ext-${Date.now()}`,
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
        id: `mcp-${Date.now()}`,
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
      const id = `session-${++sessionSeq}`;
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
        selectedModel: 'gemini-4-neon',
        plannerModel: 'gemini-4-neon',
        executorModel: 'gemini-4-hydrogen',
        thinkingLevel: 'medium',
        swarmEnabled: true,
        agentState: 'IDLE',
        messages: [
          {
            id: `msg-${++msgSeq}`,
            role: 'assistant',
            timestamp: formatTimestamp(),
            content: `Session ready in \`${folder}\`. What would you like to work on?`,
          },
        ],
        steps: [],
        activeDiff: null,
        pendingApproval: null,
        runLog: [
          {
            id: `log-${++logSeq}`,
            timestamp: formatTimestamp(),
            tag: 'SYS',
            message: `session created · workspace ${chosenPath}`,
          },
        ],
        tokenUsage: {
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          requests: 0,
        },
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

  deleteSession: (sessionId) =>
    set((s) => {
      if (s.sessions.length <= 1) return s;
      const remaining = s.sessions.filter((sess) => sess.id !== sessionId);
      const nextActive =
        s.activeSessionId === sessionId ? remaining[0].id : s.activeSessionId;
      return {
        sessions: remaining,
        activeSessionId: nextActive,
      };
    }),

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
              id: `log-${++logSeq}`,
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
              id: `log-${++logSeq}`,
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
        id: `msg-${++msgSeq}`,
        role,
        content,
        timestamp: formatTimestamp(),
      };
      return {
        sessions: updateSessionById(s.sessions, targetId, (sess) => {
          const shouldRename = role === 'user' && sess.title.startsWith('New Chat');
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
          const steps =
            idx === -1
              ? [...sess.steps, step]
              : sess.steps.map((st, i) => (i === idx ? { ...st, ...step } : st));
          return { ...sess, steps };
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
                  thoughtBuffer: st.thoughtBuffer + chunk,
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

  setSessionPendingApproval: (pendingApproval, sessionId) =>
    set((s) => {
      const targetId = sessionId ?? s.activeSessionId;
      return {
        sessions: updateSessionById(s.sessions, targetId, (sess) => ({
          ...sess,
          pendingApproval,
        })),
      };
    }),

  resolveSessionApproval: (decision, sessionId) =>
    set((s) => {
      const targetId = sessionId ?? s.activeSessionId;
      return {
        sessions: updateSessionById(s.sessions, targetId, (sess) => {
          const pending = sess.pendingApproval;
          const status: StepStatus = decision === 'approved' ? 'done' : 'rejected';
          const logEntry: RunLogEntry = {
            id: `log-${++logSeq}`,
            timestamp: formatTimestamp(),
            tag: 'GATE',
            message: pending
              ? `${decision.toUpperCase()} · ${pending.id} (${pending.title})`
              : `${decision.toUpperCase()} · permission gate cleared`,
          };
          const reply: FeedMessage = {
            id: `msg-${++msgSeq}`,
            role: 'assistant',
            timestamp: formatTimestamp(),
            content:
              decision === 'approved'
                ? `Applied patch${pending ? ` (${pending.title})` : ''}. Workspace changes verified cleanly.`
                : `Permission rejected${pending ? ` (${pending.title})` : ''}. Workspace left untouched.`,
          };
          return {
            ...sess,
            pendingApproval: null,
            agentState: 'IDLE',
            updatedAt: 'Just now',
            steps: sess.steps.map((st) =>
              st.status === 'running'
                ? { ...st, status, durationMs: Date.now() - st.startedAt }
                : st
            ),
            messages: [...sess.messages.slice(-49), reply],
            runLog: [...sess.runLog.slice(-(MAX_RUN_LOG - 1)), logEntry],
          };
        }),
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
              id: `log-${++logSeq}`,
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
          tokenUsage: {
            inputTokens: sess.tokenUsage.inputTokens + (delta.inputTokens ?? 0),
            outputTokens: sess.tokenUsage.outputTokens + (delta.outputTokens ?? 0),
            cachedTokens: sess.tokenUsage.cachedTokens + (delta.cachedTokens ?? 0),
            requests: sess.tokenUsage.requests + (delta.requests ?? 0),
          },
        })),
      };
    }),
}));

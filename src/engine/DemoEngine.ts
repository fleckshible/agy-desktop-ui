import { useEffect } from 'react';
import {
  EXECUTOR_MODELS,
  MODEL_CATALOG,
  getFolderBasename,
  useTelemetryStore,
  type ActiveDiff,
  type AgentState,
  type PendingApproval,
} from '../store/useTelemetryStore';

const THOUGHT_CHUNKS = [
  'Inspecting workspace dependency graph and staged modules... ',
  'Evaluating parallel tool dispatch strategy for minimal latency. ',
  'Cross-checking prompt cache hits and verifying diff boundaries. ',
  'Preparing atomic patch preview for operator approval.',
];

const DEMO_WORKERS = [
  { id: 'w1', label: 'w1 · ast_scan', tool: 'ripgrep_ast' },
  { id: 'w2', label: 'w2 · type_check', tool: 'ts_diagnostics' },
  { id: 'w3', label: 'w3 · diff_synth', tool: 'patch_planner' },
  { id: 'w4', label: 'w4 · lint_verify', tool: 'eslint_probe' },
];

const DEMO_DIFF: ActiveDiff = {
  filePath: 'src/components/InteractiveTileCanvas.tsx',
  additions: 4,
  deletions: 2,
  lines: [
    { lineNum: null, type: 'hunk', content: '@@ -228,6 +228,8 @@ const animate = () => {' },
    { lineNum: 228, type: 'context', content: '  const tileLerp = 1 - Math.exp(-dt * 9.0);' },
    { lineNum: 229, type: 'remove', content: '  const targetY = wave + hover * 0.45;' },
    { lineNum: 230, type: 'remove', content: '  tempRimColor.lerp(cursorViolet, hover);' },
    { lineNum: 229, type: 'add', content: '  const targetY = wave + hover * 0.68 + rippleLift;' },
    { lineNum: 230, type: 'add', content: '  tempRimColor.lerp(cursorViolet, Math.min(1, hover * 0.9));' },
    { lineNum: 231, type: 'add', content: '  tempRimColor.lerp(cursorCyan, Math.min(1, hover * 1.15) * 0.55);' },
    { lineNum: 232, type: 'add', content: '  pointerLight.position.set(smoothCursor.x, 2.6, smoothCursor.z);' },
    { lineNum: 233, type: 'context', content: '}' },
  ],
};

export const SAMPLE_APPROVAL: PendingApproval = {
  id: 'gate_03',
  title: 'APPLY PATCH · InteractiveTileCanvas.tsx',
  summary: 'Tune tile hover elevation, dual-tone violet/cyan rim glow, and ripple lift (+4 / -2 lines).',
  diffPreview:
    '- const targetY = wave + hover * 0.45;\n+ const targetY = wave + hover * 0.68 + rippleLift;\n+ tempRimColor.lerp(cursorCyan, Math.min(1, hover * 1.15) * 0.55);',
};

const PHASE_ORDER: AgentState[] = [
  'IDLE',
  'THINKING',
  'TOOL_ACTIVE',
  'APPROVAL_GATE',
];

const PHASE_DURATION_MS: Record<AgentState, number> = {
  IDLE: 3400,
  THINKING: 4800,
  TOOL_ACTIVE: 5400,
  APPROVAL_GATE: 5200,
};

function resolveWorkerModelName(sessionId: string): string {
  const sess = useTelemetryStore
    .getState()
    .sessions.find((s) => s.id === sessionId);
  if (!sess) return 'Gemini 4 Hydrogen';
  if (sess.selectedModel === 'orchestrator-auto') {
    const ex = EXECUTOR_MODELS.find((m) => m.id === sess.executorModel);
    return ex?.name ?? 'Gemini 4 Hydrogen';
  }
  const mod = MODEL_CATALOG.find((m) => m.id === sess.selectedModel);
  return mod?.name ?? 'Gemini 4 Neon';
}

class SessionRunner {
  private readonly sessionId: string;
  private phaseTimer: number | null = null;
  private tickTimer: number | null = null;
  private workerTimers: number[] = [];
  private running = false;
  private loopContinuously = true;
  private cycleCount = 0;
  private phaseIndex = 0;
  private thoughtIdx = 0;
  private activeStepId = 'step_01';

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  start(initialPhase: AgentState = 'IDLE', loopContinuously = true): void {
    this.stop();
    this.running = true;
    this.loopContinuously = loopContinuously;
    const idx = PHASE_ORDER.indexOf(initialPhase);
    this.phaseIndex = idx >= 0 ? idx : 0;

    this.startHeartbeat();
    this.enterPhase(PHASE_ORDER[this.phaseIndex]);
  }

  stop(): void {
    this.running = false;
    if (this.phaseTimer !== null) {
      window.clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    for (const id of this.workerTimers) {
      window.clearTimeout(id);
    }
    this.workerTimers = [];
  }

  private clearWorkerTimers(): void {
    for (const id of this.workerTimers) {
      window.clearTimeout(id);
    }
    this.workerTimers = [];
  }

  private sessionExists(): boolean {
    return useTelemetryStore
      .getState()
      .sessions.some((s) => s.id === this.sessionId);
  }

  private startHeartbeat(): void {
    this.tickTimer = window.setInterval(() => {
      if (!this.running || !this.sessionExists()) {
        this.stop();
        return;
      }
      const store = useTelemetryStore.getState();
      const sess = store.sessions.find((s) => s.id === this.sessionId);
      if (!sess) return;

      if (sess.agentState === 'THINKING' && this.thoughtIdx < THOUGHT_CHUNKS.length) {
        const chunk = THOUGHT_CHUNKS[this.thoughtIdx++];
        store.appendSessionThoughtChunk(this.activeStepId, chunk, this.sessionId);
        store.appendSessionRunLog('THOUGHT', chunk.trim(), this.sessionId);
        store.addSessionTokens(
          { inputTokens: 640, outputTokens: 210, cachedTokens: 510 },
          this.sessionId
        );
      }
    }, 850);
  }

  private enterPhase(phase: AgentState): void {
    if (!this.running || !this.sessionExists()) {
      this.stop();
      return;
    }
    this.clearWorkerTimers();
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === this.sessionId);
    if (!sess) return;

    store.setSessionAgentState(phase, this.sessionId);

    if (phase === 'IDLE') {
      this.cycleCount += 1;
      store.setSessionPendingApproval(null, this.sessionId);
      store.appendSessionRunLog(
        'SYS',
        `cycle #${String(this.cycleCount).padStart(2, '0')} · core nominal (IDLE)`,
        this.sessionId
      );
    } else if (phase === 'THINKING') {
      this.thoughtIdx = 0;
      const stepNum = String(sess.steps.length + 1).padStart(2, '0');
      this.activeStepId = `step_${stepNum}`;
      store.upsertSessionStep(
        {
          id: this.activeStepId,
          code: `step_${stepNum}`,
          title: `thinking · ${sess.thinkingLevel}`,
          status: 'running',
          thoughtBuffer: '',
          workers: [],
          startedAt: Date.now(),
          durationMs: 0,
        },
        this.sessionId
      );
      store.addSessionTokens({ requests: 1, inputTokens: 1800, cachedTokens: 1420 }, this.sessionId);
      store.appendSessionRunLog(
        'THOUGHT',
        `entered ${this.activeStepId} (${sess.thinkingLevel} effort) in ${getFolderBasename(sess.workspacePath)}`,
        this.sessionId
      );
    } else if (phase === 'TOOL_ACTIVE') {
      store.updateSessionStepStatus(this.activeStepId, 'done', undefined, this.sessionId);
      const stepNum = String(sess.steps.length + 1).padStart(2, '0');
      this.activeStepId = `step_${stepNum}`;
      const workerModel = resolveWorkerModelName(this.sessionId);
      const workerBatch = sess.swarmEnabled ? DEMO_WORKERS : DEMO_WORKERS.slice(0, 2);

      store.upsertSessionStep(
        {
          id: this.activeStepId,
          code: `step_${stepNum}`,
          title: 'orchestrator · tool_dispatch',
          status: 'running',
          thoughtBuffer: `Dispatching ${workerBatch.length} worker${workerBatch.length > 1 ? 's' : ''} via ${workerModel}.`,
          workers: [],
          startedAt: Date.now(),
          durationMs: 0,
        },
        this.sessionId
      );

      if (store.activeSessionId === this.sessionId) {
        store.triggerPulse();
      }
      store.appendSessionRunLog(
        'TOOL',
        `spawning ${workerBatch.length} workers (${workerModel})`,
        this.sessionId
      );

      workerBatch.forEach((w, idx) => {
        const spawnDelay = idx * 420;
        const doneDelay = spawnDelay + 1350 + idx * 500;

        const t1 = window.setTimeout(() => {
          if (!this.running || !this.sessionExists()) return;
          const s = useTelemetryStore.getState();
          s.upsertSessionWorker(
            this.activeStepId,
            {
              id: w.id,
              label: w.label,
              tool: w.tool,
              model: workerModel,
              status: 'running',
              durationMs: 0,
              startedAt: Date.now(),
            },
            this.sessionId
          );
          if (s.activeSessionId === this.sessionId) {
            s.triggerPulse();
          }
          s.appendSessionRunLog('TOOL', `dispatch ${w.label} -> ${w.tool}`, this.sessionId);
        }, spawnDelay);

        const t2 = window.setTimeout(() => {
          if (!this.running || !this.sessionExists()) return;
          const s = useTelemetryStore.getState();
          const elapsed = 780 + idx * 210;
          s.upsertSessionWorker(
            this.activeStepId,
            {
              id: w.id,
              label: w.label,
              tool: w.tool,
              model: workerModel,
              status: 'done',
              durationMs: elapsed,
              startedAt: Date.now() - elapsed,
            },
            this.sessionId
          );
          s.addSessionTokens(
            { inputTokens: 920, outputTokens: 380, cachedTokens: 710 },
            this.sessionId
          );
          s.appendSessionRunLog('TOOL', `completed ${w.label} (${elapsed}ms)`, this.sessionId);

          if (idx === workerBatch.length - 1) {
            s.setSessionActiveDiff(DEMO_DIFF, this.sessionId);
            s.appendSessionRunLog(
              'DIFF',
              `staged ${DEMO_DIFF.filePath} (+${DEMO_DIFF.additions} -${DEMO_DIFF.deletions})`,
              this.sessionId
            );
          }
        }, doneDelay);

        this.workerTimers.push(t1, t2);
      });
    } else if (phase === 'APPROVAL_GATE') {
      store.updateSessionStepStatus(this.activeStepId, 'done', undefined, this.sessionId);
      const stepNum = String(sess.steps.length + 1).padStart(2, '0');
      this.activeStepId = `step_${stepNum}`;

      store.upsertSessionStep(
        {
          id: this.activeStepId,
          code: `step_${stepNum}`,
          title: 'approval_gate · request_permission',
          status: 'running',
          thoughtBuffer: 'Awaiting operator authorization before writing patch.',
          workers: [],
          startedAt: Date.now(),
          durationMs: 0,
        },
        this.sessionId
      );

      store.setSessionPendingApproval(
        {
          ...SAMPLE_APPROVAL,
          id: `gate_${stepNum}`,
        },
        this.sessionId
      );
      store.setSessionActiveDiff(DEMO_DIFF, this.sessionId);
      store.appendSessionRunLog('GATE', `request_permission · ${SAMPLE_APPROVAL.title}`, this.sessionId);
    }

    this.phaseTimer = window.setTimeout(() => {
      if (!this.running || !this.sessionExists()) return;
      const latest = useTelemetryStore
        .getState()
        .sessions.find((s) => s.id === this.sessionId);

      if (phase === 'APPROVAL_GATE' && latest?.pendingApproval) {
        useTelemetryStore.getState().resolveSessionApproval('approved', this.sessionId);
      }

      if (!this.loopContinuously && phase === 'APPROVAL_GATE') {
        this.stop();
        return;
      }

      this.phaseIndex = (this.phaseIndex + 1) % PHASE_ORDER.length;
      this.enterPhase(PHASE_ORDER[this.phaseIndex]);
    }, PHASE_DURATION_MS[phase]);
  }
}

class MultiSessionDemoManager {
  private runners = new Map<string, SessionRunner>();

  startSession(sessionId: string, startPhase: AgentState = 'IDLE', loop = true): void {
    let runner = this.runners.get(sessionId);
    if (!runner) {
      runner = new SessionRunner(sessionId);
      this.runners.set(sessionId, runner);
    }
    runner.start(startPhase, loop);
  }

  stopSession(sessionId: string): void {
    const runner = this.runners.get(sessionId);
    if (runner) {
      runner.stop();
      this.runners.delete(sessionId);
    }
  }

  stopAll(): void {
    for (const runner of this.runners.values()) {
      runner.stop();
    }
    this.runners.clear();
  }
}

const demoManager = new MultiSessionDemoManager();

export function useDemoEngine(): void {
  const demoEnabled = useTelemetryStore((s) => s.demoEnabled);

  useEffect(() => {
    if (demoEnabled) {
      const activeId = useTelemetryStore.getState().activeSessionId;
      demoManager.startSession(activeId, 'IDLE', true);
    } else {
      demoManager.stopAll();
    }
    return () => {
      demoManager.stopAll();
    };
  }, [demoEnabled]);
}

export function applyManualStateOverride(nextState: AgentState, sessionId?: string): void {
  const store = useTelemetryStore.getState();
  const targetId = sessionId ?? store.activeSessionId;

  demoManager.stopSession(targetId);
  store.setSessionAgentState(nextState, targetId);
  store.appendSessionRunLog('SYS', `manual override -> ${nextState}`, targetId);

  const sess = store.sessions.find((s) => s.id === targetId);
  if (nextState === 'APPROVAL_GATE' && !sess?.pendingApproval) {
    store.setSessionPendingApproval(SAMPLE_APPROVAL, targetId);
    store.setSessionActiveDiff(DEMO_DIFF, targetId);
  } else if (nextState !== 'APPROVAL_GATE' && sess?.pendingApproval) {
    store.setSessionPendingApproval(null, targetId);
  }

  if (nextState === 'TOOL_ACTIVE') {
    store.triggerPulse();
    if (!sess?.activeDiff) {
      store.setSessionActiveDiff(DEMO_DIFF, targetId);
    }
  }
}

export function triggerUserPromptRun(prompt: string, sessionId?: string): void {
  const trimmed = prompt.trim();
  if (!trimmed) return;
  const store = useTelemetryStore.getState();
  const targetId = sessionId ?? store.activeSessionId;

  store.appendSessionMessage('user', trimmed, targetId);
  store.appendSessionRunLog('SYS', `> ${trimmed}`, targetId);
  store.triggerPulse();

  // Run this session concurrently even if the user switches to another chat!
  demoManager.startSession(targetId, 'THINKING', store.demoEnabled);
}

export function stopDemoSession(sessionId: string): void {
  demoManager.stopSession(sessionId);
}

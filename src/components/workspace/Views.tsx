import { useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  Box,
  Check,
  Cpu,
  Database,
  FolderOpen,
  Gauge,
  Plus,
  Puzzle,
  Server,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  EXECUTOR_MODELS,
  MODEL_CATALOG,
  PLANNER_MODELS,
  getActiveSession,
  getFolderBasename,
  useTelemetryStore,
  type AgentState,
  type ApprovalPolicy,
  type ThinkingLevel,
} from '../../store/useTelemetryStore';
import { applyManualStateOverride } from '../../engine/DemoEngine';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

/* ============================================================================
 * 1. Models View
 * ============================================================================ */

export function ModelsView() {
  const activeSession = useTelemetryStore(getActiveSession);
  const setSessionModel = useTelemetryStore((s) => s.setSessionModel);
  const setSessionPlannerModel = useTelemetryStore((s) => s.setSessionPlannerModel);
  const setSessionExecutorModel = useTelemetryStore((s) => s.setSessionExecutorModel);
  const setSessionThinkingLevel = useTelemetryStore((s) => s.setSessionThinkingLevel);
  const toggleSessionSwarm = useTelemetryStore((s) => s.toggleSessionSwarm);

  const isOrchestrator = activeSession.selectedModel === 'orchestrator-auto';

  const levels: Array<{ id: ThinkingLevel; label: string }> = [
    { id: 'low', label: 'Low' },
    { id: 'medium', label: 'Medium' },
    { id: 'high', label: 'High' },
  ];

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header">
          <h1 className="gm-page__title">Models</h1>
          <p className="gm-page__subtitle">
            Configured for <span className="gm-inline-strong">{activeSession.title}</span>{' '}
            ({getFolderBasename(activeSession.workspacePath)})
          </p>
        </div>

        <div className="gm-card-grid">
          {MODEL_CATALOG.map((model) => {
            const active = model.id === activeSession.selectedModel;
            return (
              <button
                key={model.id}
                type="button"
                className={`gm-select-card ${active ? 'gm-select-card--active' : ''}`}
                onClick={() => setSessionModel(model.id)}
              >
                <div className="gm-select-card__top">
                  <Cpu size={18} strokeWidth={1.75} className="gm-mono-icon" />
                  <span className="gm-select-card__badge">{model.badge}</span>
                  {active && (
                    <Check size={16} strokeWidth={1.75} className="gm-select-card__check" />
                  )}
                </div>
                <div className="gm-select-card__name">{model.name}</div>
                <p className="gm-select-card__desc">{model.description}</p>
                <div className="gm-select-card__meta font-mono">
                  <span>{model.contextWindow}</span>
                  <span>·</span>
                  <span>{model.latency}</span>
                </div>
              </button>
            );
          })}
        </div>

        {isOrchestrator && (
          <div className="gm-settings-card">
            <div className="gm-routing-card__head">
              <div>
                <div className="gm-settings-row__title">Orchestrator Routing</div>
                <div className="gm-settings-row__desc">
                  Pair a Planner model for architecture with an Executor model for fast edits.
                </div>
              </div>
              <span className="gm-routing-pill font-mono">
                {PLANNER_MODELS.find((m) => m.id === activeSession.plannerModel)?.shortName ?? 'Neon'}
                <ArrowRight size={12} strokeWidth={1.75} />
                {EXECUTOR_MODELS.find((m) => m.id === activeSession.executorModel)?.shortName ?? 'Hydrogen'}
              </span>
            </div>

            <div className="gm-routing-grid">
              <div className="gm-routing-col">
                <div className="gm-routing-col__label">Planner Model</div>
                <div className="gm-routing-col__sub">
                  Architecture, reasoning &amp; task decomposition
                </div>
                <div className="gm-routing-options">
                  {PLANNER_MODELS.map((m) => {
                    const selected = activeSession.plannerModel === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className={`gm-routing-opt ${
                          selected ? 'gm-routing-opt--active' : ''
                        }`}
                        onClick={() => setSessionPlannerModel(m.id)}
                      >
                        <div className="gm-routing-opt__top">
                          <span>{m.name}</span>
                          {selected && <Check size={14} strokeWidth={1.75} />}
                        </div>
                        <span className="gm-routing-opt__note">{m.note}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="gm-routing-col">
                <div className="gm-routing-col__label">Executor Model</div>
                <div className="gm-routing-col__sub">
                  Fast edits, diffs &amp; parallel worker tasks
                </div>
                <div className="gm-routing-options">
                  {EXECUTOR_MODELS.map((m) => {
                    const selected = activeSession.executorModel === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className={`gm-routing-opt ${
                          selected ? 'gm-routing-opt--active' : ''
                        }`}
                        onClick={() => setSessionExecutorModel(m.id)}
                      >
                        <div className="gm-routing-opt__top">
                          <span>{m.name}</span>
                          {selected && <Check size={14} strokeWidth={1.75} />}
                        </div>
                        <span className="gm-routing-opt__note">{m.note}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="gm-settings-card">
          <div className="gm-settings-row">
            <div>
              <div className="gm-settings-row__title">Thinking Budget</div>
              <div className="gm-settings-row__desc">
                Controls depth of internal planning before emitting edits or tool calls.
              </div>
            </div>
            <div className="gm-segmented">
              {levels.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  className={`gm-segmented__btn ${
                    activeSession.thinkingLevel === lvl.id
                      ? 'gm-segmented__btn--active'
                      : ''
                  }`}
                  onClick={() => setSessionThinkingLevel(lvl.id)}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="gm-settings-divider" />

          <div className="gm-settings-row">
            <div>
              <div className="gm-settings-row__title">Swarm Worker Mode</div>
              <div className="gm-settings-row__desc">
                Spawn parallel sub-agents for multi-file analysis and diff synthesis.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={activeSession.swarmEnabled}
              className={`gm-switch ${activeSession.swarmEnabled ? 'gm-switch--on' : ''}`}
              onClick={() => toggleSessionSwarm()}
            >
              <span className="gm-switch__thumb" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
 * 2. Separated Plugins & MCP View
 * ============================================================================ */

export function PluginsView() {
  const extensions = useTelemetryStore((s) => s.extensions);
  const toggleExtension = useTelemetryStore((s) => s.toggleExtension);
  const addExtension = useTelemetryStore((s) => s.addExtension);
  const mcpServers = useTelemetryStore((s) => s.mcpServers);
  const toggleMcpServer = useTelemetryStore((s) => s.toggleMcpServer);
  const addMcpServer = useTelemetryStore((s) => s.addMcpServer);

  const [subTab, setSubTab] = useState<'plugins' | 'mcp'>('plugins');
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [extra, setExtra] = useState('');

  const handleTabSwitch = (next: 'plugins' | 'mcp') => {
    setSubTab(next);
    setShowAddForm(false);
    setName('');
    setDesc('');
    setExtra('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (subTab === 'plugins') {
      addExtension({ name, description: desc, version: extra || 'v1.0.0' });
    } else {
      addMcpServer({ name, description: desc, command: extra });
    }
    setName('');
    setDesc('');
    setExtra('');
    setShowAddForm(false);
  };

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header gm-page__header--row">
          <div>
            <h1 className="gm-page__title">Plugins &amp; MCP</h1>
            <p className="gm-page__subtitle">
              Manage workspace plugins separately from external MCP servers.
            </p>
          </div>
          <button
            type="button"
            className="gm-neutral-btn"
            onClick={() => setShowAddForm((v) => !v)}
          >
            <Plus size={15} strokeWidth={1.75} />
            <span>{subTab === 'plugins' ? 'Install Plugin' : 'Add MCP Server'}</span>
          </button>
        </div>

        <div className="gm-subtabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'plugins'}
            className={`gm-subtab ${subTab === 'plugins' ? 'gm-subtab--active' : ''}`}
            onClick={() => handleTabSwitch('plugins')}
          >
            <Puzzle size={16} strokeWidth={1.75} />
            <span>Plugins</span>
            <span className="gm-subtab__count font-mono">{extensions.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'mcp'}
            className={`gm-subtab ${subTab === 'mcp' ? 'gm-subtab--active' : ''}`}
            onClick={() => handleTabSwitch('mcp')}
          >
            <Server size={16} strokeWidth={1.75} />
            <span>MCP Servers</span>
            <span className="gm-subtab__count font-mono">{mcpServers.length}</span>
          </button>
        </div>

        {showAddForm && (
          <form className="gm-add-mcp-form" onSubmit={handleSubmit}>
            <div className="gm-add-mcp-form__grid">
              <input
                type="text"
                className="gm-input"
                placeholder={
                  subTab === 'plugins'
                    ? 'Plugin name (e.g. Test Coverage Guard)'
                    : 'Server name (e.g. postgres-mcp)'
                }
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <input
                type="text"
                className="gm-input font-mono"
                placeholder={
                  subTab === 'plugins'
                    ? 'Version (e.g. v1.0.0)'
                    : 'Command (e.g. npx @mcp/postgres)'
                }
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
              />
            </div>
            <input
              type="text"
              className="gm-input"
              placeholder="Short description"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
            <div className="gm-add-mcp-form__actions">
              <button
                type="button"
                className="gm-ghost-btn"
                onClick={() => setShowAddForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="gm-neutral-btn">
                {subTab === 'plugins' ? 'Install' : 'Register'}
              </button>
            </div>
          </form>
        )}

        {subTab === 'plugins' ? (
          <div className="gm-plugin-list">
            {extensions.map((ext) => (
              <div key={ext.id} className="gm-plugin-card">
                <div className="gm-plugin-card__left">
                  <Puzzle size={18} strokeWidth={1.75} className="gm-mono-icon gm-plugin-icon" />
                  <div className="gm-plugin-card__info">
                    <div className="gm-plugin-card__title-row">
                      <span className="gm-plugin-card__name">{ext.name}</span>
                      <span className="gm-plugin-card__tools font-mono">{ext.version}</span>
                    </div>
                    <p className="gm-plugin-card__desc">{ext.description}</p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={ext.enabled}
                  aria-label={`Toggle ${ext.name}`}
                  className={`gm-switch ${ext.enabled ? 'gm-switch--on' : ''}`}
                  onClick={() => toggleExtension(ext.id)}
                >
                  <span className="gm-switch__thumb" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="gm-plugin-list">
            {mcpServers.map((srv) => (
              <div key={srv.id} className="gm-plugin-card">
                <div className="gm-plugin-card__left">
                  <Server size={18} strokeWidth={1.75} className="gm-mono-icon gm-plugin-icon" />
                  <div className="gm-plugin-card__info">
                    <div className="gm-plugin-card__title-row">
                      <span className="gm-plugin-card__name font-mono">{srv.name}</span>
                      <span className="gm-plugin-card__tools font-mono">
                        {srv.toolsCount} tools
                      </span>
                    </div>
                    <p className="gm-plugin-card__desc">{srv.description}</p>
                    <code className="gm-plugin-card__cmd">{srv.command}</code>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={srv.enabled}
                  aria-label={`Toggle ${srv.name}`}
                  className={`gm-switch ${srv.enabled ? 'gm-switch--on' : ''}`}
                  onClick={() => toggleMcpServer(srv.id)}
                >
                  <span className="gm-switch__thumb" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ============================================================================
 * 3. Usage View
 * ============================================================================ */

export function UsageView() {
  const sessions = useTelemetryStore((s) => s.sessions);
  const selectSession = useTelemetryStore((s) => s.selectSession);

  const totals = sessions.reduce(
    (acc, sess) => {
      acc.input += sess.tokenUsage.inputTokens;
      acc.output += sess.tokenUsage.outputTokens;
      acc.cached += sess.tokenUsage.cachedTokens;
      acc.requests += sess.tokenUsage.requests;
      if (sess.agentState !== 'IDLE') acc.activeCount += 1;
      return acc;
    },
    { input: 0, output: 0, cached: 0, requests: 0, activeCount: 0 }
  );

  const totalTokens = totals.input + totals.output;
  const weeklyBudget = 1_000_000;
  const weeklyUsed = totalTokens + 215_000;
  const quotaRemainPct = Math.max(
    4,
    Math.min(100, Math.round(((weeklyBudget - weeklyUsed) / weeklyBudget) * 100))
  );
  const cacheRate =
    totals.input > 0 ? Math.round((totals.cached / totals.input) * 100) : 0;

  const modelShare = MODEL_CATALOG.map((model) => {
    const matching = sessions.filter((s) => s.selectedModel === model.id);
    const tokens = matching.reduce(
      (acc, s) => acc + s.tokenUsage.inputTokens + s.tokenUsage.outputTokens,
      0
    );
    const reqs = matching.reduce((acc, s) => acc + s.tokenUsage.requests, 0);
    return {
      ...model,
      tokens,
      reqs,
      pct: totalTokens > 0 ? Math.round((tokens / totalTokens) * 100) : 0,
    };
  });

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header">
          <h1 className="gm-page__title">Usage</h1>
          <p className="gm-page__subtitle">
            Token throughput, cache efficiency, and per-chat session breakdown.
          </p>
        </div>

        <div className="gm-usage-grid">
          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Total Tokens</span>
              <Zap size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">{formatTokens(totalTokens)}</div>
            <div className="gm-stat-card__sub font-mono">
              Weekly: {formatTokens(weeklyUsed)}
            </div>
          </div>

          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Quota Remaining</span>
              <Gauge size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">{quotaRemainPct}%</div>
            <div className="gm-quota-bar">
              <div
                className="gm-quota-bar__fill"
                style={{ width: `${quotaRemainPct}%` }}
              />
            </div>
            <div className="gm-stat-card__sub">Resets in 4d 11h</div>
          </div>

          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Cache Hit Rate</span>
              <Database size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">{cacheRate}%</div>
            <div className="gm-stat-card__sub font-mono">
              {formatTokens(totals.cached)} cached
            </div>
          </div>

          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Concurrent Runs</span>
              <Activity size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">
              {totals.activeCount} / {sessions.length}
            </div>
            <div className="gm-stat-card__sub">{totals.requests} requests</div>
          </div>
        </div>

        <div className="gm-settings-card">
          <div className="gm-settings-row__title">Model Breakdown</div>
          <div className="gm-breakdown-list">
            {modelShare.map((item) => (
              <div key={item.id} className="gm-breakdown-row">
                <div className="gm-breakdown-row__head">
                  <span className="gm-breakdown-row__name">{item.name}</span>
                  <span className="gm-breakdown-row__meta font-mono">
                    {formatTokens(item.tokens)} · {item.reqs} reqs ({item.pct}%)
                  </span>
                </div>
                <div className="gm-breakdown-track">
                  <div
                    className="gm-breakdown-fill"
                    style={{ width: `${Math.max(4, item.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="gm-settings-card gm-table-card">
          <div className="gm-table-card__head">
            <div className="gm-settings-row__title">Per-Chat Usage</div>
            <span className="gm-settings-row__desc">Click a row to switch chats</span>
          </div>

          <div className="gm-table-wrap">
            <table className="gm-usage-table">
              <thead>
                <tr>
                  <th>Chat</th>
                  <th>Folder</th>
                  <th>Model</th>
                  <th>Effort</th>
                  <th>Tokens</th>
                  <th>Cache</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((sess) => {
                  const mod = MODEL_CATALOG.find((m) => m.id === sess.selectedModel);
                  const sessTotal =
                    sess.tokenUsage.inputTokens + sess.tokenUsage.outputTokens;
                  const sessCache =
                    sess.tokenUsage.inputTokens > 0
                      ? Math.round(
                          (sess.tokenUsage.cachedTokens / sess.tokenUsage.inputTokens) * 100
                        )
                      : 0;
                  return (
                    <tr
                      key={sess.id}
                      className="gm-usage-table__row"
                      onClick={() => selectSession(sess.id)}
                    >
                      <td className="gm-usage-table__title">
                        {sess.agentState !== 'IDLE' && (
                          <span
                            className={`gm-quiet-dot gm-quiet-dot--${sess.agentState}`}
                          />
                        )}
                        <span>{sess.title}</span>
                      </td>
                      <td className="font-mono gm-td-muted">
                        {getFolderBasename(sess.workspacePath)}
                      </td>
                      <td>{mod?.shortName ?? sess.selectedModel}</td>
                      <td className="gm-td-cap">{sess.thinkingLevel}</td>
                      <td className="font-mono">{formatTokens(sessTotal)}</td>
                      <td className="font-mono">{sessCache}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================================
 * 4. Settings View (with quiet Live / Demo ACP status indicator)
 * ============================================================================ */

export function SettingsView() {
  const activeSession = useTelemetryStore(getActiveSession);
  const defaultWorkspacePath = useTelemetryStore((s) => s.defaultWorkspacePath);
  const setDefaultWorkspacePath = useTelemetryStore((s) => s.setDefaultWorkspacePath);
  const approvalPolicy = useTelemetryStore((s) => s.approvalPolicy);
  const setApprovalPolicy = useTelemetryStore((s) => s.setApprovalPolicy);
  const ambientCoreEnabled = useTelemetryStore((s) => s.ambientCoreEnabled);
  const toggleAmbientCore = useTelemetryStore((s) => s.toggleAmbientCore);
  const demoEnabled = useTelemetryStore((s) => s.demoEnabled);
  const toggleDemo = useTelemetryStore((s) => s.toggleDemo);
  const bridgeConnected = useTelemetryStore((s) => s.bridgeConnected);

  const policies: Array<{ id: ApprovalPolicy; label: string }> = [
    { id: 'always-ask', label: 'Always Ask' },
    { id: 'auto-safe', label: 'Auto-Safe' },
    { id: 'auto-all', label: 'Auto-All' },
  ];

  const states: Array<{ id: AgentState; label: string }> = [
    { id: 'IDLE', label: 'IDLE' },
    { id: 'THINKING', label: 'THINKING' },
    { id: 'TOOL_ACTIVE', label: 'TOOL' },
    { id: 'APPROVAL_GATE', label: 'GATE' },
  ];

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header gm-page__header--row">
          <div>
            <h1 className="gm-page__title">Settings</h1>
            <p className="gm-page__subtitle">
              Workspace defaults, approval policy, ambient 3D backdrop, and ACP runtime mode.
            </p>
          </div>
          <span className="gm-mode-indicator font-mono">
            <span
              className={`gm-mode-indicator__dot ${
                !demoEnabled && bridgeConnected
                  ? 'gm-mode-indicator__dot--live'
                  : ''
              }`}
            />
            {demoEnabled
              ? 'Demo'
              : bridgeConnected
                ? 'Live · ACP'
                : 'Live · Offline'}
          </span>
        </div>

        <div className="gm-settings-card">
          <div className="gm-settings-row gm-settings-row--stack">
            <div className="gm-settings-row__label-icon">
              <FolderOpen size={16} strokeWidth={1.75} className="gm-mono-icon" />
              <span className="gm-settings-row__title">
                Default Workspace Path (for new chats)
              </span>
            </div>
            <div className="gm-input-with-browse">
              <input
                type="text"
                className="gm-input font-mono"
                value={defaultWorkspacePath}
                onChange={(e) => setDefaultWorkspacePath(e.target.value)}
              />
              {window.electronAPI && (
                <button
                  type="button"
                  className="gm-neutral-btn gm-browse-btn"
                  onClick={async () => {
                    const picked = await window.electronAPI?.pickFolder(defaultWorkspacePath);
                    if (picked) setDefaultWorkspacePath(picked);
                  }}
                  title="Browse for default workspace folder"
                >
                  <FolderOpen size={15} strokeWidth={1.75} />
                  <span>Browse</span>
                </button>
              )}
            </div>
          </div>

          <div className="gm-settings-divider" />

          <div className="gm-settings-row">
            <div>
              <div className="gm-settings-row__label-icon">
                <ShieldCheck size={16} strokeWidth={1.75} className="gm-mono-icon" />
                <span className="gm-settings-row__title">Approval Policy</span>
              </div>
              <div className="gm-settings-row__desc">
                Require explicit confirmation before applying file patches or shell commands.
              </div>
            </div>
            <div className="gm-segmented">
              {policies.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`gm-segmented__btn ${
                    approvalPolicy === p.id ? 'gm-segmented__btn--active' : ''
                  }`}
                  onClick={() => setApprovalPolicy(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="gm-settings-divider" />

          <div className="gm-settings-row">
            <div>
              <div className="gm-settings-row__label-icon">
                <Box size={16} strokeWidth={1.75} className="gm-mono-icon" />
                <span className="gm-settings-row__title">Ambient 3D Background</span>
              </div>
              <div className="gm-settings-row__desc">
                Render the minimalist monochrome WebGL scene behind the workspace.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={ambientCoreEnabled}
              className={`gm-switch ${ambientCoreEnabled ? 'gm-switch--on' : ''}`}
              onClick={toggleAmbientCore}
            >
              <span className="gm-switch__thumb" />
            </button>
          </div>

          <div className="gm-settings-divider" />

          <div className="gm-settings-row">
            <div>
              <div className="gm-settings-row__title">Demo Mode</div>
              <div className="gm-settings-row__desc">
                {window.electronAPI ? (
                  <>
                    Turn off to connect directly to local <code>agy acp</code> via the built-in desktop bridge.
                  </>
                ) : (
                  <>
                    Turn off to connect directly to local <code>agy acp</code> via{' '}
                    <code>ws://127.0.0.1:4317</code> (<code>npm run dev:live</code>).
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={demoEnabled}
              className={`gm-switch ${demoEnabled ? 'gm-switch--on' : ''}`}
              onClick={toggleDemo}
            >
              <span className="gm-switch__thumb" />
            </button>
          </div>

          <div className="gm-settings-divider" />

          <div className="gm-settings-row">
            <div>
              <div className="gm-settings-row__title">Manual State Override</div>
              <div className="gm-settings-row__desc">
                Test agent state transitions on <span className="gm-inline-strong">{activeSession.title}</span>.
              </div>
            </div>
            <div className="gm-segmented">
              {states.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`gm-segmented__btn ${
                    activeSession.agentState === st.id
                      ? 'gm-segmented__btn--active'
                      : ''
                  }`}
                  onClick={() => applyManualStateOverride(st.id)}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

import { useState, type FormEvent } from 'react';
import {
  Activity,
  Box,
  Check,
  Clock,
  Copy,
  Cpu,
  FolderOpen,
  Info,
  Plus,
  Puzzle,
  RotateCcw,
  Server,
  ShieldCheck,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  formatModelIdFallback,
  getActiveSession,
  getFolderBasename,
  useTelemetryStore,
  type ApprovalPolicy,
  type LiveModelEntry,
} from '../../store/useTelemetryStore';
import { liveAcpClient } from '../../engine/LiveAcpClient';

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatDuration(ms: number): string {
  if (ms <= 0) return '0s';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

/* ============================================================================
 * 1. Models View
 * ============================================================================ */

export function ModelsView() {
  const activeSession = useTelemetryStore(getActiveSession);
  const liveModels = useTelemetryStore((s) => s.liveModels);
  const modelConfigId = useTelemetryStore((s) => s.modelConfigId);
  const effortConfigId = useTelemetryStore((s) => s.effortConfigId);
  const acpConfigLoaded = useTelemetryStore((s) => s.acpConfigLoaded);
  const bridgeConnected = useTelemetryStore((s) => s.bridgeConnected);
  const setSessionModel = useTelemetryStore((s) => s.setSessionModel);
  const setSessionThinkingLevel = useTelemetryStore((s) => s.setSessionThinkingLevel);

  const activeModelObj =
    liveModels.find((m) => m.id === activeSession.selectedModel) ?? liveModels[0];
  const supportedEfforts = activeModelObj?.effortOptions ?? [];

  const handleSelectModel = (model: LiveModelEntry) => {
    setSessionModel(model.id, activeSession.id);
    if (modelConfigId) {
      liveAcpClient.setConfigOption(activeSession.id, modelConfigId, model.id);
    } else {
      const matchingEffort =
        model.effortOptions.find((e) => e.value === activeSession.thinkingLevel) ??
        model.effortOptions[0];
      liveAcpClient.setModel(
        activeSession.id,
        matchingEffort?.compositeModelId ?? model.id
      );
    }
  };

  const handleSelectEffort = (effortVal: string, compositeModelId?: string) => {
    setSessionThinkingLevel(effortVal, activeSession.id);
    if (effortConfigId) {
      liveAcpClient.setConfigOption(activeSession.id, effortConfigId, effortVal);
    } else if (compositeModelId) {
      liveAcpClient.setModel(activeSession.id, compositeModelId);
    }
  };

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header">
          <h1 className="gm-page__title">Models</h1>
          <p className="gm-page__subtitle">
            Live models discovered from <code>agy acp</code> for{' '}
            <span className="gm-inline-strong">{activeSession.title}</span> (
            {getFolderBasename(activeSession.workspacePath)})
          </p>
        </div>

        {!acpConfigLoaded || liveModels.length === 0 ? (
          <div className="gm-settings-card">
            <div className="gm-settings-row">
              <div>
                <div className="gm-settings-row__title">
                  {bridgeConnected ? 'Connecting to agy acp…' : 'ACP Bridge Offline'}
                </div>
                <div className="gm-settings-row__desc">
                  Models and thinking-effort options load automatically once the local{' '}
                  <code>agy acp</code> handshake completes.
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="gm-card-grid">
              {liveModels.map((model) => {
                const active = model.id === (activeModelObj?.id ?? activeSession.selectedModel);
                return (
                  <button
                    key={model.id}
                    type="button"
                    className={`gm-select-card ${active ? 'gm-select-card--active' : ''}`}
                    onClick={() => handleSelectModel(model)}
                  >
                    <div className="gm-select-card__top">
                      <Cpu size={18} strokeWidth={1.75} className="gm-mono-icon" />
                      {active && (
                        <Check size={16} strokeWidth={1.75} className="gm-select-card__check" />
                      )}
                    </div>
                    <div className="gm-select-card__name">{model.name}</div>
                    {model.description && (
                      <p className="gm-select-card__desc">{model.description}</p>
                    )}
                    <div className="gm-select-card__meta font-mono">
                      <span>{model.id}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {supportedEfforts.length > 0 && (
              <div className="gm-settings-card">
                <div className="gm-settings-row">
                  <div>
                    <div className="gm-settings-row__title">Thinking Effort</div>
                    <div className="gm-settings-row__desc">
                      Supported reasoning depth levels for{' '}
                      <span className="gm-inline-strong">
                        {activeModelObj?.name ?? 'current model'}
                      </span>
                      .
                    </div>
                  </div>
                  <div className="gm-segmented">
                    {supportedEfforts.map((lvl) => (
                      <button
                        key={lvl.value}
                        type="button"
                        className={`gm-segmented__btn ${
                          activeSession.thinkingLevel === lvl.value
                            ? 'gm-segmented__btn--active'
                            : ''
                        }`}
                        onClick={() =>
                          handleSelectEffort(lvl.value, lvl.compositeModelId)
                        }
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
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
  const liveModels = useTelemetryStore((s) => s.liveModels);
  const selectSession = useTelemetryStore((s) => s.selectSession);
  const resetUsageStats = useTelemetryStore((s) => s.resetUsageStats);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const handleCopyUsageCmd = () => {
    void navigator.clipboard?.writeText('/usage');
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1500);
  };

  const resolveModelName = (modelId: string): string => {
    if (!modelId) return 'Default';
    const found = liveModels.find((m) => m.id === modelId);
    return found?.name ?? formatModelIdFallback(modelId);
  };

  const totals = sessions.reduce(
    (acc, sess) => {
      acc.input += sess.tokenUsage.inputTokens;
      acc.output += sess.tokenUsage.outputTokens;
      acc.thinking += sess.tokenUsage.thinkingTokens;
      acc.cached += sess.tokenUsage.cachedTokens;
      acc.requests += sess.tokenUsage.requests;
      acc.toolCalls += sess.tokenUsage.toolCalls;
      acc.activeTimeMs += sess.tokenUsage.activeTimeMs;
      if (sess.agentState !== 'IDLE') acc.activeCount += 1;
      return acc;
    },
    {
      input: 0,
      output: 0,
      thinking: 0,
      cached: 0,
      requests: 0,
      toolCalls: 0,
      activeTimeMs: 0,
      activeCount: 0,
    }
  );

  const totalTokens = totals.input + totals.output + totals.thinking;

  // Dynamic model breakdown built strictly from actual model IDs used across sessions
  const modelMap = new Map<string, { id: string; name: string; tokens: number; reqs: number }>();
  for (const sess of sessions) {
    const id = sess.selectedModel || 'default';
    const sessTokens =
      sess.tokenUsage.inputTokens +
      sess.tokenUsage.outputTokens +
      sess.tokenUsage.thinkingTokens;
    if (sessTokens === 0 && sess.tokenUsage.requests === 0) continue;
    const prev = modelMap.get(id);
    if (prev) {
      prev.tokens += sessTokens;
      prev.reqs += sess.tokenUsage.requests;
    } else {
      modelMap.set(id, {
        id,
        name: resolveModelName(id),
        tokens: sessTokens,
        reqs: sess.tokenUsage.requests,
      });
    }
  }
  const modelShare = Array.from(modelMap.values())
    .sort((a, b) => b.tokens - a.tokens)
    .map((m) => ({
      ...m,
      pct: totalTokens > 0 ? Math.round((m.tokens / totalTokens) * 100) : 0,
    }));

  const contextSessions = sessions.filter((s) => s.contextWindow && s.contextWindow.size > 0);

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header gm-page__header--row">
          <div>
            <h1 className="gm-page__title">Usage</h1>
            <p className="gm-page__subtitle">
              Real ACP session token telemetry, context window fill, and per-chat breakdown.
            </p>
          </div>
          <button
            type="button"
            className="gm-neutral-btn"
            onClick={resetUsageStats}
            title="Reset all tracked usage metrics to zero"
          >
            <RotateCcw size={14} strokeWidth={1.75} />
            <span>Reset usage stats</span>
          </button>
        </div>

        {/* Quiet, honest Account Plan Quota note */}
        <div className="gm-quota-note-card">
          <div className="gm-quota-note-card__left">
            <Info size={16} strokeWidth={1.75} className="gm-mono-icon" />
            <div>
              <div className="gm-settings-row__title">Account Plan Quota</div>
              <div className="gm-settings-row__desc">
                <code>agy acp</code> does not yet expose account-level plan limits over ACP.
                Run <code>/usage</code> inside the official <code>agy</code> CLI to view your plan quota.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="gm-neutral-btn font-mono"
            onClick={handleCopyUsageCmd}
            title="Copy /usage command"
          >
            {copiedCmd ? (
              <>
                <Check size={14} strokeWidth={1.75} />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={14} strokeWidth={1.75} />
                <span>/usage</span>
              </>
            )}
          </button>
        </div>

        <div className="gm-usage-grid">
          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Total Tokens</span>
              <Zap size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">{formatTokens(totalTokens)}</div>
            <div className="gm-stat-card__sub font-mono">
              In {formatTokens(totals.input)} · Out {formatTokens(totals.output)}
            </div>
          </div>

          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Thinking Tokens</span>
              <Activity size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">
              {formatTokens(totals.thinking)}
            </div>
            <div className="gm-stat-card__sub font-mono">
              {totals.cached > 0 ? `${formatTokens(totals.cached)} cached` : `${totals.requests} turns`}
            </div>
          </div>

          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Tool Calls</span>
              <Wrench size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">{totals.toolCalls}</div>
            <div className="gm-stat-card__sub font-mono">
              {totals.requests} prompt{totals.requests === 1 ? '' : 's'}
            </div>
          </div>

          <div className="gm-stat-card">
            <div className="gm-stat-card__top">
              <span>Active Time</span>
              <Clock size={16} strokeWidth={1.75} className="gm-mono-icon" />
            </div>
            <div className="gm-stat-card__val font-mono">
              {formatDuration(totals.activeTimeMs)}
            </div>
            <div className="gm-stat-card__sub font-mono">
              {totals.activeCount} / {sessions.length} running
            </div>
          </div>
        </div>

        {contextSessions.length > 0 && (
          <div className="gm-settings-card">
            <div className="gm-settings-row__title">Context Window Fill</div>
            <div className="gm-breakdown-list">
              {contextSessions.map((sess) => {
                const cw = sess.contextWindow!;
                const pct = Math.min(100, Math.round((cw.used / cw.size) * 100));
                return (
                  <div key={sess.id} className="gm-breakdown-row">
                    <div className="gm-breakdown-row__head">
                      <span className="gm-breakdown-row__name">{sess.title}</span>
                      <span className="gm-breakdown-row__meta font-mono">
                        {formatTokens(cw.used)} / {formatTokens(cw.size)} ({pct}%)
                      </span>
                    </div>
                    <div className="gm-breakdown-track">
                      <div
                        className="gm-breakdown-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="gm-settings-card">
          <div className="gm-settings-row__title">Model Breakdown</div>
          {modelShare.length === 0 ? (
            <div className="gm-settings-row__desc" style={{ marginTop: 8 }}>
              No model usage recorded yet. Send a prompt to begin tracking.
            </div>
          ) : (
            <div className="gm-breakdown-list">
              {modelShare.map((item) => (
                <div key={item.id} className="gm-breakdown-row">
                  <div className="gm-breakdown-row__head">
                    <span className="gm-breakdown-row__name">{item.name}</span>
                    <span className="gm-breakdown-row__meta font-mono">
                      {formatTokens(item.tokens)} · {item.reqs} turns ({item.pct}%)
                    </span>
                  </div>
                  <div className="gm-breakdown-track">
                    <div
                      className="gm-breakdown-fill"
                      style={{ width: `${item.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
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
                  <th>Turns</th>
                  <th>Tools</th>
                  <th>Tokens</th>
                  <th>Context</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((sess) => {
                  const sessTotal =
                    sess.tokenUsage.inputTokens +
                    sess.tokenUsage.outputTokens +
                    sess.tokenUsage.thinkingTokens;
                  const cw = sess.contextWindow;
                  const cwLabel =
                    cw && cw.size > 0
                      ? `${Math.min(100, Math.round((cw.used / cw.size) * 100))}%`
                      : '—';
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
                      <td>{resolveModelName(sess.selectedModel)}</td>
                      <td className="font-mono">{sess.tokenUsage.requests}</td>
                      <td className="font-mono">{sess.tokenUsage.toolCalls}</td>
                      <td className="font-mono">{formatTokens(sessTotal)}</td>
                      <td className="font-mono">{cwLabel}</td>
                      <td className="font-mono">
                        {formatDuration(sess.tokenUsage.activeTimeMs)}
                      </td>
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
 * 4. Settings View (with quiet Live ACP status indicator)
 * ============================================================================ */

export function SettingsView() {
  const defaultWorkspacePath = useTelemetryStore((s) => s.defaultWorkspacePath);
  const setDefaultWorkspacePath = useTelemetryStore((s) => s.setDefaultWorkspacePath);
  const approvalPolicy = useTelemetryStore((s) => s.approvalPolicy);
  const setApprovalPolicy = useTelemetryStore((s) => s.setApprovalPolicy);
  const ambientCoreEnabled = useTelemetryStore((s) => s.ambientCoreEnabled);
  const toggleAmbientCore = useTelemetryStore((s) => s.toggleAmbientCore);
  const bridgeConnected = useTelemetryStore((s) => s.bridgeConnected);

  const policies: Array<{ id: ApprovalPolicy; label: string }> = [
    { id: 'always-ask', label: 'Always Ask' },
    { id: 'auto-safe', label: 'Auto-Safe' },
    { id: 'auto-all', label: 'Auto-All' },
  ];

  return (
    <section className="gm-page">
      <div className="gm-page__inner">
        <div className="gm-page__header gm-page__header--row">
          <div>
            <h1 className="gm-page__title">Settings</h1>
            <p className="gm-page__subtitle">
              Workspace defaults, approval policy, ambient 3D backdrop, and live ACP status.
            </p>
          </div>
          <span className="gm-mode-indicator font-mono">
            <span
              className={`gm-mode-indicator__dot ${
                bridgeConnected ? 'gm-mode-indicator__dot--live' : ''
              }`}
            />
            {bridgeConnected ? 'Live · ACP' : 'Offline'}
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
        </div>
      </div>
    </section>
  );
}

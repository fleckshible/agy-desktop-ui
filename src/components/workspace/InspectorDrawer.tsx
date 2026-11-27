import { useEffect, useRef, useState } from 'react';
import { Cpu, FileCode2, Folder, Loader2, ScrollText, X } from 'lucide-react';
import {
  getActiveSession,
  getFolderBasename,
  useTelemetryStore,
  type InspectorTab,
  type RunLogTag,
} from '../../store/useTelemetryStore';

const LOG_FILTERS: Array<{ id: 'ALL' | RunLogTag; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'THOUGHT', label: 'Thought' },
  { id: 'TOOL', label: 'Tool' },
  { id: 'DIFF', label: 'Diff' },
  { id: 'GATE', label: 'Gate' },
  { id: 'SYS', label: 'Sys' },
];

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${String(rem).padStart(2, '0')}s`;
}

export function InspectorDrawer() {
  const inspectorTab = useTelemetryStore((s) => s.inspectorTab);
  const setInspectorOpen = useTelemetryStore((s) => s.setInspectorOpen);
  const openInspectorTab = useTelemetryStore((s) => s.openInspectorTab);
  const activeSession = useTelemetryStore(getActiveSession);

  const [logFilter, setLogFilter] = useState<'ALL' | RunLogTag>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const logBodyRef = useRef<HTMLDivElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const { activeDiff, steps, runLog } = activeSession;
  const workers = steps.flatMap((step) =>
    step.workers.map((w) => ({ ...w, stepCode: step.code }))
  );
  const runningWorkers = workers.filter((w) => w.status === 'running');
  const completedWorkers = workers.filter((w) => w.status !== 'running').reverse();

  const filteredLogs =
    logFilter === 'ALL'
      ? runLog
      : runLog.filter((entry) => entry.tag === logFilter);

  // Live 1s elapsed timer while any background task is running
  useEffect(() => {
    if (runningWorkers.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningWorkers.length]);

  useEffect(() => {
    if (inspectorTab !== 'activity') return;
    if (window.getSelection()?.toString()) return;
    const container = logBodyRef.current;
    if (container) {
      const distFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (distFromBottom > 80) return;
    }
    logEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [inspectorTab, filteredLogs.length]);

  const tabs: Array<{
    id: InspectorTab;
    label: string;
    count?: number;
    icon: typeof FileCode2;
  }> = [
    { id: 'changes', label: 'Changes', count: activeDiff ? 1 : 0, icon: FileCode2 },
    { id: 'tasks', label: 'Tasks', count: workers.length, icon: Cpu },
    { id: 'activity', label: 'Activity', count: runLog.length, icon: ScrollText },
  ];

  return (
    <aside
      className="gm-inspector-pane gm-inspector-pane--open"
      aria-label="Docked inspector panel"
    >
      <div className="gm-inspector-pane__inner">
        <div className="gm-inspector-pane__top">
          <div className="gm-inspector-pane__title-block">
            <span className="gm-inspector-pane__title">Inspector</span>
            <span className="gm-inspector-pane__subtitle font-mono">
              <Folder size={11} />
              <span>
                {activeSession.title} · {getFolderBasename(activeSession.workspacePath)}
              </span>
            </span>
          </div>
          <button
            type="button"
            className="gm-icon-btn"
            onClick={() => setInspectorOpen(false)}
            aria-label="Close inspector"
            title="Close inspector"
          >
            <X size={16} />
          </button>
        </div>

        <div className="gm-drawer__tabs-bar" role="tablist">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = inspectorTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`gm-drawer__tab ${active ? 'gm-drawer__tab--active' : ''}`}
                onClick={() => openInspectorTab(tab.id)}
              >
                <Icon size={13} />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="gm-drawer__tab-count font-mono">{tab.count}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="gm-drawer__body" ref={logBodyRef}>
          {inspectorTab === 'changes' && (
            <div className="gm-drawer-section">
              {activeDiff ? (
                <>
                  <div className="gm-diff-head">
                    <span className="gm-diff-head__path font-mono" title={activeDiff.filePath}>
                      {activeDiff.filePath}
                    </span>
                    <span className="gm-diff-head__stats font-mono">
                      <span className="diff-stat--add">+{activeDiff.additions}</span>
                      <span className="diff-stat--del">-{activeDiff.deletions}</span>
                    </span>
                  </div>
                  <div className="gm-diff-lines font-mono">
                    {activeDiff.lines.map((line, idx) => (
                      <div key={idx} className={`gm-diff-line gm-diff-line--${line.type}`}>
                        <span className="gm-diff-line__num">
                          {line.lineNum !== null ? line.lineNum : '··'}
                        </span>
                        <span className="gm-diff-line__sign">
                          {line.type === 'add'
                            ? '+'
                            : line.type === 'remove'
                              ? '-'
                              : line.type === 'hunk'
                                ? '@'
                                : ' '}
                        </span>
                        <span className="gm-diff-line__code">{line.content}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="gm-drawer-empty">No file changes in this chat yet.</div>
              )}
            </div>
          )}

          {inspectorTab === 'tasks' && (
            <div className="gm-drawer-section">
              {workers.length === 0 ? (
                <div className="gm-drawer-empty">No tasks dispatched in this chat yet.</div>
              ) : (
                <>
                  {runningWorkers.length > 0 && (
                    <div className="gm-inspector-group">
                      <div className="gm-inspector-group__title">
                        <span className="gm-live-progress__dot" />
                        <span>Active / Running ({runningWorkers.length})</span>
                      </div>
                      <div className="gm-drawer-workers">
                        {runningWorkers.map((worker) => (
                          <div
                            key={`${worker.stepCode}-${worker.id}`}
                            className="gm-drawer-worker-card gm-drawer-worker-card--running"
                          >
                            <div className="gm-drawer-worker-card__top">
                              <span className="gm-drawer-worker-card__label font-mono">
                                <Loader2 size={12} strokeWidth={1.75} className="gm-spin-icon" />
                                <span>{worker.label}</span>
                              </span>
                              <span className="gm-badge-status gm-badge-status--running font-mono">
                                {formatElapsed(nowMs - worker.startedAt)}
                              </span>
                            </div>
                            <div className="gm-drawer-worker-card__meta">
                              <span className="gm-worker-model-tag">{worker.tool}</span>
                              <span className="font-mono">waiting…</span>
                            </div>
                            {worker.outputTail && (
                              <pre className="gm-live-progress__tail font-mono">
                                {worker.outputTail}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {completedWorkers.length > 0 && (
                    <div className="gm-inspector-group">
                      <div className="gm-inspector-group__title">
                        <span>Completed ({completedWorkers.length})</span>
                      </div>
                      <div className="gm-drawer-workers">
                        {completedWorkers.map((worker) => (
                          <div
                            key={`${worker.stepCode}-${worker.id}`}
                            className="gm-drawer-worker-card"
                          >
                            <div className="gm-drawer-worker-card__top">
                              <span className="gm-drawer-worker-card__label font-mono">
                                {worker.label}
                              </span>
                              <span className={`gm-badge-status gm-badge-status--${worker.status}`}>
                                {worker.status}
                              </span>
                            </div>
                            <div className="gm-drawer-worker-card__meta">
                              <span className="gm-worker-model-tag">{worker.tool}</span>
                              <span className="font-mono">
                                {worker.durationMs >= 1000
                                  ? formatElapsed(worker.durationMs)
                                  : `${worker.durationMs}ms`}
                              </span>
                            </div>
                            {worker.outputTail && (
                              <pre className="gm-live-progress__tail font-mono">
                                {worker.outputTail}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {inspectorTab === 'activity' && (
            <div className="gm-drawer-section">
              <div className="gm-log-filters">
                {LOG_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`gm-filter-chip ${
                      logFilter === f.id ? 'gm-filter-chip--active' : ''
                    }`}
                    onClick={() => setLogFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredLogs.length === 0 ? (
                <div className="gm-drawer-empty">No matching activity events.</div>
              ) : (
                <div className="gm-drawer-logs font-mono">
                  {filteredLogs.map((entry) => (
                    <div key={entry.id} className="gm-log-row">
                      <span className="gm-log-row__time">{entry.timestamp.slice(0, 8)}</span>
                      <span className={`gm-log-row__tag gm-log-row__tag--${entry.tag}`}>
                        {entry.tag}
                      </span>
                      <span className="gm-log-row__msg">{entry.message}</span>
                    </div>
                  ))}
                  <div ref={logEndRef} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

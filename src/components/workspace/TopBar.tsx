import { PanelLeftOpen, PanelRight } from 'lucide-react';
import {
  getActiveSession,
  useTelemetryStore,
} from '../../store/useTelemetryStore';

export function TopBar() {
  const sidebarOpen = useTelemetryStore((s) => s.sidebarOpen);
  const toggleSidebar = useTelemetryStore((s) => s.toggleSidebar);
  const activeSession = useTelemetryStore(getActiveSession);
  const inspectorOpen = useTelemetryStore((s) => s.inspectorOpen);
  const toggleInspector = useTelemetryStore((s) => s.toggleInspector);

  const activeWorkers = activeSession.steps.reduce(
    (acc, step) => acc + step.workers.filter((w) => w.status === 'running').length,
    0
  );
  const changeCount = activeSession.activeDiff ? 1 : 0;

  let inspectorNote = '';
  if (activeWorkers > 0) {
    inspectorNote = `${activeWorkers} active`;
  } else if (changeCount > 0) {
    inspectorNote = `${changeCount} change`;
  }

  return (
    <header className="gm-topbar">
      <div className="gm-topbar__left">
        {!sidebarOpen && (
          <button
            type="button"
            className="gm-icon-btn"
            onClick={toggleSidebar}
            title="Open sidebar"
            aria-label="Open sidebar"
          >
            <PanelLeftOpen size={18} strokeWidth={1.75} />
          </button>
        )}
      </div>

      <div className="gm-topbar__right">
        <button
          type="button"
          className={`gm-flat-btn ${inspectorOpen ? 'gm-flat-btn--on' : ''}`}
          onClick={toggleInspector}
          aria-expanded={inspectorOpen}
        >
          <PanelRight size={16} strokeWidth={1.75} />
          <span>Inspector</span>
          {inspectorNote && (
            <span className="gm-flat-btn__meta font-mono">{inspectorNote}</span>
          )}
        </button>
      </div>
    </header>
  );
}

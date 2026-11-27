import { useEffect } from 'react';
import { liveAcpClient, useLiveAcpBridge } from './engine/LiveAcpClient';
import {
  getActiveSession,
  useTelemetryStore,
} from './store/useTelemetryStore';
import { MinimalWebGLCanvas } from './components/MinimalWebGLCanvas';
import { Sidebar } from './components/workspace/Sidebar';
import { TopBar } from './components/workspace/TopBar';
import { MainWorkspace } from './components/workspace/MainWorkspace';
import {
  ModelsView,
  PluginsView,
  SettingsView,
  UsageView,
} from './components/workspace/Views';
import { InspectorDrawer } from './components/workspace/InspectorDrawer';
import './components/workspace/WorkspaceLayout.css';

export function App() {
  useLiveAcpBridge();

  const activeTab = useTelemetryStore((s) => s.activeTab);
  const ambientCoreEnabled = useTelemetryStore((s) => s.ambientCoreEnabled);
  const inspectorOpen = useTelemetryStore((s) => s.inspectorOpen);

  // Hydrate dynamic default workspace path & check agy CLI when running inside Electron
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    document.documentElement.classList.add('is-electron');

    void api.getDefaultWorkspacePath().then((homePath) => {
      if (homePath) {
        useTelemetryStore.getState().hydrateDefaultWorkspacePath(homePath);
      }
    });

    void api.checkAgyInstalled(false).then((res) => {
      useTelemetryStore.getState().setAgyStatus(res.installed, res.version);
    });

    return () => {
      document.documentElement.classList.remove('is-electron');
    };
  }, []);

  // Auto-collapse sidebar when effective viewport width drops below 960px (e.g. Ctrl+ zoom)
  useEffect(() => {
    let wasNarrow = window.innerWidth < 960;
    if (wasNarrow) {
      useTelemetryStore.getState().setSidebarOpen(false);
    }
    const onResize = () => {
      const isNarrow = window.innerWidth < 960;
      if (isNarrow && !wasNarrow) {
        useTelemetryStore.getState().setSidebarOpen(false);
      }
      wasNarrow = isNarrow;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Guarded Y / N shortcuts for active chat's Approval Gate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const store = useTelemetryStore.getState();
      if (store.activeTab !== 'chat') return;
      const activeSess = getActiveSession(store);
      if (!activeSess.pendingApproval) return;
      if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        liveAcpClient.replyPermission(activeSess.id, 'approved');
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        liveAcpClient.replyPermission(activeSess.id, 'rejected');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <main className="viewport-shell">
      {/* Unmount WebGL completely when disabled to save GPU/battery */}
      {ambientCoreEnabled && (
        <div className="ambient-webgl-wrapper" style={{ opacity: 0.72 }}>
          <MinimalWebGLCanvas />
        </div>
      )}

      {/* Symmetrical Gemini Dark Desktop Shell (z-index: 10) */}
      <div className="gm-app">
        <Sidebar />

        <div className="gm-main-shell">
          <TopBar />

          {activeTab === 'chat' && <MainWorkspace />}
          {activeTab === 'models' && <ModelsView />}
          {activeTab === 'plugins' && <PluginsView />}
          {activeTab === 'usage' && <UsageView />}
          {activeTab === 'settings' && <SettingsView />}
        </div>

        {/* Unmount InspectorDrawer completely when closed */}
        {inspectorOpen && <InspectorDrawer />}
      </div>
    </main>
  );
}

export default App;

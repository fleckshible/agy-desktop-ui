import { contextBridge, ipcRenderer } from 'electron';

export interface AgyCheckResult {
  installed: boolean;
  version?: string;
  error?: string;
}

export interface BridgeConfig {
  port: number;
  token: string;
}

export interface ElectronAPI {
  isElectron: true;
  pickFolder: (defaultPath?: string) => Promise<string | null>;
  pickFiles: (defaultPath?: string) => Promise<string[]>;
  getDefaultWorkspacePath: () => Promise<string>;
  checkAgyInstalled: (refreshEnv?: boolean) => Promise<AgyCheckResult>;
  getBridgeConfig: () => Promise<BridgeConfig>;
  loadPersistedState: () => Promise<string | null>;
  savePersistedState: (json: string) => Promise<void>;
}

const electronAPI: ElectronAPI = {
  isElectron: true,
  pickFolder: (defaultPath?: string) =>
    ipcRenderer.invoke('agy:pick-folder', defaultPath) as Promise<string | null>,
  pickFiles: (defaultPath?: string) =>
    ipcRenderer.invoke('agy:pick-files', defaultPath) as Promise<string[]>,
  getDefaultWorkspacePath: () =>
    ipcRenderer.invoke('agy:get-default-workspace-path') as Promise<string>,
  checkAgyInstalled: (refreshEnv?: boolean) =>
    ipcRenderer.invoke('agy:check-agy-installed', Boolean(refreshEnv)) as Promise<AgyCheckResult>,
  getBridgeConfig: () =>
    ipcRenderer.invoke('agy:get-bridge-config') as Promise<BridgeConfig>,
  loadPersistedState: () =>
    ipcRenderer.invoke('agy:load-state') as Promise<string | null>,
  savePersistedState: (json: string) =>
    ipcRenderer.invoke('agy:save-state', json) as Promise<void>,
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

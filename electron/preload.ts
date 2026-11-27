import { contextBridge, ipcRenderer } from 'electron';

export interface AgyCheckResult {
  installed: boolean;
  version?: string;
  error?: string;
}

export interface ElectronAPI {
  isElectron: true;
  pickFolder: (defaultPath?: string) => Promise<string | null>;
  getDefaultWorkspacePath: () => Promise<string>;
  checkAgyInstalled: () => Promise<AgyCheckResult>;
  getBridgePort: () => Promise<number>;
}

const electronAPI: ElectronAPI = {
  isElectron: true,
  pickFolder: (defaultPath?: string) =>
    ipcRenderer.invoke('agy:pick-folder', defaultPath) as Promise<string | null>,
  getDefaultWorkspacePath: () =>
    ipcRenderer.invoke('agy:get-default-workspace-path') as Promise<string>,
  checkAgyInstalled: () =>
    ipcRenderer.invoke('agy:check-agy-installed') as Promise<AgyCheckResult>,
  getBridgePort: () =>
    ipcRenderer.invoke('agy:get-bridge-port') as Promise<number>,
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

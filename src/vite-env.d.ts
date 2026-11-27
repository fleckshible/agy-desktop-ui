/// <reference types="vite/client" />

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

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

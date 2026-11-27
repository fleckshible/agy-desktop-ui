/// <reference types="vite/client" />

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

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

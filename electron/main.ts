import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { exec } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildEnhancedEnv,
  startAcpBridge,
  type AcpBridgeHandle,
} from '../server/acp-bridge';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const DEFAULT_BRIDGE_PORT = 4317;

let mainWindow: BrowserWindow | null = null;
let bridgeHandle: AcpBridgeHandle | null = null;
let bridgePort = DEFAULT_BRIDGE_PORT;

function resolveAppIcon(): string | undefined {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(__dirname, '../../build/icon.ico'),
          path.join(__dirname, '../../build/icon.png'),
        ]
      : [path.join(__dirname, '../../build/icon.png')];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function runShellCommand(
  cmd: string,
  env: NodeJS.ProcessEnv
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    exec(
      cmd,
      {
        timeout: 5000,
        windowsHide: true,
        env,
        shell: process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : undefined,
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            stdout: stdout || '',
            stderr: stderr || '',
            error: (stderr || err.message || '').trim(),
          });
          return;
        }
        resolve({ ok: true, stdout: stdout || '', stderr: stderr || '' });
      }
    );
  });
}

async function checkAgyCli(): Promise<{
  installed: boolean;
  version?: string;
  error?: string;
}> {
  const env = buildEnhancedEnv();
  const direct = await runShellCommand('agy --version', env);
  if (direct.ok) {
    const version =
      (direct.stdout || direct.stderr).trim().split(/\r?\n/)[0] || undefined;
    return { installed: true, version };
  }

  if (process.platform === 'win32') {
    const whereRes = await runShellCommand('where agy', env);
    if (whereRes.ok) {
      const resolved = whereRes.stdout
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0);
      if (resolved) {
        const verRes = await runShellCommand(`"${resolved}" --version`, env);
        const version =
          (verRes.stdout || verRes.stderr).trim().split(/\r?\n/)[0] || undefined;
        return { installed: true, version };
      }
    }
  }

  return {
    installed: false,
    error: direct.error || 'agy not found on PATH',
  };
}

function configureMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [{ role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createWindow(): BrowserWindow {
  const icon = resolveAppIcon();

  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 820,
    minHeight: 600,
    backgroundColor: '#0E0E0F',
    title: 'agy',
    icon,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0E0E0F',
      symbolColor: '#C4C7C5',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Preserve Ctrl+ / Ctrl- / Ctrl0 zoom shortcuts cleanly on Windows
  win.webContents.on('before-input-event', (event, input) => {
    if (!input.control && !input.meta) return;
    if (input.type !== 'keyDown') return;

    const current = win.webContents.getZoomLevel();
    if (input.key === '=' || input.key === '+') {
      event.preventDefault();
      win.webContents.setZoomLevel(Math.min(3, current + 0.5));
    } else if (input.key === '-') {
      event.preventDefault();
      win.webContents.setZoomLevel(Math.max(-3, current - 0.5));
    } else if (input.key === '0') {
      event.preventDefault();
      win.webContents.setZoomLevel(0);
    }
  });

  // Open external links in default system browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (DEV_URL) {
    void win.loadURL(DEV_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle('agy:pick-folder', async (_event, defaultPath?: string) => {
    const targetWindow = mainWindow ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      defaultPath:
        defaultPath && fs.existsSync(defaultPath) ? defaultPath : os.homedir(),
    };
    const result = targetWindow
      ? await dialog.showOpenDialog(targetWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('agy:get-default-workspace-path', () => os.homedir());

  ipcMain.handle('agy:check-agy-installed', () => checkAgyCli());

  ipcMain.handle('agy:get-bridge-port', () => bridgePort);
}

async function stopBridgeCleanly(): Promise<void> {
  if (!bridgeHandle) return;
  const handle = bridgeHandle;
  bridgeHandle = null;
  await handle.stop();
}

app.whenReady().then(async () => {
  configureMenu();
  registerIpcHandlers();

  try {
    bridgeHandle = await startAcpBridge(DEFAULT_BRIDGE_PORT, '127.0.0.1');
    bridgePort = bridgeHandle.port;
  } catch (err) {
    console.error('[electron] Failed to start embedded ACP bridge:', err);
  }

  mainWindow = createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on('before-quit', () => {
  void stopBridgeCleanly();
});

app.on('window-all-closed', () => {
  void stopBridgeCleanly().finally(() => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
});

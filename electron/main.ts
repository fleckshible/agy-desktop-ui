import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildEnhancedEnv,
  isSelfExecutable,
  refreshWindowsRegistryPath,
  resolveAgyCliPath,
  startAcpBridge,
  type AcpBridgeHandle,
} from '../server/acp-bridge';

// Enforce single instance before doing any work to prevent recursive launches
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

process.on('unhandledRejection', (reason) => {
  console.error('[electron] Unhandled rejection:', reason);
});

const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const DEFAULT_BRIDGE_PORT = 4317;
const BRIDGE_TOKEN = crypto.randomBytes(32).toString('hex');

let mainWindow: BrowserWindow | null = null;
let bridgeHandle: AcpBridgeHandle | null = null;
let bridgePort = DEFAULT_BRIDGE_PORT;
let isQuitting = false;

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
});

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

function getStateFilePath(): string {
  return path.join(app.getPath('userData'), 'agy-state.json');
}

function validateSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('Unauthorized IPC sender');
  }
}

function runAgyVersion(
  agyPath: string,
  env: NodeJS.ProcessEnv
): Promise<{ ok: boolean; stdout: string; stderr: string; error?: string }> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const isBatch = isWin && /\.(cmd|bat)$/i.test(agyPath);
    const cmd = isBatch ? process.env.ComSpec || 'cmd.exe' : agyPath;
    const args = isBatch ? ['/d', '/c', agyPath, '--version'] : ['--version'];

    execFile(
      cmd,
      args,
      {
        timeout: 5000,
        cwd: os.homedir(),
        windowsHide: true,
        env,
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

async function checkAgyCli(refreshEnv = false): Promise<{
  installed: boolean;
  version?: string;
  error?: string;
}> {
  const regPath = refreshEnv ? await refreshWindowsRegistryPath() : null;
  const env = buildEnhancedEnv(process.env, regPath);
  const agyPath = await resolveAgyCliPath(env);

  if (!agyPath || isSelfExecutable(agyPath)) {
    return {
      installed: false,
      error: 'agy CLI not found on PATH',
    };
  }

  const verRes = await runAgyVersion(agyPath, env);
  if (!verRes.ok) {
    return {
      installed: false,
      error: verRes.error || 'Failed to execute agy --version',
    };
  }

  const version =
    (verRes.stdout || verRes.stderr).trim().split(/\r?\n/)[0] || undefined;
  return { installed: true, version };
}

function configureMenu(): void {
  const viewItems: Electron.MenuItemConstructorOptions[] = [
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ];

  // Disable Reload and DevTools in packaged production builds
  if (!app.isPackaged) {
    viewItems.unshift(
      { role: 'reload' },
      { role: 'forceReload' },
      { role: 'toggleDevTools' },
      { type: 'separator' }
    );
  }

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
      submenu: viewItems,
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function isAllowedAppUrl(targetUrl: string): boolean {
  if (DEV_URL && targetUrl.startsWith(DEV_URL)) return true;
  return targetUrl.startsWith('file://') && targetUrl.includes('index.html');
}

function createWindow(): BrowserWindow {
  const icon = resolveAppIcon();

  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 820,
    minHeight: 600,
    show: false,
    backgroundColor: '#0E0E0F',
    title: 'Agy Desktop',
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
      devTools: !app.isPackaged,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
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

  // Block navigation away from app origin/file; route external https?:// to system browser
  win.webContents.on('will-navigate', (event, url) => {
    if (isAllowedAppUrl(url)) return;
    event.preventDefault();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
  });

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
  ipcMain.handle('agy:pick-folder', async (event, defaultPath?: unknown) => {
    validateSender(event);
    const validDefault =
      typeof defaultPath === 'string' &&
      defaultPath.length > 0 &&
      fs.existsSync(defaultPath)
        ? defaultPath
        : os.homedir();

    const targetWindow = mainWindow ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      defaultPath: validDefault,
    };
    const result = targetWindow
      ? await dialog.showOpenDialog(targetWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('agy:pick-files', async (event, defaultPath?: unknown) => {
    validateSender(event);
    const validDefault =
      typeof defaultPath === 'string' &&
      defaultPath.length > 0 &&
      fs.existsSync(defaultPath)
        ? defaultPath
        : os.homedir();

    const targetWindow = mainWindow ?? BrowserWindow.getFocusedWindow();
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile', 'multiSelections'],
      defaultPath: validDefault,
    };
    const result = targetWindow
      ? await dialog.showOpenDialog(targetWindow, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return [];
    }
    return result.filePaths;
  });

  ipcMain.handle('agy:get-default-workspace-path', (event) => {
    validateSender(event);
    return os.homedir();
  });

  ipcMain.handle('agy:check-agy-installed', (event, refreshEnv?: unknown) => {
    validateSender(event);
    return checkAgyCli(Boolean(refreshEnv));
  });

  ipcMain.handle('agy:get-bridge-config', (event) => {
    validateSender(event);
    return { port: bridgePort, token: BRIDGE_TOKEN };
  });

  ipcMain.handle('agy:load-state', async (event) => {
    validateSender(event);
    const filePath = getStateFilePath();
    try {
      if (!fs.existsSync(filePath)) return null;
      return await fs.promises.readFile(filePath, 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle('agy:save-state', async (event, json: unknown) => {
    validateSender(event);
    if (typeof json !== 'string') {
      throw new Error('Invalid state payload');
    }
    const filePath = getStateFilePath();
    const tmpPath = `${filePath}.tmp`;
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(tmpPath, json, 'utf8');
    await fs.promises.rename(tmpPath, filePath);
  });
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
    bridgeHandle = await startAcpBridge(
      DEFAULT_BRIDGE_PORT,
      '127.0.0.1',
      BRIDGE_TOKEN
    );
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

app.on('before-quit', (event) => {
  if (isQuitting) return;
  if (!bridgeHandle) return;
  event.preventDefault();
  isQuitting = true;
  void stopBridgeCleanly().finally(() => {
    app.exit(0);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

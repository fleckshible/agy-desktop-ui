# Agy Desktop

A standalone Windows desktop application (Electron + React + TypeScript + Vite) for running and orchestrating local `agy` CLI sessions over the Agent Client Protocol (ACP).

## Features

- **Built-in Authenticated ACP Bridge:** Automatically starts a token-authenticated local loopback WebSocket bridge (`127.0.0.1:4317`, with automatic fallback port selection) on app launch and cleanly terminates all `agy acp` child processes on exit.
- **Multi-Session Chat & Live Task Tracking:** Run multiple persistent chats across local project folders with live CLI-style progress, ticking background task timers, collapsible output tails, FIFO permission queues (`Always Ask`, `Auto-Safe`, `Auto-All`), and docked Inspector (`Changes`, `Tasks`, `Activity`).
- **Native Windows Desktop Shell:** Dark matte-charcoal window (`#0E0E0F`), custom native dark titlebar overlay, native Windows folder & file pickers, single-instance lock, and `Ctrl+` / `Ctrl-` / `Ctrl0` zoom support.
- **Browser Fallback:** Run `npm run dev:live` (or `npm run dev` for UI-only) in a standard browser when needed.

## Prerequisites

- **Node.js** 20+ and **npm**
- **`agy` CLI** installed and available on your system `PATH`

Verify `agy` is installed and accessible:

```bash
agy --version
```

If `agy` is not yet installed, install the Antigravity CLI (`agy`) and ensure its bin directory (e.g. `%LOCALAPPDATA%\agy\bin` or `%APPDATA%\npm`) is on your `PATH`, then click **Retry** on the in-app banner (no app restart required).

## Development

Install dependencies:

```bash
npm install
```

Run as a desktop app (Vite dev server + compiled Electron shell):

```bash
npm run electron:dev
```

Run in a browser (fallback):

```bash
# UI + standalone local ACP bridge
npm run dev:live

# UI only
npm run dev
```

## Building the Windows `.exe`

Compile the Vite bundle, Electron main/preload TypeScript, and package both the NSIS installer and standalone portable `.exe` into `release/`:

```bash
npm run electron:build
```

Outputs in `release/`:
- `Agy Desktop Setup <version>.exe` — Standard Windows installer (Start Menu & Desktop shortcuts)
- `Agy Desktop <version>.exe` — Single standalone portable executable

### Note on Windows SmartScreen

Because community builds are unsigned, Windows SmartScreen may display a *"Windows protected your PC"* prompt on first launch. Click **More info → Run anyway** to start the app.

## Project Structure

- `electron/` — Electron main process (`main.ts`) and sandboxed preload bridge (`preload.ts`)
- `server/` — Authenticated local JSON-RPC 2.0 ACP WebSocket bridge (`acp-bridge.ts`)
- `src/` — React + TypeScript UI, Zustand persisted store, and live ACP client
- `public/favicon.svg` & `build/` — All-black 4-pointed star brand icon assets

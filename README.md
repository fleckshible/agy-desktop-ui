# agy Desktop UI

A standalone Windows desktop application (Electron + React + TypeScript + Vite) for running and orchestrating local `agy` CLI sessions over the Agent Client Protocol (ACP).

## Features

- **Built-in Silent ACP Bridge:** Automatically starts a local loopback WebSocket bridge (`127.0.0.1:4317`, with automatic fallback port selection) on app launch and cleanly terminates all `agy acp` child processes on exit.
- **Multi-Session Chat & Workspace Routing:** Run multiple chats across different local project folders with per-chat model selection, Orchestrator Planner/Executor routing, thinking effort controls, and inline tool/diff inspection.
- **Native Windows Desktop Shell:** Dark matte-charcoal window (`#0E0E0F`), custom native dark titlebar overlay, native Windows folder picker (`Browse`), and full `Ctrl+` / `Ctrl-` / `Ctrl0` zoom support.
- **Browser Fallback:** Run `npm run dev:live` (or `npm run dev` for UI-only) in a standard browser when needed.

## Prerequisites

- **Node.js** 20+ and **npm**
- **`agy` CLI** installed and available on your system `PATH`

Verify `agy` is available:

```bash
agy --version
```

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
- `agy Setup <version>.exe` — Standard Windows installer (Start Menu & Desktop shortcuts)
- `agy <version>.exe` — Single standalone portable executable

### Note on Windows SmartScreen

Because community builds are unsigned, Windows SmartScreen may display a *"Windows protected your PC"* prompt on first launch. Click **More info → Run anyway** to start the app.

## Project Structure

- `electron/` — Electron main process (`main.ts`) and sandboxed preload bridge (`preload.ts`)
- `server/` — Local JSON-RPC 2.0 ACP WebSocket bridge (`acp-bridge.ts`)
- `src/` — React + TypeScript UI, Zustand telemetry store, and live ACP client
- `public/favicon.svg` & `build/` — All-black 4-pointed star brand icon assets

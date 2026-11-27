# DESIGN.md — Antigravity Telemetry HUD ("OBSIDIAN VIOLET")

This document is the single source of truth for the visual design, spatial layout, Three.js shader architecture, and motion choreography of the custom `agy` CLI desktop/web HUD. **Every component and shader must strictly adhere to these tokens and constraints.**

---

## 1. Aesthetic Philosophy & Hard Anti-Patterns

The interface is a **high-density, zero-waste cybernetic telemetry instrument** floating over a live GPU-rendered particle core.

### Strict Rules (DO NOT VIOLATE)
* **NO generic SaaS cards:** Ban `border-radius > 4px`, drop shadows (`box-shadow` for elevation), thick `24px` card padding, and muddy gray surfaces (`#1f2937`, `#334155`).
* **NO opaque center panels:** The center 55% of the viewport must remain open so the Three.js particle field breathes behind the HUD.
* **Hairline precision:** Every panel uses `1px solid` borders with subtle corner ticks (`4px` L-brackets in violet/white) and `backdrop-filter: blur(10px)`.
* **Tabular stability:** All numeric readouts, timestamps, token rates, and progress bars must use `font-variant-numeric: tabular-nums` so streaming numbers never cause layout jitter.

---

## 2. Color Palette (Optimized for Three.js Additive Blending)

In WebGL with `THREE.AdditiveBlending` and `UnrealBloomPass`, overlapping dark-violet and cryo-cyan particles naturally sum into luminous lavender and incandescent white at high-density intersections.

### Surface & Void Tokens
| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--bg-void` | `#030206` | Root canvas background & `THREE.Scene` clear color |
| `--bg-fog` | `#090414` | `THREE.FogExp2` atmospheric depth |
| `--surface-glass` | `rgba(8, 6, 16, 0.72)` | Floating HUD panels (`backdrop-filter: blur(10px)`) |
| `--surface-elevated` | `rgba(18, 12, 34, 0.85)` | Active rows, hover states, approval gate modal |
| `--border-hairline` | `rgba(168, 85, 247, 0.16)` | Default `1px` panel outlines |
| `--border-active` | `rgba(192, 132, 252, 0.55)` | Focused panel, selected step, active input |

### Accent & Shader Spectrum
| Token | Hex | Role in UI & Three.js |
| :--- | :--- | :--- |
| `--violet-deep` | `#2E1065` | Outer nebula filaments, low-energy particle tails |
| `--violet-core` | `#7C3AED` | Primary brand accent, active step indicator, idle shader core |
| `--violet-neon` | `#A855F7` | Thinking state glow, sparkline peaks, interactive highlights |
| `--magenta-surge` | `#EC4899` | High-turbulence reasoning bursts, swarm/sub-agent forks |
| `--cyan-cryo` | `#22D3EE` | **Tool calls**, MCP dispatches, file diffs, active I/O streams |
| `--amber-gate` | `#F59E0B` | **Human-in-the-loop approval gates** (`request_permission`) & quota warnings |
| `--crimson-err` | `#F43F5E` | Rejected actions, runtime errors, failed tool calls |
| `--text-primary` | `#F5F3FF` | Primary labels, hot-core shader highlights |
| `--text-secondary` | `#9488B8` | Metadata keys, timestamps, inactive step titles |
| `--text-muted` | `#4C426B` | Grid dividers, disabled rows, background indices |

---

## 3. Typography & Micro-Density

* **Primary Font:** `'JetBrains Mono', 'Geist Mono', 'Fira Code', monospace` (used across 100% of the HUD for instrument cohesion).
* **Type Scale:**
  * `10px` (`0.625rem`, uppercase, `letter-spacing: 0.12em`): Panel headers, section tags (`STEP_03 · SWARM_GATE`), axis labels.
  * `11px` (`0.6875rem`, line-height `1.45`): Key-value telemetry rows, run log stream, file paths, worker list.
  * `12px` (`0.75rem`, line-height `1.5`): Command input bar, final agent markdown output, code diffs.
  * `18px–22px` (light/regular weight, `tabular-nums`): Hero KPI figures (e.g., `4 / 8`, `11:40`, `78% CACHE`).

---

## 4. Spatial Architecture (100vw × 100vh Fixed Viewport)

The HUD uses a locked full-screen CSS Grid (`overflow: hidden`) layered (`z-index: 10`) over the full-bleed Three.js `<canvas>` (`position: fixed; inset: 0; z-index: 0`).

```text
+------------------------------------------------------------------------------+
| [ TOP BAR: 88px ]  5x Telemetry Modules (Tasks | Thinking | Mode | Swarm | Quota)
+-------------------+--------------------------------------+-------------------+
|                   |                                      |                   |
| [ LEFT RAIL ]     |                                      | [ RIGHT RAIL ]    |
| 270px             |        OPEN SHADER VIEWPORT          | 270px             |
|                   |     (Three.js Particle Core +        |                   |
| - Step Timeline   |      Floating Node Callouts +        | - Active Diffs    |
| - Active Workers  |      Approval Gate Overlay)          | - Session Rules   |
| - Approval Card   |                                      | - Radial Orbit    |
|                   |                                      |   Status Gauges   |
+-------------------+--------------------------------------+-------------------+
| [ BOTTOM DOCK: 165px ] Run Log Stream | Dispatch Bars | Live Rules | Prompt  |
+------------------------------------------------------------------------------+
```

### Component Specs
1. **Top Telemetry Strip (5 equal columns, `8px` gap):**
   * Each module has a `10px` header + live rate badge (`+14/s`), 3–4 compact key-value rows, and a `28px`-tall HTML5 Canvas mini-histogram along the bottom edge using `--violet-neon`, `--magenta-surge`, and `--cyan-cryo` bars.
2. **Left Rail (`270px` width):**
   * Collapsible step cards (`step_01 · thinking`, `step_02 · orchestrator`, `step_03 · tool_dispatch`).
   * Active card gets a `2px` solid `--violet-neon` left accent bar and displays spawned sub-tasks or tool invocations with live durations.
   * When `session/request_permission` fires, a high-contrast `--amber-gate` bordered **Approval Gate** card pins here with `[ APPROVE (Y) ]` and `[ REJECT (N) ]` controls.
3. **Right Rail (`270px` width):**
   * **Audit / Metrics Card:** Compact radial dot-matrix gauge (Canvas2D) showing cache hit ratio or token budget.
   * **Live Diff / Settings Card:** Shows modified file paths and current model/mode configuration (`thinking: high`, `mcp: connected`).
4. **Bottom Dock (`165px` height):**
   * **Left (40%):** Streaming monospace `RUN LOG` with color-coded tags (`THOUGHT`, `TOOL`, `DIFF`, `GATE`).
   * **Center (35%):** `DISPATCH` horizontal segmented progress bars showing active tool/worker load in `--cyan-cryo` and `--violet-neon`.
   * **Right (25%):** Interactive command prompt bar (`> send prompt to agy...`) with `Enter` to submit and `Esc` to interrupt.

---

## 5. Three.js Reactive Core Specification

The centerpiece is a custom GPU-accelerated particle filament system built with **Three.js** (`WebGLRenderer` with `antialias: false` + `EffectComposer`).

### Geometry & Shader
* **Particle Count:** `35,000` points in a single `THREE.BufferGeometry` with custom attributes: `aScale`, `aRandom`, `aBranchId` (0.0 to 1.0), and `aSpeed`.
* **Motion Math (Vertex Shader):**
  * Particles flow along a vertical/radial **3D Simplex / Curl Noise field** radiating from a central bright spine (creating organic fiber-optic tendrils).
  * `gl_PointSize` scales with perspective depth and `uPulse`.
* **Rendering (Fragment Shader):**
  * Soft radial falloff (`smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5))`) so particles render as glowing energy motes, never hard squares.
  * `blending: THREE.AdditiveBlending`, `depthWrite: false`, `transparent: true`.
* **Post-Processing:**
  * `RenderPass` → `UnrealBloomPass` (`strength: 1.15`, `radius: 0.45`, `threshold: 0.22`) → subtle vignette/chromatic aberration pass.

### Uniform State Machine (Damped `lerp` at 60 FPS)
Never snap shader uniforms abruptly; smoothly interpolate (`delta * 3.0`) based on live `agy acp` state:

| Agent State | `uColorA` (Core) | `uColorB` (Filaments) | `uSpeed` | `uTurbulence` | `uBloomStrength` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `IDLE` | `#7C3AED` (Violet) | `#2E1065` (Deep Violet) | `0.18` | `0.35` | `0.85` |
| `THINKING` | `#F5F3FF` (White-Violet) | `#EC4899` (Magenta) | `0.75` | `1.15` | `1.35` |
| `TOOL_ACTIVE` | `#22D3EE` (Cryo Cyan) | `#7C3AED` (Violet) | `0.95` | `0.80` | `1.25` |
| `APPROVAL_GATE` | `#F59E0B` (Solar Amber) | `#EC4899` (Magenta) | `0.30` | `1.45` (pulsing) | `1.50` |
| `ERROR` | `#F43F5E` (Crimson) | `#2E1065` (Deep Violet) | `0.10` | `1.80` | `1.10` |

---

## 6. ACP Event-to-HUD Wiring (`agy acp`)

Map incoming JSON-RPC `session/update` and `session/request_permission` events directly into a Zustand store (`useHudStore`):

* `agent_thought_chunk` → Set state to `THINKING`; append tokens to the active step's thought buffer; bump top-bar histogram tick.
* `tool_call` → Set state to `TOOL_ACTIVE`; inject a `--cyan-cryo` worker row into the Left Rail & Bottom Dispatch panel; trigger a brief `uPulse = 1.0` shockwave in the shader.
* `tool_call_update` (completed) → Mark worker `DONE`; log elapsed ms; update diff list in Right Rail.
* `session/request_permission` → Set state to `APPROVAL_GATE`; render the amber approval card with exact command/diff preview; wire Approve/Reject buttons to `replyToAgent(id, result)`.
* `agent_message_chunk` → Stream formatted response into the Output drawer; smoothly decay shader state back to `IDLE`.

---

## 7. Phased Build Order for `agy` CLI

Execute in three sequential passes to preserve visual quality:
1. **Phase 1 — Core Shell & Demo Engine:** Scaffold Vite + React + TypeScript + Zustand + `AgyBridge` (`agy acp` stdio wrapper) plus a **Demo Replay Mode** button that cycles realistic fake ACP events (`IDLE` → `THINKING` → `TOOL_ACTIVE` → `APPROVAL_GATE`) for instant visual testing.
2. **Phase 2 — Three.js Shader Core:** Implement the full-bleed `ShaderMaterial` curl-noise particle canvas, `UnrealBloomPass`, mouse parallax camera drift, and smooth uniform lerping tied to `useHudStore`.
3. **Phase 3 — Telemetry HUD Grid:** Build the 5-module top bar with Canvas2D histograms, Left/Right rails with hairline corner ticks, radial dot-matrix gauges, and Bottom Dock log stream + prompt bar.
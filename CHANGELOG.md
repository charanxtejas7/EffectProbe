# Changelog

All notable changes to the EffectProbe platform are documented in this file.

## [2.0.0] - 2026-11-23

### Added
- **Precision Lab Dashboard Architecture (`dashboard/`):**
  - Left navigation rail with 5 primary modes: `#probe`, `#results`, `#compare`, `#replay`, `#export`.
  - Right inspector drawer displaying contract details, drift alerts, transparent risk score calculation, and inline argument editor.
  - Dedicated Command Palette (`⌘K` / `Ctrl+K`) for rapid keyboard navigation across tools, views, and actions.
  - Local drag-and-drop file import supporting `report.json` with schema validation.
- **Three.js "Tool Constellation" (`dashboard/components/constellation.js`):**
  - 3D spatial visualization of tools as nodes with conflict-scaled laser edges and self-conflict torus rings.
  - Orbital drag, mouse wheel zoom, camera focus on double-click, and click inspection.
  - Smooth toggle between 3D Constellation and 2D Matrix view with automatic fallback for `prefers-reduced-motion` or WebGL unavailablity.
  - Vendored local Three.js ES module (`dashboard/vendor/three.module.js`) with zero external runtime CDN dependencies.
- **2D Commutativity Matrix (`dashboard/components/matrix.js`):**
  - Perceptually uniform OKLCH monotonic lightness ramp for conflict rate representation.
  - Color-blind safe palette toggle (Viridis Blue-Yellow).
- **Live Probe Runner & Streaming Engine (`dashboard/components/probe-runner.js`):**
  - Multi-source selector (Built-in Demo, MCP Stdio Server, Python Tools File).
  - Server-Sent Events (SSE) streaming progress (`/api/run/stream`) with real-time pair illumination.
  - Cancellation control invoking `/api/cancel`.
- **Interleaving Replay Sandbox (`dashboard/components/replay.js`):**
  - Drag-and-drop timeline reordering of call permutations with live state diffing via `/api/try`.
- **Run History & Regression Diffing (`dashboard/components/compare.js`):**
  - Historical run persistence via `/api/history`.
  - Baseline vs Candidate regression comparison highlighting newly conflicting pairs and contract drift.
- **Maximal Safe Concurrency Simulator (`dashboard/components/simulator.js`):**
  - Graph clique partitioning into optimal parallel execution batches.
  - "What-If" interactive batch tester to verify mutual tool safety.
- **Contract Export Studio (`dashboard/components/export.js`):**
  - One-click export for verified contract JSON, Markdown reports, CLI CI commands, and GitHub Actions workflows.
- **Backend Enhancements (`effectprobe.py`):**
  - `POST /api/cancel`: Cancels in-progress permutation runs without blocking.
  - `GET /api/run/stream`: Server-Sent Events endpoint streaming real-time per-tool and per-pair progress.
  - `GET /api/history` and `POST /api/history`: Manages persistent run history in `history.json`.
  - Unit test suite (`tests/test_api_extensions.py`) verifying cancellation, progress callbacks, and history persistence.

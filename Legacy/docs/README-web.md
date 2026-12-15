# Verdant Web Application

This is the Vite + React + TypeScript web client for Verdant. It uses Babylon.js for the farm world, CodeMirror 6 for the programming workspace, and Pyodide in a Web Worker for real Python execution.

## Run locally

From the repository root:

```bash
python main.py install
python main.py
```

Requirements: Node.js 22+ and pnpm 10. Open the Vite URL printed by the development server (normally http://localhost:5173).

## Current implementation

- **Farm world:** Babylon.js 8 scene with a 4×4 grid derived from Game Core farm bounds, camera interaction, drone rendering, ground surfaces and placeholder meshes for simulated entities.
- **Workspace:** React/DOM workspace with multiple CodeMirror 6 Python editor windows and independent workspace navigation.
- **Runtime:** Pyodide 314.0.8 in a module Web Worker; runtime preload, Run/Stop/Step and Game API bridge.
- **Game Core:** Game API registry, drone state, farm simulation, inventory and research state.
- **Sandbox:** all research nodes and a large test inventory are enabled temporarily.

## Important limitations

- Entity meshes are placeholders, not finished 3D assets or growth animations.
- The default crop-tour script is a manual demo and needs browser smoke verification.
- There is no lesson/mission system, Fairy tutor, account/backend/persistence, server-authoritative result validation or leaderboard yet.
- Automated test files and the E2E workflow were removed in the sandbox changes; this package currently has no test script.
- Pyodide requires cross-origin isolation. Configure COOP/COEP headers for the selected hosting platform; see [Python Runtime](../../docs/PYTHON_RUNTIME.md).

For the project-level implementation status and gap analysis, see [README](../../README.md) and [Project Status & Gap Analysis](../../docs/PROJECT-STATUS-AND-GAP-ANALYSIS.md).

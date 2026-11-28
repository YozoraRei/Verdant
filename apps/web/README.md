# Verdant Web

Initial Next.js + Babylon.js application shell.

## Run locally

```bash
cd apps/web
npm install
npm run dev
```

Open http://localhost:3000.

## Current scope

- Layer 0: Babylon.js scene with a 2x2 grid of soil plots and one box-built hovering drone.
- Layer 1: empty placeholder reserved for CodeMirror 6.
- Layer 2: empty placeholder reserved for HUD and game controls.

The renderer is presentation-only. It does not own farm rules, player state, or game simulation logic.

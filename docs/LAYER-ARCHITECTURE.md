# Verdant — Layer Architecture

## Purpose

The game screen separates the 3D farm renderer from the DOM-based programming workspace. The workspace has its own coordinate system and window manager; code windows must not be anchored to farm tiles or Babylon camera projection.

## Layer 0 — Farm World

**Status:** implemented visual baseline.

- React component: `apps/web/src/components/FarmScene.tsx`
- Rendering: Babylon.js 8
- Scene: 2×2 plots, coordinate labels, drone placeholder, lighting, shadows
- Camera: Z-up perspective `FreeCamera`
- Input: canvas pointer drag pans the farm camera; wheel zoom changes camera distance

Layer 0 owns the Babylon engine, scene, camera, canvas input handlers, render loop, and cleanup. It does not own editor window positions or workspace navigation.

**Scope boundary:** no farm action engine, crops, command interpreter, Python runtime, missions, or scoring is implemented here.

## Layer 1 — Code Workspace

**Status:** workspace-first UI implementation.

- React component composition: `apps/web/src/App.tsx`
- Window component: `apps/web/src/components/CodeEditorWindow.tsx`
- Styling: `apps/web/src/styles/globals.css`
- Workspace pan and zoom are independent from the Babylon farm camera.
- Window positions and sizes are stored in workspace coordinates.
- Multiple Python files can be opened simultaneously.
- Windows support title-bar dragging, eight resize handles, focus ordering, minimize, close, and filename editing.
- Workspace navigation is always active and follows the same pointer-drag and wheel gestures as the Babylon farm camera.
- Dragging empty space pans the farm and all editor windows together; wheel zoom scales the farm camera and workspace together.
- The workspace toolbar is removed. Use Ctrl+N / Cmd+N to create a new Python file.
- The editor uses a native textarea with a lightweight syntax-color layer and Tab indentation.

### Runtime boundary

Run and Step controls are deliberately disabled and explain why: no Python runtime is connected. This layer contains no code execution, worker, game command, or game-engine logic.

## Layer 2 and later

Python execution, game simulation, mission validation, persistence, Fairy, and server verification remain separate future layers. Their interfaces must be documented before implementation and must not leak Babylon objects into the game domain.

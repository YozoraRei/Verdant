# Verdant — Layer Architecture

## Purpose

The game screen is developed in layers so the 3D world, editor UI, and later gameplay systems remain independently testable. This document records the boundary between the current Layer 0 baseline and the next Layer 1 feature.

## Layer 0 — Farm World

**Status:** implemented visual baseline.

- React component: `apps/web/src/components/FarmScene.tsx`
- Rendering: Babylon.js 8
- Scene: 2×2 plots, coordinate labels, drone placeholder, lighting, shadows
- Camera: Z-up perspective `FreeCamera`
- Input: canvas pointer drag pans the camera target; wheel zoom changes camera distance

Layer 0 owns the Babylon engine, scene, camera, canvas input handlers, render loop, and cleanup. On the Layer 1 feature branch, `FarmScene` additionally exposes a narrow typed `CameraBridge` callback for world projection, ground-plane inverse projection, and camera-change subscriptions.

**Scope boundary:** no farm action engine, crops, command interpreter, Python runtime, missions, or scoring is implemented here.

## Layer 1 — Code Editor Window

**Status:** first implementation committed on `feat/layer-1-code-editor-window`; camera bridge and editor window are now present. Browser verification remains outstanding.

Layer 1 is React/DOM rendered above the canvas. The overlay is not a Babylon mesh.

### Pointer-event policy

- Overlay root: `pointer-events: none`.
- Editor window, title bar, editor body, and resize handles: `pointer-events: auto`.
- Blank overlay space must remain transparent to pointer interaction so Layer 0 canvas drag/zoom continues to work.
- Interactive editor surfaces must stop their pointer gestures from being interpreted as canvas camera gestures.

### Coordinate model

The editor's persisted position is a world-space anchor, not a viewport coordinate.

1. Keep an anchor point in the farm world, initially on the ground plane.
2. Project that point through the active Babylon camera into render/canvas coordinates.
3. Convert canvas-local coordinates to DOM overlay coordinates using the canvas bounding rectangle and CSS scaling.
4. Recompute after camera pan, zoom, resize, and relevant viewport changes.
5. On drag, create a Babylon picking ray from the pointer and intersect the configured anchor plane. Store that world-space intersection as the new anchor.

This ensures that panning and zooming the camera move the editor with the world. The editor may move partly or completely outside the visible viewport; do not clamp it to the viewport.

### Camera bridge requirement

The camera and mutable target remain local to `FarmScene`'s effect. Layer 1 now exposes a minimal typed `CameraBridge` contract:
- `projectWorld(point)` maps a world point to canvas-local CSS coordinates;
- `screenToWorldOnGround(x, y)` inverse-projects a canvas-local point onto the Z=0 plane;
- `subscribe(listener)` notifies DOM UI after camera pan, zoom, and viewport resize.

Do not create a second camera state in React. Do not rewrite Layer 0 pan/zoom behavior merely to implement the overlay. The exact adapter shape is an implementation decision for Layer 1.

### Window requirements

- Header: Stop and Pause/Run orange controls; tab label `f1`; Minimize and Close controls. Presentation only.
- Body: editable Python sample, monospace font, dark background, lightweight token-based syntax coloring.
- Drag: title-bar pointer drag changes the world-space anchor.
- Resize: all eight edge/corner handles, bounded to 320–760px wide and 180–640px high.
- No code execution, worker, game command, or game-engine logic in this layer.

## Layer 2 and later

Runtime, game simulation, mission validation, persistence, Fairy, and server verification are separate future layers. Their interfaces must be documented before implementation and must not leak Babylon objects into the game domain.

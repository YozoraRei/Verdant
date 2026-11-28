"use client";

import { useEffect, useRef } from "react";
import {
  Camera, Color3, Color4, DirectionalLight, Engine, FreeCamera,
  HemisphericLight, Mesh, MeshBuilder, Plane, Scene, ShadowGenerator,
  StandardMaterial, Vector3,
} from "@babylonjs/core";

type FarmSceneProps = { className?: string };

const TILE_SIZE = 1.92;
const TILE_PITCH = 2;
const GRID_SIZE = 2;

function material(scene: Scene, name: string, hex: string) {
  const result = new StandardMaterial(name, scene);
  result.diffuseColor = Color3.FromHexString(hex);
  result.specularColor = new Color3(0.08, 0.08, 0.08);
  return result;
}

function box(
  scene: Scene,
  name: string,
  dimensions: { width: number; height: number; depth: number },
  position: Vector3,
  surface: StandardMaterial,
): Mesh {
  const mesh = MeshBuilder.CreateBox(name, dimensions, scene);
  mesh.position.copyFrom(position);
  mesh.material = surface;
  return mesh;
}

function buildFarm(scene: Scene, shadows: ShadowGenerator) {
  const rim = material(scene, "plot-rim", "#526b59");
  const soilA = material(scene, "soil-a", "#876b50");
  const soilB = material(scene, "soil-b", "#96785a");
  const droneMaterial = material(scene, "drone-body", "#4d8580");

  // Grid coordinates are [x, y], with [0, 0] at the bottom-left plot.
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      const id = `plot-${x}-${y}`;
      const centerX = x * TILE_PITCH + TILE_PITCH / 2;
      const centerY = y * TILE_PITCH + TILE_PITCH / 2;

      const border = box(
        scene, `${id}-rim`,
        { width: TILE_SIZE, height: TILE_SIZE, depth: 0.22 },
        new Vector3(centerX, centerY, 0.11), rim,
      );
      border.receiveShadows = true;

      const bed = box(
        scene, `${id}-soil`,
        { width: 1.78, height: 1.78, depth: 0.12 },
        new Vector3(centerX, centerY, 0.26),
        (x + y) % 2 === 0 ? soilA : soilB,
      );
      bed.receiveShadows = true;
    }
  }

  // One simple box drone hovering above the first tile [0, 0].
  const drone = box(
    scene,
    "drone",
    { width: 0.58, height: 0.58, depth: 0.2 },
    new Vector3(TILE_PITCH / 2, TILE_PITCH / 2, 1.35),
    droneMaterial,
  );
  shadows.addShadowCaster(drone);
}

function buildAxisDebug(scene: Scene) {
  const origin = Vector3.Zero();
  const axisLength = 1.05;
  const xAxis = MeshBuilder.CreateLines("debug-axis-x", {
    points: [origin, new Vector3(axisLength, 0, 0)],
  }, scene);
  xAxis.color = new Color3(0.9, 0.2, 0.18);

  const yAxis = MeshBuilder.CreateLines("debug-axis-y", {
    points: [origin, new Vector3(0, axisLength, 0)],
  }, scene);
  yAxis.color = new Color3(0.15, 0.72, 0.32);

  // Z points toward the camera in this top-down view; its blue endpoint is
  // marked with a small box so the vertical axis remains visible on screen.
  const zAxis = MeshBuilder.CreateLines("debug-axis-z", {
    points: [origin, new Vector3(0, 0, axisLength)],
  }, scene);
  zAxis.color = new Color3(0.2, 0.42, 0.95);

  const markerMaterial = material(scene, "debug-axis-z-marker", "#336be8");
  box(scene, "debug-axis-z-tip", { width: 0.12, height: 0.12, depth: 0.12 },
    new Vector3(0, 0, axisLength), markerMaterial);

  return [xAxis, yAxis, zAxis];
}

export default function FarmScene({ className }: FarmSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const debugRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new Engine(canvas, true, {
      stencil: true, preserveDrawingBuffer: false, adaptToDeviceRatio: true,
    });
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.68, 0.75, 0.72, 1);

    // Orthographic top-down camera: world X runs right, world Y runs up,
    // and world Z is height. No camera rotation or zoom controls are attached.
    const target = new Vector3(TILE_PITCH, TILE_PITCH, 0);
    const camera = new FreeCamera(
      "farm-camera",
      new Vector3(target.x, target.y, 12),
      scene,
    );
    camera.upVector = Vector3.Up();
    camera.setTarget(target);
    camera.mode = Camera.ORTHOGRAPHIC_CAMERA;

    const updateCameraBounds = () => {
      const aspect = engine.getRenderWidth() / Math.max(engine.getRenderHeight(), 1);
      const viewHeight = 6.8;
      camera.orthoTop = viewHeight / 2;
      camera.orthoBottom = -viewHeight / 2;
      camera.orthoRight = (viewHeight * aspect) / 2;
      camera.orthoLeft = -(viewHeight * aspect) / 2;
    };
    updateCameraBounds();

    // Drag pans only in the XY ground plane; camera orientation stays fixed.
    let dragPointerId: number | null = null;
    let previousX = 0;
    let previousY = 0;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragPointerId = event.pointerId;
      previousX = event.clientX;
      previousY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const pixelRatioX = engine.getRenderWidth() / Math.max(rect.width, 1);
      const pixelRatioY = engine.getRenderHeight() / Math.max(rect.height, 1);
      const pickX = (event.clientX - rect.left) * pixelRatioX;
      const pickY = (event.clientY - rect.top) * pixelRatioY;
      const ray = scene.createPickingRay(pickX, pickY, null, camera);
      const hitDistance = ray.intersectsPlane(new Plane(0, 0, 1, 0));

      if (hitDistance !== null && debugRef.current) {
        const point = ray.origin.add(ray.direction.scale(hitDistance));
        const tileX = Math.floor(point.x / TILE_PITCH);
        const tileY = Math.floor(point.y / TILE_PITCH);
        const insideGrid =
          tileX >= 0 && tileX < GRID_SIZE &&
          tileY >= 0 && tileY < GRID_SIZE;
        const localX = point.x - tileX * TILE_PITCH;
        const localY = point.y - tileY * TILE_PITCH;
        const insideTile =
          insideGrid &&
          localX >= (TILE_PITCH - TILE_SIZE) / 2 &&
          localX <= (TILE_PITCH + TILE_SIZE) / 2 &&
          localY >= (TILE_PITCH - TILE_SIZE) / 2 &&
          localY <= (TILE_PITCH + TILE_SIZE) / 2;

        debugRef.current.textContent = [
          `World: X ${point.x.toFixed(2)}  Y ${point.y.toFixed(2)}  Z 0.00`,
          insideTile ? `Tile: [${tileX}, ${tileY}]` : "Tile: outside plot",
        ].join("\\n");
      }

      if (dragPointerId !== event.pointerId) return;
      const deltaX = event.clientX - previousX;
      const deltaY = event.clientY - previousY;
      previousX = event.clientX;
      previousY = event.clientY;

      const viewHeight = camera.orthoTop! - camera.orthoBottom!;
      const worldUnitsPerPixel = viewHeight / Math.max(canvas.clientHeight, 1);
      target.x -= deltaX * worldUnitsPerPixel;
      target.y += deltaY * worldUnitsPerPixel;
      camera.position.x = target.x;
      camera.position.y = target.y;
      camera.setTarget(target);
    };

    const stopDragging = (event: PointerEvent) => {
      if (dragPointerId !== event.pointerId) return;
      dragPointerId = null;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    };

    const preventWheelZoom = (event: WheelEvent) => event.preventDefault();

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("wheel", preventWheelZoom, { passive: false });

    const ambient = new HemisphericLight(
      "ambient-light", new Vector3(0, 0, 1), scene,
    );
    ambient.intensity = 0.82;
    ambient.diffuse = new Color3(0.9, 0.94, 0.9);
    ambient.groundColor = new Color3(0.38, 0.43, 0.4);

    const sun = new DirectionalLight(
      "sun-light", new Vector3(-0.6, -0.7, -1), scene,
    );
    sun.position = new Vector3(5, 6, 8);
    sun.intensity = 1.05;

    const shadowGenerator = new ShadowGenerator(1024, sun);
    shadowGenerator.useBlurExponentialShadowMap = true;
    shadowGenerator.blurKernel = 16;

    buildFarm(scene, shadowGenerator);
    buildAxisDebug(scene);

    engine.runRenderLoop(() => scene.render());
    const onResize = () => {
      engine.resize();
      updateCameraBounds();
    };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", stopDragging);
      canvas.removeEventListener("pointercancel", stopDragging);
      canvas.removeEventListener("wheel", preventWheelZoom);
      scene.dispose();
      engine.dispose();
    };
  }, []);

  return (
    <div className={["farm-scene", className].filter(Boolean).join(" ")}>
      <canvas ref={canvasRef} className="farm-scene__canvas"
        aria-label="Top-down XY farm grid with one box drone" />
      <div ref={debugRef} className="farm-scene__debug" aria-live="polite">
        World: X 0.00  Y 0.00  Z 0.00{"\n"}Tile: [0, 0]
      </div>
    </div>
  );
}

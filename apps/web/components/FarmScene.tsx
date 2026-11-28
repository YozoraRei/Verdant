"use client";

import { useEffect, useRef } from "react";
import {
  ArcRotateCamera, Color3, Color4, DirectionalLight, Engine,
  HemisphericLight, Mesh, MeshBuilder, Scene, ShadowGenerator,
  StandardMaterial, Vector3,
} from "@babylonjs/core";

type FarmSceneProps = { className?: string };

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

  // Exactly four plots in a 2x2 grid, with a narrow gap and contrasting rim.
  [-1, 1].forEach((x, column) => {
    [-1, 1].forEach((z, row) => {
      const id = `plot-${row}-${column}`;
      const border = box(scene, `${id}-rim`,
        { width: 1.92, height: 0.22, depth: 1.92 },
        new Vector3(x, 0.11, z), rim);
      border.receiveShadows = true;

      const bed = box(scene, `${id}-soil`,
        { width: 1.78, height: 0.12, depth: 1.78 },
        new Vector3(x, 0.26, z), (row + column) % 2 === 0 ? soilA : soilB);
      bed.receiveShadows = true;
    });
  });

  // A single box drone stays above the front-left plot.
  const drone = box(
    scene,
    "drone",
    { width: 0.58, height: 0.2, depth: 0.58 },
    new Vector3(-1, 2.15, -1),
    droneMaterial,
  );
  shadows.addShadowCaster(drone);
}

export default function FarmScene({ className }: FarmSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new Engine(canvas, true, {
      stencil: true, preserveDrawingBuffer: false, adaptToDeviceRatio: true,
    });
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.68, 0.75, 0.72, 1);

    // Fixed angled view: camera rotation and zoom are not user-controllable.
    const camera = new ArcRotateCamera(
      "farm-camera", -Math.PI / 4, Math.PI / 3.2, 8.8,
      new Vector3(0, 0.55, 0), scene,
    );
    camera.lowerAlphaLimit = camera.alpha;
    camera.upperAlphaLimit = camera.alpha;
    camera.lowerBetaLimit = camera.beta;
    camera.upperBetaLimit = camera.beta;
    camera.lowerRadiusLimit = camera.radius;
    camera.upperRadiusLimit = camera.radius;
    camera.detachControl();

    // Left-button drag pans across the ground plane without changing camera angle.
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
      if (dragPointerId !== event.pointerId) return;

      const deltaX = event.clientX - previousX;
      const deltaY = event.clientY - previousY;
      previousX = event.clientX;
      previousY = event.clientY;

      const right = camera.getDirection(Vector3.Right());
      right.y = 0;
      right.normalize();

      const forward = camera.getDirection(Vector3.Forward());
      forward.y = 0;
      forward.normalize();

      const worldUnitsPerPixel = (camera.radius / canvas.clientHeight) * 1.35;
      camera.target.addInPlace(right.scale(-deltaX * worldUnitsPerPixel));
      camera.target.addInPlace(forward.scale(-deltaY * worldUnitsPerPixel));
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

    const ambient = new HemisphericLight("ambient-light", Vector3.Up(), scene);
    ambient.intensity = 0.78;
    ambient.diffuse = new Color3(0.9, 0.94, 0.9);
    ambient.groundColor = new Color3(0.38, 0.43, 0.4);

    const sun = new DirectionalLight(
      "sun-light", new Vector3(-0.6, -1, 0.45), scene,
    );
    sun.position = new Vector3(5, 8, -5);
    sun.intensity = 1.05;

    const shadowGenerator = new ShadowGenerator(1024, sun);
    shadowGenerator.useBlurExponentialShadowMap = true;
    shadowGenerator.blurKernel = 16;

    buildFarm(scene, shadowGenerator);

    engine.runRenderLoop(() => scene.render());
    const onResize = () => engine.resize();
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
        aria-label="3D farm with four soil plots and one hovering box drone" />
    </div>
  );
}

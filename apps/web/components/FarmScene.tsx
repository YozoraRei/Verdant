"use client";

import { useEffect, useRef } from "react";
import {
  ArcRotateCamera, Color3, Color4, DirectionalLight, Engine,
  HemisphericLight, Mesh, MeshBuilder, Scene, ShadowGenerator,
  StandardMaterial, TransformNode, Vector3,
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
  const body = material(scene, "drone-body", "#d8e1dc");
  const accent = material(scene, "drone-accent", "#4d8580");
  const motor = material(scene, "drone-motor", "#354b4a");
  const propeller = material(scene, "drone-propeller", "#273b3b");

  // Exactly four adjacent plots; the narrow rim and gap separate each cell.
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

  // The drone root is only a transform; every visible drone part is a box.
  const drone = new TransformNode("drone-root", scene);
  drone.position = new Vector3(0, 2.15, 0);

  const attach = (part: Mesh) => {
    part.parent = drone;
    shadows.addShadowCaster(part, true);
  };

  attach(box(scene, "drone-main-body",
    { width: 0.62, height: 0.2, depth: 0.62 }, Vector3.Zero(), body));
  attach(box(scene, "drone-front-panel",
    { width: 0.28, height: 0.08, depth: 0.16 },
    new Vector3(0, 0.12, -0.25), accent));
  attach(box(scene, "drone-arm-x",
    { width: 1.9, height: 0.1, depth: 0.13 }, Vector3.Zero(), accent));
  attach(box(scene, "drone-arm-z",
    { width: 0.13, height: 0.1, depth: 1.9 }, Vector3.Zero(), accent));

  const motors = [
    new Vector3(-0.82, 0.04, -0.82), new Vector3(0.82, 0.04, -0.82),
    new Vector3(-0.82, 0.04, 0.82), new Vector3(0.82, 0.04, 0.82),
  ];

  motors.forEach((offset, index) => {
    attach(box(scene, `drone-motor-${index + 1}`,
      { width: 0.22, height: 0.16, depth: 0.22 }, offset.clone(), motor));
    attach(box(scene, `drone-propeller-${index + 1}`,
      { width: 0.72, height: 0.035, depth: 0.12 },
      offset.add(new Vector3(0, 0.12, 0)), propeller));
  });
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

    const camera = new ArcRotateCamera(
      "farm-camera", -Math.PI / 4, Math.PI / 3.2, 8.8,
      new Vector3(0, 0.55, 0), scene,
    );
    camera.lowerRadiusLimit = 6;
    camera.upperRadiusLimit = 13;
    camera.lowerBetaLimit = 0.55;
    camera.upperBetaLimit = 1.35;
    camera.wheelDeltaPercentage = 0.01;
    camera.panningSensibility = 0;
    camera.attachControl(canvas, true);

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
      scene.dispose();
      engine.dispose();
    };
  }, []);

  return (
    <div className={["farm-scene", className].filter(Boolean).join(" ")}>
      <canvas ref={canvasRef} className="farm-scene__canvas"
        aria-label="3D farm with four soil plots and one hovering drone" />
    </div>
  );
}

import { useEffect, useRef } from "react";
import {
  Camera, Color3, Color4, DirectionalLight, DynamicTexture, Engine,
  FreeCamera, HemisphericLight, Matrix, Mesh, MeshBuilder, Plane, type Ray, Scene, ShadowGenerator,
  StandardMaterial, Vector3,
} from "@babylonjs/core";

export type WorldPoint = readonly [number, number, number];
export type ScreenPoint = { x: number; y: number; visible: boolean };
export type CameraBridge = {
  projectWorld(point: WorldPoint): ScreenPoint | null;
  screenToWorldOnGround(x: number, y: number): WorldPoint | null;
  subscribe(listener: () => void): () => void;
};
type FarmSceneProps = { className?: string; onCameraBridge?: (bridge: CameraBridge | null) => void; onScenePan?: (deltaX: number, deltaY: number) => void; onSceneZoom?: (factor: number, clientX: number, clientY: number) => void };

const TILE_SIZE = 1.92;
const TILE_PITCH = 2;
const GRID_SIZE = 2;
const CAMERA_ELEVATION = (60 * Math.PI) / 180;
const CAMERA_DISTANCE = 12;
const MIN_CAMERA_DISTANCE = 6;
const MAX_CAMERA_DISTANCE = 24;
const CAMERA_FOV = 0.8;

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

function addPlotLabel(scene: Scene, x: number, y: number) {
  const texture = new DynamicTexture(
    `plot-label-texture-${x}-${y}`,
    { width: 256, height: 128 },
    scene,
    true,
  );
  texture.hasAlpha = true;
  const context = texture.getContext();
  context.clearRect(0, 0, 256, 128);
  context.font = "bold 54px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ffffff";
  context.shadowColor = "rgba(25, 35, 28, 0.85)";
  context.shadowBlur = 8;
  context.fillText(`[${x},${y}]`, 128, 64);
  texture.update();

  const labelMaterial = new StandardMaterial(
    `plot-label-material-${x}-${y}`,
    scene,
  );
  labelMaterial.diffuseTexture = texture;
  labelMaterial.opacityTexture = texture;
  labelMaterial.emissiveColor = Color3.White();
  labelMaterial.disableLighting = true;
  labelMaterial.backFaceCulling = false;
  labelMaterial.useAlphaFromDiffuseTexture = true;

  const label = MeshBuilder.CreatePlane(
    `plot-label-${x}-${y}`,
    { width: 0.78, height: 0.39 },
    scene,
  );
  label.position = new Vector3(
    x * TILE_PITCH + TILE_PITCH / 2,
    y * TILE_PITCH + TILE_PITCH / 2,
    0.43,
  );
  label.billboardMode = Mesh.BILLBOARDMODE_ALL;
  label.material = labelMaterial;
  label.isPickable = false;
  label.renderingGroupId = 1;
}

function createSoilSurfaceMaterial(scene: Scene) {
  const texture = new DynamicTexture("soil-surface-texture", { width: 512, height: 512 }, scene, true);
  const context = texture.getContext();
  context.fillStyle = "#8d6834";
  context.fillRect(0, 0, 512, 512);

  // Fine, deterministic-looking earth grain and subtle cultivation furrows.
  let seed = 173;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1500; i += 1) {
    const shade = random() > 0.5 ? "rgba(58,38,17,0.12)" : "rgba(231,194,126,0.13)";
    context.fillStyle = shade;
    const size = 1 + random() * 3;
    context.fillRect(random() * 512, random() * 512, size, size);
  }
  context.strokeStyle = "rgba(72,48,21,0.16)";
  context.lineWidth = 3;
  for (let y = 54; y < 512; y += 104) {
    context.beginPath();
    context.moveTo(0, y);
    context.quadraticCurveTo(256, y - 7, 512, y + 2);
    context.stroke();
  }
  texture.update();

  const surface = new StandardMaterial("soil-surface-textured", scene);
  surface.diffuseTexture = texture;
  surface.specularColor = new Color3(0.035, 0.03, 0.02);
  return surface;
}

function addPebbles(scene: Scene, shadows: ShadowGenerator, tileId: string, centerX: number, centerY: number, stoneMaterials: StandardMaterial[]) {
  let seed = (centerX * 97 + centerY * 193 + 41) | 0;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const faces = [
    { x: -1, y: 0 }, // left
    { x: 1, y: 0 },  // right
    { x: 0, y: -1 }, // front
  ];

  faces.forEach((face, faceIndex) => {
    const count = 4 + Math.floor(random() * 3);
    for (let i = 0; i < count; i += 1) {
      const stone = MeshBuilder.CreatePolyhedron(
        `${tileId}-pebble-${faceIndex}-${i}`,
        { type: 1, size: 0.11 + random() * 0.07 },
        scene,
      );
      const along = (random() - 0.5) * 1.45;
      const z = -1.65 + random() * 1.35;
      stone.position.set(
        centerX + face.x * 0.965 + (face.x === 0 ? along : (random() - 0.5) * 0.07),
        centerY + face.y * 0.965 + (face.y === 0 ? along : (random() - 0.5) * 0.07),
        z,
      );
      stone.scaling.set(1.25 + random() * 0.7, 0.75 + random() * 0.45, 0.45 + random() * 0.35);
      stone.rotation.set(random() * 0.5, random() * 0.5, random() * Math.PI);
      stone.material = stoneMaterials[Math.floor(random() * stoneMaterials.length)];
      stone.receiveShadows = true;
      shadows.addShadowCaster(stone);
    }
  });
}

function buildFarm(scene: Scene, shadows: ShadowGenerator) {
  const grass = material(scene, "olive-grass-rim", "#7b8438");
  grass.specularColor = new Color3(0.025, 0.03, 0.012);
  const grassEdge = material(scene, "olive-grass-edge", "#575e24");
  const soilBodyA = material(scene, "warm-soil-body-a", "#a9763c");
  const soilBodyB = material(scene, "warm-soil-body-b", "#8f602b");
  const soilSurface = createSoilSurfaceMaterial(scene);
  const stoneMaterials = [
    material(scene, "stone-warm-light", "#a39987"),
    material(scene, "stone-warm-mid", "#8f8574"),
    material(scene, "stone-warm-dark", "#756c5e"),
  ];
  const droneMaterial = material(scene, "drone-body", "#4d8580");

  // A muted near-ground plane lets the distance fog dissolve the lower soil edges.
  const ground = MeshBuilder.CreateGround("mist-ground", { width: 240, height: 240 }, scene);
  ground.position.z = -2.08;
  ground.material = material(scene, "mist-ground-material", "#99aba8");
  ground.receiveShadows = true;

  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      const id = `plot-${x}-${y}`;
      const centerX = x * TILE_PITCH + TILE_PITCH / 2;
      const centerY = y * TILE_PITCH + TILE_PITCH / 2;

      // Deep, warm earth block; its lower edge fades into the fog.
      const body = box(
        scene, `${id}-earth-body`,
        { width: TILE_SIZE, height: TILE_SIZE, depth: 2.2 },
        new Vector3(centerX, centerY, -0.99),
        (x + y) % 2 === 0 ? soilBodyA : soilBodyB,
      );
      body.receiveShadows = true;

      // Dark, crisp edging beneath the olive grass lip.
      const edgeZ = 0.205;
      const strip = 0.12;
      const edgeParts = [
        { w: TILE_SIZE, h: strip, x: centerX, y: centerY - TILE_SIZE / 2 + strip / 2 },
        { w: TILE_SIZE, h: strip, x: centerX, y: centerY + TILE_SIZE / 2 - strip / 2 },
        { w: strip, h: TILE_SIZE - strip * 2, x: centerX - TILE_SIZE / 2 + strip / 2, y: centerY },
        { w: strip, h: TILE_SIZE - strip * 2, x: centerX + TILE_SIZE / 2 - strip / 2, y: centerY },
      ];
      edgeParts.forEach((part, index) => {
        const edge = box(
          scene, `${id}-grass-edge-${index}`,
          { width: part.w, height: part.h, depth: 0.14 },
          new Vector3(part.x, part.y, edgeZ),
          grassEdge,
        );
        edge.receiveShadows = true;
      });

      const grassTop = box(
        scene, `${id}-grass-rim`,
        { width: TILE_SIZE - 0.025, height: TILE_SIZE - 0.025, depth: 0.095 },
        new Vector3(centerX, centerY, 0.265),
        grass,
      );
      grassTop.receiveShadows = true;

      const bed = box(
        scene, `${id}-soil-surface`,
        { width: 1.68, height: 1.68, depth: 0.075 },
        new Vector3(centerX, centerY, 0.335),
        soilSurface,
      );
      bed.receiveShadows = true;

      addPebbles(scene, shadows, id, centerX, centerY, stoneMaterials);
      addPlotLabel(scene, x, y);
    }
  }

  const drone = box(
    scene,
    "drone",
    { width: TILE_SIZE * 0.8, height: TILE_SIZE * 0.8, depth: 0.2 },
    new Vector3(TILE_PITCH * 0.5, TILE_PITCH * 0.5, 1.35),
    droneMaterial,
  );
  shadows.addShadowCaster(drone);
}
export default function FarmScene({ className, onCameraBridge, onScenePan, onSceneZoom }: FarmSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onScenePanRef = useRef(onScenePan);
  const onSceneZoomRef = useRef(onSceneZoom);
  onScenePanRef.current = onScenePan;
  onSceneZoomRef.current = onSceneZoom;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new Engine(canvas, true, {
      stencil: true,
      preserveDrawingBuffer: false,
      adaptToDeviceRatio: true,
    });
    const scene = new Scene(engine);
    scene.clearColor = Color4.FromHexString("#788d9b");
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = Color3.FromHexString("#788d9b");
    scene.fogDensity = 0.038;

    // The center of plot [0,0] is the fixed world-space pivot for camera rotation.
    const cameraPivot = new Vector3(TILE_PITCH / 2, TILE_PITCH / 2, 0);
    const target = new Vector3(TILE_PITCH, TILE_PITCH, 0);
    const horizontalOffset = CAMERA_DISTANCE * Math.cos(CAMERA_ELEVATION);
    const verticalOffset = CAMERA_DISTANCE * Math.sin(CAMERA_ELEVATION);
    const cameraDirection = new Vector3(0, -horizontalOffset, verticalOffset).normalize();

    // Start at the view produced by three Ctrl+R quarter-turns (270 degrees).
    for (let turn = 0; turn < 3; turn += 1) {
      const offsetX = target.x - cameraPivot.x;
      const offsetY = target.y - cameraPivot.y;
      target.x = cameraPivot.x - offsetY;
      target.y = cameraPivot.y + offsetX;

      const directionX = cameraDirection.x;
      cameraDirection.x = -cameraDirection.y;
      cameraDirection.y = directionX;
    }

    let cameraDistance = CAMERA_DISTANCE;
    const camera = new FreeCamera(
      "farm-camera",
      target.add(cameraDirection.scale(cameraDistance)),
      scene,
    );
    camera.upVector = new Vector3(0, 0, 1);
    camera.setTarget(target);
    camera.mode = Camera.PERSPECTIVE_CAMERA;
    camera.fov = CAMERA_FOV;
    camera.minZ = 0.1;
    camera.maxZ = 100;

    const cameraListeners = new Set<() => void>();
    const cameraBridge: CameraBridge = {
      projectWorld: ([x, y, z]) => {
        scene.updateTransformMatrix(true);
        const projected = Vector3.Project(
          new Vector3(x, y, z), Matrix.Identity(), scene.getTransformMatrix(),
          camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()),
        );
        const rect = canvas.getBoundingClientRect();
        return {
          x: projected.x * rect.width / Math.max(engine.getRenderWidth(), 1),
          y: projected.y * rect.height / Math.max(engine.getRenderHeight(), 1),
          visible: projected.z >= 0 && projected.z <= 1,
        };
      },
      screenToWorldOnGround: (x, y) => {
        scene.updateTransformMatrix(true);
        const rect = canvas.getBoundingClientRect();
        const renderX = x * engine.getRenderWidth() / Math.max(rect.width, 1);
        const renderY = y * engine.getRenderHeight() / Math.max(rect.height, 1);
        const ray: Ray = scene.createPickingRay(renderX, renderY, Matrix.Identity(), camera, false);
        const distance = ray.intersectsPlane(new Plane(0, 0, 1, 0));
        if (distance === null || distance < 0) return null;
        const point = ray.origin.add(ray.direction.scale(distance));
        return [point.x, point.y, 0];
      },
      subscribe: (listener) => {
        cameraListeners.add(listener);
        return () => cameraListeners.delete(listener);
      },
    };
    const notifyCameraChanged = () => cameraListeners.forEach((listener) => listener());
    onCameraBridge?.(cameraBridge);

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

      const visibleHeight = 2 * cameraDistance * Math.tan(camera.fov / 2);
      const worldUnitsPerPixel = visibleHeight / Math.max(canvas.clientHeight, 1);
      const right = camera.getDirection(Vector3.Right());
      right.z = 0;
      right.normalize();
      const screenUp = camera.getDirection(Vector3.Up());
      screenUp.z = 0;
      screenUp.normalize();

      target.addInPlace(right.scale(-deltaX * worldUnitsPerPixel));
      target.addInPlace(screenUp.scale(deltaY * worldUnitsPerPixel));
      camera.position.copyFrom(target.add(cameraDirection.scale(cameraDistance)));
      camera.setTarget(target);
      notifyCameraChanged();
      onScenePanRef.current?.(deltaX, deltaY);
    };

    const stopDragging = (event: PointerEvent) => {
      if (dragPointerId !== event.pointerId) return;
      dragPointerId = null;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    };

    const onWheelZoom = (event: WheelEvent) => {
      event.preventDefault();
      const previousDistance = cameraDistance;
      const zoomFactor = Math.exp(event.deltaY * 0.001);
      cameraDistance = Math.min(
        MAX_CAMERA_DISTANCE,
        Math.max(MIN_CAMERA_DISTANCE, cameraDistance * zoomFactor),
      );
      camera.position.copyFrom(target.add(cameraDirection.scale(cameraDistance)));
      camera.setTarget(target);
      notifyCameraChanged();
      onSceneZoomRef.current?.(previousDistance / cameraDistance, event.clientX, event.clientY);
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("wheel", onWheelZoom, { passive: false });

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

    engine.runRenderLoop(() => scene.render());
    const onResize = () => { engine.resize(); notifyCameraChanged(); };
    window.addEventListener("resize", onResize);

    return () => {
      onCameraBridge?.(null);
      cameraListeners.clear();
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", stopDragging);
      canvas.removeEventListener("pointercancel", stopDragging);
      canvas.removeEventListener("wheel", onWheelZoom);
      scene.dispose();
      engine.dispose();
    };
  }, []);

  return (
    <div className={["farm-scene", className].filter(Boolean).join(" ")}>
      <canvas
        ref={canvasRef}
        className="farm-scene__canvas"
        aria-label="3D farm grid with plot coordinate labels and a centered drone"
      />
    </div>
  );
}

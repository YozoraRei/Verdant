import { useEffect, useRef } from "react";
import {
  Camera, Color3, Color4, DirectionalLight, DynamicTexture, Engine,
  FreeCamera, HemisphericLight, Matrix, Mesh, MeshBuilder, Plane, type Ray, Scene,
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

const TILE_SIZE = 2;
const TILE_PITCH = TILE_SIZE;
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

function addPebbles(
  scene: Scene,
  tileId: string,
  centerX: number,
  centerY: number,
  stoneMaterials: StandardMaterial[],
  exposedSides: { left: boolean; right: boolean; front: boolean; back: boolean },
) {
  let seed = (centerX * 97 + centerY * 193 + 41) | 0;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  const sides = [
    ...(exposedSides.left ? [{ name: "left", x: -1, y: 0 }] : []),
    ...(exposedSides.right ? [{ name: "right", x: 1, y: 0 }] : []),
    ...(exposedSides.front ? [{ name: "front", x: 0, y: -1 }] : []),
    ...(exposedSides.back ? [{ name: "back", x: 0, y: 1 }] : []),
  ];

  sides.forEach((side) => {
    const count = 1 + Math.floor(random() * 3);
    for (let i = 0; i < count; i += 1) {
      // Small cube stones attached to the vertical soil faces (5–10% of tile size).
      const size = TILE_SIZE * (0.05 + random() * 0.05);
      const half = size / 2;
      const along = (random() * 2 - 1) * (TILE_SIZE / 2 - half);
      const vertical = -TILE_SIZE + half + random() * (TILE_SIZE - size);
      const stone = MeshBuilder.CreateBox(
        `${tileId}-side-stone-${side.name}-${i}`,
        { width: size, height: size, depth: size },
        scene,
      );

      stone.position.set(
        centerX + (side.x * (TILE_SIZE / 2 - size * 0.3) + (side.x === 0 ? along : 0)),
        centerY + (side.y * (TILE_SIZE / 2 - size * 0.3) + (side.y === 0 ? along : 0)),
        vertical,
      );
      stone.material = stoneMaterials[Math.floor(random() * stoneMaterials.length)];
      // Stones are embedded in the soil and must not cast artifacts onto the grass.
      stone.receiveShadows = false;
    }
  });
}
function buildFarm(scene: Scene) {
  const grass = material(scene, "grass-top", "#7b8438");
  grass.specularColor = new Color3(0.025, 0.03, 0.012);
  const soilBody = material(scene, "warm-soil-body", "#a9763c");
  // Fade the exposed soil walls into the mist layer beneath the farm.
  const soilFadeTexture = new DynamicTexture(
    "soil-fade-texture",
    { width: 16, height: 512 },
    scene,
    false,
  );
  const soilFadeContext = soilFadeTexture.getContext();
  const soilFadeGradient = soilFadeContext.createLinearGradient(0, 0, 0, 512);
  soilFadeGradient.addColorStop(0, "#a9763c");
  soilFadeGradient.addColorStop(0.48, "#9c805d");
  soilFadeGradient.addColorStop(0.78, "#a0a9a2");
  soilFadeGradient.addColorStop(1, "#99aba8");
  soilFadeContext.fillStyle = soilFadeGradient;
  soilFadeContext.fillRect(0, 0, 16, 512);
  soilFadeTexture.update();
  soilBody.diffuseTexture = soilFadeTexture;
  soilBody.specularColor = new Color3(0.035, 0.035, 0.035);

  const mistGround = MeshBuilder.CreateGround(
    "mist-ground",
    { width: 240, height: 240 },
    scene,
  );
  mistGround.position.z = -8.08;
  const mistGroundMaterial = material(scene, "mist-ground-material", "#99aba8");
  mistGroundMaterial.disableLighting = true;
  mistGround.material = mistGroundMaterial;
  mistGround.isPickable = false;

  const stoneMaterials = [
    material(scene, "stone-warm-light", "#a39987"),
    material(scene, "stone-warm-mid", "#8f8574"),
    material(scene, "stone-warm-dark", "#756c5e"),
  ];
  const droneMaterial = material(scene, "drone-body", "#4d8580");

  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      const id = `plot-${x}-${y}`;
      const centerX = x * TILE_PITCH + TILE_PITCH / 2;
      const centerY = y * TILE_PITCH + TILE_PITCH / 2;

      // One solid soil block. Adjacent blocks meet edge-to-edge.
      const soil = box(
        scene,
        `${id}-soil-block`,
        { width: TILE_SIZE, height: TILE_SIZE, depth: 8 },
        new Vector3(centerX, centerY, -4),
        soilBody,
      );
      soil.receiveShadows = true;
      soil.isPickable = true;

      // Grass is a single top layer, 5% smaller on both horizontal axes.
      const grassThickness = 0.07;
      const grassTopZ = 0;
      const grassLayer = box(
        scene,
        `${id}-grass-top`,
        {
          width: TILE_SIZE * 0.95,
          height: TILE_SIZE * 0.95,
          depth: grassThickness,
        },
        new Vector3(centerX, centerY, grassTopZ + grassThickness / 2),
        grass,
      );
      // Keep the top grass clean; side stones are not intended to shadow this surface.
      grassLayer.receiveShadows = false;
      // Hover selection is intentionally based on the soil block, not the grass cap.
      grassLayer.isPickable = false;

      addPebbles(scene, id, centerX, centerY, stoneMaterials, {
        left: x === 0,
        right: x === GRID_SIZE - 1,
        front: y === 0,
        back: y === GRID_SIZE - 1,
      });
      addPlotLabel(scene, x, y);
    }
  }

  box(
    scene,
    "drone",
    { width: TILE_SIZE * 0.8, height: TILE_SIZE * 0.8, depth: 0.2 },
    new Vector3(TILE_PITCH * 0.5, TILE_PITCH * 0.5, 1.35),
    droneMaterial,
  );
  // The drone is decorative and does not cast a shadow.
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
    // The mist is a separate ground layer beneath the deep soil blocks,
    // not atmospheric fog applied to the whole scene.
    scene.clearColor = Color4.FromHexString("#99aba8");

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

    // A four-sided frame sits on the soil top, just outside the smaller grass cap.
    const hoverOutlineMaterial = new StandardMaterial("plot-hover-outline-material", scene);
    hoverOutlineMaterial.diffuseColor = Color3.FromHexString("#ffffff");
    hoverOutlineMaterial.emissiveColor = Color3.FromHexString("#ffffff");
    hoverOutlineMaterial.disableLighting = true;
    hoverOutlineMaterial.specularColor = Color3.Black();
    const outlineThickness = 0.035;
    const outlineDepth = 0.025;
    const outlineZ = outlineDepth / 2 + 0.006;
    const outlineParts = [
      MeshBuilder.CreateBox("plot-hover-outline-front", {
        width: TILE_SIZE, height: outlineThickness, depth: outlineDepth,
      }, scene),
      MeshBuilder.CreateBox("plot-hover-outline-back", {
        width: TILE_SIZE, height: outlineThickness, depth: outlineDepth,
      }, scene),
      MeshBuilder.CreateBox("plot-hover-outline-left", {
        width: outlineThickness, height: TILE_SIZE, depth: outlineDepth,
      }, scene),
      MeshBuilder.CreateBox("plot-hover-outline-right", {
        width: outlineThickness, height: TILE_SIZE, depth: outlineDepth,
      }, scene),
    ];
    outlineParts.forEach((part) => {
      part.material = hoverOutlineMaterial;
      part.isPickable = false;
      part.setEnabled(false);
    });
    const hidePlotOutline = () => outlineParts.forEach((part) => part.setEnabled(false));
    const showPlotOutline = (centerX: number, centerY: number) => {
      const half = TILE_SIZE / 2 - outlineThickness / 2;
      outlineParts[0].position.set(centerX, centerY - half, outlineZ);
      outlineParts[1].position.set(centerX, centerY + half, outlineZ);
      outlineParts[2].position.set(centerX - half, centerY, outlineZ);
      outlineParts[3].position.set(centerX + half, centerY, outlineZ);
      outlineParts.forEach((part) => part.setEnabled(true));
    };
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

    const onPointerHover = (event: PointerEvent) => {
      if (dragPointerId !== null) return;
      // Babylon's input manager already converts the pointer to render-space
      // coordinates (including hardware scaling and canvas offsets).
      const pick = scene.pick(
        scene.pointerX,
        scene.pointerY,
        (mesh) => mesh.name.endsWith("-soil-block"),
        false,
        camera,
      );
      if (!pick?.hit || !pick.pickedMesh) {
        hidePlotOutline();
        return;
      }
      const match = /^plot-(\d+)-(\d+)-soil-block$/.exec(pick.pickedMesh.name);
      if (!match) {
        hidePlotOutline();
        return;
      }
      const x = Number(match[1]);
      const y = Number(match[2]);
      showPlotOutline(x * TILE_PITCH + TILE_PITCH / 2, y * TILE_PITCH + TILE_PITCH / 2);
    };

    const onPointerLeave = () => {
      if (dragPointerId === null) hidePlotOutline();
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
      hidePlotOutline();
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
    canvas.addEventListener("pointermove", onPointerHover);
    canvas.addEventListener("pointerleave", onPointerLeave);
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

    buildFarm(scene);

    engine.runRenderLoop(() => scene.render());
    const onResize = () => { engine.resize(); notifyCameraChanged(); };
    window.addEventListener("resize", onResize);

    return () => {
      onCameraBridge?.(null);
      cameraListeners.clear();
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointermove", onPointerHover);
      canvas.removeEventListener("pointerleave", onPointerLeave);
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

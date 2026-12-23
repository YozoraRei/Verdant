import { yieldMultiplier } from "../game-core/farm/scarecrow.ts";
import { useEffect, useRef, useState } from "react";
import {
  type AbstractMesh, Camera, Color3, Color4, DirectionalLight, DynamicTexture, Engine, ShadowGenerator,
  FreeCamera, HemisphericLight, InstancedMesh, Matrix, Mesh, MeshBuilder, Plane, type Ray, Scene,
  StandardMaterial, type TransformNode, Vector3, VertexBuffer,
} from "@babylonjs/core";
import { createBabylonDroneRenderer, type DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import { DEFAULT_FARM_BOUNDS, type FarmSnapshot, type Position } from "../game-core/index.ts";
import type { DroneSnapshot } from "../game-core/drone/drone-manager.ts";
import type { FarmState } from "../game-core/farm/farm-state.ts";
import { resolveCropModel } from "../config/models.ts";
import { createModelLibrary } from "../adapters/model-library.ts";

// Verdant world coordinates: X/Y form the farm ground plane; +Z points down, -Z points up.
export type WorldPoint = readonly [number, number, number];
export type ScreenPoint = { x: number; y: number; visible: boolean };
export type CameraBridge = {
  projectWorld(point: WorldPoint): ScreenPoint | null;
  screenToWorldOnGround(x: number, y: number): WorldPoint | null;
  subscribe(listener: () => void): () => void;
};
type FarmSceneProps = { farm: FarmSnapshot; farmState: FarmState; drones: readonly DroneSnapshot[]; className?: string; onCameraBridge?: (bridge: CameraBridge | null) => void; onDroneRenderer?: (renderer: DroneRenderer | null) => void; onSceneReady?: (ready: boolean) => void; onScenePan?: (deltaX: number, deltaY: number) => void; onSceneZoom?: (factor: number, clientX: number, clientY: number) => void };

const TILE_SIZE = 1;
const TILE_PITCH = TILE_SIZE;
const SOIL_DEPTH = 5;
// The farm size comes from the game-core farm configuration (also used for boundary checks).
const GRID_WIDTH = DEFAULT_FARM_BOUNDS.width;
const GRID_HEIGHT = DEFAULT_FARM_BOUNDS.height;
const DRONE_Z = -1.35;
const CAMERA_ELEVATION = (115 * Math.PI) / 180;
const CAMERA_DISTANCE = 7;
const MIN_CAMERA_DISTANCE = 3.2;
const MAX_CAMERA_DISTANCE = 100;
const CAMERA_FOV = 0.8;
// Distance from a pumpkin's outer edge to its tile border (same for 1x1 and merged).
const PUMPKIN_MARGIN = 0.09;
// Thin line between the pieces of a merged pumpkin, on the tile borders. 0 = solid.
const PUMPKIN_SEAM = 0.008;
// Dinosaur body: one solid square-cut bar running through the tail tiles.
const DINO_BODY_WIDTH = 0.34;
const DINO_BODY_HEIGHT = 0.22;
// Logical tile [x, y] -> world X/Y of the tile center (Z is the drone's own height).
function tileCenter([x, y]: Position) {
  return { x: x * TILE_PITCH + TILE_PITCH / 2, y: y * TILE_PITCH + TILE_PITCH / 2 };
}

// Stable per-tile randomness: grass keeps the same layout whenever it is regrown.
function grassSeed(x: number, y: number) {
  let value = Math.imul(x + 1, 0x45d9f3b) ^ Math.imul(y + 1, 0x119de1f3);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) >>> 0;
}

function grassRandom(seed: number, salt: number) {
  let value = Math.imul(seed ^ Math.imul(salt + 1, 0x27d4eb2d), 0x165667b1);
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d);
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39);
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
}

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

function createDebugAxisLabel(scene: Scene, axis: string, color: string, position: Vector3) {
  const texture = new DynamicTexture(`debug-axis-label-${axis}`, { width: 128, height: 128 }, scene, true);
  texture.hasAlpha = true;
  const context = texture.getContext() as unknown as CanvasRenderingContext2D;
  context.clearRect(0, 0, 128, 128);
  context.font = "bold 76px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.shadowColor = "rgba(0, 0, 0, 0.65)";
  context.shadowBlur = 10;
  context.fillText(axis, 64, 64);
  texture.update();

  const labelMaterial = new StandardMaterial(`debug-axis-label-material-${axis}`, scene);
  labelMaterial.diffuseTexture = texture;
  labelMaterial.emissiveColor = Color3.White();
  labelMaterial.disableLighting = true;
  labelMaterial.backFaceCulling = false;

  const label = MeshBuilder.CreatePlane(`debug-axis-label-${axis}`, { width: 0.42, height: 0.42 }, scene);
  label.position.copyFrom(position);
  label.billboardMode = Mesh.BILLBOARDMODE_ALL;
  label.material = labelMaterial;
  label.isPickable = false;
  label.renderingGroupId = 2;
  return label;
}

function createDebugAxes(scene: Scene) {
  const axes = [
    { name: "x", color: new Color3(0.95, 0.18, 0.16), end: new Vector3(TILE_PITCH / 2 + 5, TILE_PITCH / 2, 0) },
    { name: "y", color: new Color3(0.2, 0.78, 0.28), end: new Vector3(TILE_PITCH / 2, TILE_PITCH / 2 + 5, 0) },
      ];
  const helpers: Mesh[] = [];

  axes.forEach(({ name, color, end }) => {
    const lineStart = new Vector3(TILE_PITCH / 2, TILE_PITCH / 2, 0);
    const line = MeshBuilder.CreateLines(`debug-axis-${name}`, {
      points: [lineStart, end],
    }, scene);
    line.color = color;
    line.isPickable = false;
    line.renderingGroupId = 2;
    helpers.push(line);

    const labelPosition = end.clone().add(end.clone().normalize().scale(0.35));
    helpers.push(createDebugAxisLabel(scene, name.toUpperCase(), color.toHexString(), labelPosition));
  });

  const origin = MeshBuilder.CreateSphere("debug-axis-origin", { diameter: 0.18, segments: 12 }, scene);
  origin.position.set(TILE_PITCH / 2, TILE_PITCH / 2, 0);
  const originMaterial = new StandardMaterial("debug-axis-origin-material", scene);
  originMaterial.diffuseColor = Color3.White();
  originMaterial.emissiveColor = Color3.White();
  originMaterial.disableLighting = true;
  origin.material = originMaterial;
  origin.isPickable = false;
  origin.renderingGroupId = 2;
  helpers.push(origin);

  helpers.forEach((helper) => helper.setEnabled(false));
  return {
    setVisible(visible: boolean) {
      helpers.forEach((helper) => helper.setEnabled(visible));
    },
    dispose() {
      helpers.forEach((helper) => helper.dispose());
      axes.forEach(({ name }) => {
        scene.getMaterialByName(`debug-axis-label-material-${name.toUpperCase()}`)?.dispose();
        scene.getTextureByName(`debug-axis-label-${name.toUpperCase()}`)?.dispose();
      });
      originMaterial.dispose();
    },
  };
}

function buildFarm(scene: Scene): { drone: Mesh } {
  const grass = material(scene, "grass-top", "#4f603d");
  grass.specularColor = new Color3(0.025, 0.03, 0.012);
  const soilBody = material(scene, "warm-soil-body", "#ffffff");
  // Keep soil colors independent from scene lighting while preserving vertex-color gradients.
  (soilBody as StandardMaterial & { useVertexColors: boolean }).useVertexColors = true;
  soilBody.disableLighting = true;
  soilBody.emissiveColor = Color3.White();
  soilBody.diffuseColor = Color3.White();
  soilBody.specularColor = Color3.Black();

  const droneMaterial = material(scene, "drone-body", "#858b91");

  for (let y = 0; y < GRID_HEIGHT; y += 1) {
    for (let x = 0; x < GRID_WIDTH; x += 1) {
      const id = `plot-${x}-${y}`;
      const centerX = x * TILE_PITCH + TILE_PITCH / 2;
      const centerY = y * TILE_PITCH + TILE_PITCH / 2;

      // One solid soil block. Adjacent blocks meet edge-to-edge.
      const soil = box(
        scene,
        `${id}-soil-block`,
        { width: TILE_SIZE, height: TILE_SIZE, depth: SOIL_DEPTH },
        new Vector3(centerX, centerY, SOIL_DEPTH / 2),
        soilBody,
      );
      const soilPositions = soil.getVerticesData("position");
      const soilNormals = soil.getVerticesData("normal");
      if (soilPositions && soilNormals) {
        const soilColors: number[] = [];
        const backgroundColor = Color3.FromHexString("#758a95");
        const topSoilColor = Color3.FromHexString("#e0a64c");
        const sideSoilColor = Color3.FromHexString("#b07835");
        // Babylon's box top face points toward -Z in Verdant's coordinate system.
        // Keep the exposed side faces fading into the scene background below the surface.
        const fadeStartZ = SOIL_DEPTH * 0.2;
        const fadeEndZ = 1;
        for (let vertex = 0; vertex < soilPositions.length; vertex += 3) {
          const worldZ = soilPositions[vertex + 2] + SOIL_DEPTH / 2;
          const isTopFace = soilNormals[vertex + 2] < -0.5;
          const blend = Math.max(0, Math.min(1, (fadeStartZ - worldZ) / (fadeStartZ - fadeEndZ)));
          const color = isTopFace ? topSoilColor : Color3.Lerp(backgroundColor, sideSoilColor, blend);
          soilColors.push(color.r, color.g, color.b, 1);
        }
        soil.setVerticesData("color", soilColors, false, 4);
      }
      soil.receiveShadows = false;
      soil.isPickable = true;

      // Grass nearly fills each tile; a 1% inset leaves a narrow seam.
      const grassThickness = 0.07;
      const grassTopZ = 0;
      const grassLayer = box(
        scene,
        `${id}-grass-top`,
        {
          width: TILE_SIZE * 0.99,
          height: TILE_SIZE * 0.99,
          depth: grassThickness,
        },
        new Vector3(centerX, centerY, grassTopZ - grassThickness / 2),
        grass,
      );
      // Keep the top grass surface clean.
      grassLayer.receiveShadows = true;
      // Hover selection is intentionally based on the soil block, not the grass cap.
      grassLayer.isPickable = false;

    }
  }

  // The drone starts on tile [0, 0]; its logical position lives in game-core.
  const home = tileCenter([0, 0]);
  const drone = MeshBuilder.CreateCylinder(
    "drone",
    { diameter: TILE_SIZE * 0.75, height: 0.2, tessellation: 6 },
    scene,
  );
  drone.position.set(home.x, home.y, DRONE_Z);
  drone.rotation.x = Math.PI / 2;
  drone.material = droneMaterial;
  // The drone is decorative and does not cast a shadow.
  return { drone };
}

export default function FarmScene({ farm, farmState, drones, className, onCameraBridge, onDroneRenderer, onSceneReady, onScenePan, onSceneZoom }: FarmSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const farmRef = useRef(farm);
  farmRef.current = farm;
  const dronesRef = useRef(drones);
  dronesRef.current = drones;
  const [hoveredPlot, setHoveredPlot] = useState<{ x: number; y: number; left: number; top: number } | null>(null);
  const hoverCardRef = useRef<HTMLElement>(null);
  const [, setDebugVisible] = useState(false);
  const onScenePanRef = useRef(onScenePan);
  const onSceneZoomRef = useRef(onSceneZoom);
  const onDroneRendererRef = useRef(onDroneRenderer);
  const onSceneReadyRef = useRef(onSceneReady);
  onDroneRendererRef.current = onDroneRenderer;
  onSceneReadyRef.current = onSceneReady;
  onScenePanRef.current = onScenePan;
  onSceneZoomRef.current = onSceneZoom;
  const hoveredTile = hoveredPlot ? farm.tiles[hoveredPlot.y * farm.bounds.width + hoveredPlot.x] : null;
  
  
  const hoveredMazeCell = hoveredPlot ? farm.maze?.cells.find(cell => cell.position[0] === hoveredPlot.x && cell.position[1] === hoveredPlot.y) : undefined;
  const isMazeTreasure = !!hoveredPlot && !!farm.maze && farm.maze.treasure[0] === hoveredPlot.x && farm.maze.treasure[1] === hoveredPlot.y;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new Engine(canvas, true, {
      stencil: true,
      preserveDrawingBuffer: false,
      adaptToDeviceRatio: true,
    });
    const scene = new Scene(engine);
    // Soil fades into the scene background; no separate mist plane or atmospheric fog.
    scene.clearColor = Color4.FromHexString("#758a95");

    // Verdant uses XY as the ground plane and negative Z as the up direction.
    // Ground is Z=0; camera and drone sit at negative Z, while soil extends into positive Z.
    // Start focused on the center of tile [0, 0], where the drone spawns.
    const home = tileCenter([0, 0]);
    const target = new Vector3(home.x, home.y, 0);
    // Raise the elevated view to 65 degrees, positioning the camera on the +Y side.
    // This orientation maps world +X to screen-right and world +Y to screen-up.
    const horizontalOffset = CAMERA_DISTANCE * Math.cos(CAMERA_ELEVATION);
    const verticalOffset = CAMERA_DISTANCE * Math.sin(CAMERA_ELEVATION);
    const cameraDirection = new Vector3(0, horizontalOffset, -verticalOffset).normalize();

    // A close initial view keeps the starting tile prominent; users can zoom out as needed.
    let cameraDistance = CAMERA_DISTANCE;
    const camera = new FreeCamera(
      "farm-camera",
      target.add(cameraDirection.scale(cameraDistance)),
      scene,
    );
    camera.upVector = new Vector3(0, Math.sin(CAMERA_ELEVATION), Math.cos(CAMERA_ELEVATION));
    camera.setTarget(target);
    camera.mode = Camera.PERSPECTIVE_CAMERA;
    camera.fov = CAMERA_FOV;
    camera.minZ = 0.1;
    camera.maxZ = 300;

    const cameraListeners = new Set<() => void>();

    const debugAxes = createDebugAxes(scene);
    let debugVisible = false;
    const onDebugKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F12") return;
      event.preventDefault();
      event.stopPropagation();
      debugVisible = !debugVisible;
      setDebugVisible(debugVisible);
      debugAxes.setVisible(debugVisible);
    };
    window.addEventListener("keydown", onDebugKeyDown, true);

    // The outline is lifted toward negative Z (up) above the grass surface at Z=-0.07.
    const hoverOutlineMaterial = new StandardMaterial("plot-hover-outline-material", scene);
    hoverOutlineMaterial.diffuseColor = Color3.FromHexString("#f1dbb8");
    hoverOutlineMaterial.emissiveColor = Color3.FromHexString("#f1dbb8");
    hoverOutlineMaterial.disableLighting = true;
    hoverOutlineMaterial.specularColor = Color3.Black();
    const outlineThickness = 0.035;
    const outlineDepth = 0.025;
    const outlineZ = -0.07 - outlineDepth / 2 - 0.006;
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

    // Active touch points, used only for two-finger pinch zoom.
    const touches = new Map<number, { x: number; y: number }>();
    const pinchState = () => {
      const [a, b] = [...touches.values()];
      return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (event.pointerType === "touch") {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size >= 2) {
          dragPointerId = null;
          canvas.setPointerCapture(event.pointerId);
          hidePlotOutline();
          setHoveredPlot(null);
          return;
        }
      }
      dragPointerId = event.pointerId;
      previousX = event.clientX;
      previousY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };

    const updatePlotHover = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const cardWidth = hoverCardRef.current?.offsetWidth ?? 270;
      const cardHeight = hoverCardRef.current?.offsetHeight ?? Math.min(320, rect.height - 16);
      const left = Math.max(8, Math.min(rect.width - cardWidth - 8, pointerX + (pointerX + cardWidth + 14 > rect.width ? -cardWidth - 14 : 14)));
      const top = Math.max(8, Math.min(rect.height - cardHeight - 8, pointerY + (pointerY + cardHeight + 14 > rect.height ? -cardHeight - 14 : 14)));
      const pointerPlacement = { left, top };
      // Use the exact same pointer coordinate path as the working main branch.
      // Babylon's input manager owns pointerX/Y and applies its own canvas + hardware scaling.
      // Re-scaling clientX/clientY here can diverge from Babylon's internal pointer coordinates.
      const pick = scene.pick(
        scene.pointerX,
        scene.pointerY,
        (mesh) => mesh.name.endsWith("-soil-block"),
        false,
        camera,
      );
      if (!pick?.hit || !pick.pickedMesh) {
        hidePlotOutline();
        setHoveredPlot(null);
        return;
      }
      const match = /^plot-(\d+)-(\d+)-soil-block$/.exec(pick.pickedMesh.name);
      if (!match) {
        hidePlotOutline();
        setHoveredPlot(null);
        return;
      }
      const x = Number(match[1]);
      const y = Number(match[2]);
      showPlotOutline(x * TILE_PITCH + TILE_PITCH / 2, y * TILE_PITCH + TILE_PITCH / 2);
      setHoveredPlot({ x, y, ...pointerPlacement });
    };

    const onPointerLeave = () => {
      if (dragPointerId === null) {
        hidePlotOutline();
        setHoveredPlot(null);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (touches.has(event.pointerId)) {
        const before = touches.size === 2 ? pinchState() : null;
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (before) {
          const after = pinchState();
          if (before.distance > 0 && after.distance > 0) zoomBy(before.distance / after.distance);
          return;
        }
      }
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
      const screenUp = camera.getDirection(new Vector3(0, 1, 0));
      screenUp.z = 0;
      screenUp.normalize();

      target.addInPlace(right.scale(-deltaX * worldUnitsPerPixel));
      target.addInPlace(screenUp.scale(deltaY * worldUnitsPerPixel));
      camera.position.copyFrom(target.add(cameraDirection.scale(cameraDistance)));
      camera.setTarget(target);
      notifyCameraChanged();
      onScenePanRef.current?.(deltaX, deltaY);
    };

    const hoverUnlessPinching = (event: PointerEvent) => { if (touches.size < 2) updatePlotHover(event); };

    const stopDragging = (event: PointerEvent) => {
      touches.delete(event.pointerId);
      if (dragPointerId !== event.pointerId) return;
      dragPointerId = null;
      updatePlotHover(event);
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    };

    const zoomBy = (zoomFactor: number) => {
      const previousDistance = cameraDistance;
      cameraDistance = Math.min(
        MAX_CAMERA_DISTANCE,
        Math.max(MIN_CAMERA_DISTANCE, cameraDistance * zoomFactor),
      );
      camera.position.copyFrom(target.add(cameraDirection.scale(cameraDistance)));
      camera.setTarget(target);
      notifyCameraChanged();
      // Keep the workspace zoom anchored to the Babylon camera target, not the mouse.
      // The target projects to the center of the active camera viewport.
      const targetScreen = cameraBridge.projectWorld([target.x, target.y, target.z]);
      if (targetScreen) {
        const canvasRect = canvas.getBoundingClientRect();
        onSceneZoomRef.current?.(
          previousDistance / cameraDistance,
          canvasRect.left + targetScreen.x,
          canvasRect.top + targetScreen.y,
        );
      }
    };

    const onWheelZoom = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(event.deltaY * 0.001));
      // Re-pick after zoom so both the inspector position and inspected plot stay under the cursor.
      updatePlotHover({ clientX: event.clientX, clientY: event.clientY } as PointerEvent);
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointermove", hoverUnlessPinching);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("pointerup", stopDragging);
    canvas.addEventListener("pointercancel", stopDragging);
    canvas.addEventListener("wheel", onWheelZoom, { passive: false });

    const ambient = new HemisphericLight(
      "ambient-light", new Vector3(0, 0, -1), scene,
    );
    ambient.intensity = 0.78;
    ambient.diffuse = new Color3(1, 0.9, 0.74);
    ambient.groundColor = new Color3(0.42, 0.34, 0.26);

    const sun = new DirectionalLight(
      "sun-light", new Vector3(0.5, 0, 0.866).normalize(), scene,
    );
    // Place the sun on the camera-facing side so the visible soil walls receive direct light.
    sun.position = new Vector3(-5, 0, -8);
    sun.intensity = 1.1;
    sun.diffuse = new Color3(1, 0.82, 0.58);
    sun.specular = new Color3(1, 0.9, 0.72);
    const shadowGenerator = new ShadowGenerator(1024, sun);
    shadowGenerator.useBlurExponentialShadowMap = true;
    shadowGenerator.blurKernel = 16;
    shadowGenerator.setDarkness(0.28);

    const world = buildFarm(scene);

    const soilSurface = material(scene, "soil-surface", "#9b653c");
    const waterSurface = material(scene, "water-surface", "#4b9bd1");
    const mazeSurface = material(scene,"maze-hedge","#347a43");
    const treasureSurface = material(scene,"maze-treasure","#e32636");
    const barkSurface = material(scene, "model-tree-bark", "#76502f");
    const berrySurface = material(scene, "model-bush-berry", "#a72d43");
    const cactusFlowerSurfaces = new Map<number, StandardMaterial>();
    
    
    
    const entitySurface = {
      grass: material(scene, "model-grass", "#78a94d"),
      bush: material(scene, "model-bush", "#397b42"),
      tree: material(scene, "model-tree", "#397b42"),
      carrot: material(scene, "model-carrot", "#ed8734"),
      pumpkin: material(scene, "model-pumpkin", "#e8872f"),
      sunflower: material(scene, "model-sunflower", "#f2c94c"),
      cactus: material(scene, "model-cactus", "#3b956a"),
      dead: material(scene, "model-dead", "#817d73"),
    };
    // Build one dense, tile-sized grass clump from many square-section blades, then merge it.
    // Every tile reuses an instance of this single merged source mesh.
    const grassSurface = material(scene, "grass-clump-surface", "#ffffff");
    (grassSurface as StandardMaterial & { useVertexColors: boolean }).useVertexColors = true;
    grassSurface.specularColor = new Color3(0.025, 0.03, 0.012);
    const grassBladePalette = ["#e2c84f", "#f0d45a", "#c9ae35", "#f5df7a"].map((hex) => Color3.FromHexString(hex));
    const grassParts: Mesh[] = [];
    const grassBladeCount = 48;
    const bladeUnit = 0.035;
    const bladePositions: Array<{ x: number; y: number }> = [];
    // Uniform deterministic scatter across the plot. Reject candidates that would
    // make the square blade footprints touch or overlap.
    const minBladeSpacing = bladeUnit * Math.SQRT2 + 0.001;
    for (let bladeIndex = 0; bladeIndex < grassBladeCount; bladeIndex += 1) {
      let position: { x: number; y: number } | null = null;
      for (let attempt = 0; attempt < 2048 && !position; attempt += 1) {
        const salt = bladeIndex * 100003 + attempt * 2;
        const candidate = {
          x: -0.43 + grassRandom(0x51a55, salt + 1) * 0.86,
          y: -0.43 + grassRandom(0x51a55, salt + 2) * 0.86,
        };
        const overlaps = bladePositions.some((placed) =>
          Math.hypot(candidate.x - placed.x, candidate.y - placed.y) < minBladeSpacing
        );
        if (!overlaps) position = candidate;
      }
      if (!position) throw new Error("Failed to scatter grass blades without overlap");
      bladePositions.push(position);
    }
    for (let bladeIndex = 0; bladeIndex < grassBladeCount; bladeIndex += 1) {
      const salt = bladeIndex * 7;
      // Keep the doubled blade height and subtle natural variation.
      const height = 0.60 + grassRandom(0x51a55, salt + 1) * (bladeUnit * 2);
      const { x: offsetX, y: offsetY } = bladePositions[bladeIndex];
      const blade = MeshBuilder.CreateBox("grass-source-blade-" + bladeIndex, {
        width: bladeUnit, height: bladeUnit, depth: height,
      }, scene);
      // +Z points down in Verdant: anchor the blade at the grass surface and extend upward (-Z).
      blade.position.set(offsetX, offsetY, -0.07 - height / 2);
      blade.computeWorldMatrix(true);
      const positions = blade.getVerticesData(VertexBuffer.PositionKind);
      if (positions) {
        const color = grassBladePalette[Math.floor(grassRandom(0x51a55, salt) * grassBladePalette.length)];
        const colors: number[] = [];
        for (let vertex = 0; vertex < positions.length / 3; vertex += 1) {
          colors.push(color.r, color.g, color.b, 1);
        }
        blade.setVerticesData(VertexBuffer.ColorKind, colors);
      }
      blade.material = grassSurface;
      grassParts.push(blade);
    }
    const grassClumpSource = Mesh.MergeMeshes(grassParts, true, true, undefined, false);
    if (!grassClumpSource) throw new Error("Failed to build merged grass clump mesh");
    grassClumpSource.name = "grass-clump-source";
    grassClumpSource.isVisible = false;
    grassClumpSource.isPickable = false;
    const groundCaps: {grass: Mesh; soil: Mesh; water: Mesh}[][] = [];
    const cropModels: Array<Array<AbstractMesh | TransformNode>> = Array.from({length: GRID_WIDTH * GRID_HEIGHT}, () => []);
    const cropModelKeys: Array<string | null> = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, () => null);
    const cropGrowthTargets = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, () => 0);
    const cropGrowthScales = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, () => 0);
    const cactusSizeSurfaces = new Map<number, StandardMaterial>();
    
    

    const droneRenderer = createBabylonDroneRenderer(scene, world.drone, tileCenter);
    onDroneRendererRef.current?.(droneRenderer);
    const mazeModels = new Map<string,Mesh>();
    const dinosaurModels: Mesh[] = [];
    const dinosaurSurface = material(scene, "dinosaur-body", "#728c24");
    const appleSurface = material(scene, "dinosaur-apple", "#d94a3e");
    // Keep the apple meshes alive and toggle visibility; rebuilding them every state update caused flicker.
    const appleMesh = MeshBuilder.CreateSphere("dinosaur-apple", { diameter: 0.42, segments: 16 }, scene);
    appleMesh.material = appleSurface;
    appleMesh.isPickable = false;
    appleMesh.setEnabled(false);
    const appleLeaf = MeshBuilder.CreateSphere("dinosaur-apple-leaf", { diameter: 0.13, segments: 10 }, scene);
    appleLeaf.scaling.set(1.5, 0.55, 0.35);
    appleLeaf.material = dinosaurSurface;
    appleLeaf.isPickable = false;
    appleLeaf.setEnabled(false);
    dinosaurModels.push(appleMesh, appleLeaf);
    let dinosaurAnimationTime = 0;
    // Only the tail end is eased; the rest of the bar stays exactly on the tiles.
    let dinosaurTailEnd: { x: number; y: number } | null = null;
    // Hidden unit box; every visible straight piece is a scaled instance of it.
    const dinosaurLinkSource = MeshBuilder.CreateBox("dinosaur-link-source", { size: 1 }, scene);
    dinosaurLinkSource.material = dinosaurSurface;
    dinosaurLinkSource.isVisible = false;
    dinosaurLinkSource.isPickable = false;
    dinosaurModels.push(dinosaurLinkSource);
    const dinosaurLinks: InstancedMesh[] = [];
    const scarecrowModels: Mesh[] = [];
    // One material per multiplier level, so stronger boosts look stronger.
    const influenceSurfaces = new Map<number, ReturnType<typeof material>>();
    let drawnScarecrows: readonly Position[] | null = null;
    let previousMazeKey = "";
    for (let y=0; y<GRID_HEIGHT; y++) {
      const row: {grass: Mesh; soil: Mesh; water: Mesh}[] = [];
      for (let x=0; x<GRID_WIDTH; x++) {
        const grass = scene.getMeshByName("plot-"+x+"-"+y+"-grass-top") as Mesh;
        const soil = box(scene, "plot-"+x+"-"+y+"-soil-top", {width:0.99,height:0.99,depth:0.035}, new Vector3(x+0.5,y+0.5,-0.045), soilSurface);
        soil.isPickable = false;
        soil.receiveShadows = true;
        const water = box(scene,"plot-"+x+"-"+y+"-water-top",{width:0.99,height:0.99,depth:0.035},new Vector3(x+0.5,y+0.5,-0.046),waterSurface);
        water.isPickable=false;
        water.receiveShadows = true;
        row.push({grass,soil,water});
      }
      groundCaps.push(row);
    }
    let previousSnapshot: FarmSnapshot | null = null;
    // Model files load in the background; procedural placeholders show until then (and whenever a file is absent).
    const models = createModelLibrary(scene, () => { previousSnapshot = null; cropModelKeys.fill(null); });
    const syncFarm = () => {
      const snapshot = farmRef.current;
      if (snapshot === previousSnapshot) return;
      previousSnapshot = snapshot;
      snapshot.tiles.forEach((tile,index) => {
        const x=index%snapshot.bounds.width, y=Math.floor(index/snapshot.bounds.width);
        const caps=groundCaps[y]?.[x];
        if (caps) { caps.grass.setEnabled(tile.ground==="grassland"); caps.soil.setEnabled(tile.ground==="soil"); caps.water.setEnabled(tile.ground==="water"); }
        const entity = tile.entity;
        const pumpkinMeasure = entity?.type === "pumpkin" && entity.mature ? farmState.measureAt([x, y]) : null;
        // Part of the model key: a merged pumpkin can grow while keeping the same group id.
        const pumpkinSide = pumpkinMeasure !== null ? farmState.pumpkinSideAt([x, y]) : 1;
        // Grass geometry is unchanged when its maturity flag flips; keep its one growth animation alive.
        const pumpkinGroupKey = entity?.type === "pumpkin" && entity.mature
          ? [farmState.measureAt([x, y]), farmState.pumpkinSideAt([x, y])].join(":")
          : "";
        const modelKey = entity
          ? [entity.type, entity.plantedAtTick, pumpkinGroupKey].join(":")
          : null;
        cropGrowthTargets[index] = entity
          ? entity.type === "cactus" || (entity.type === "pumpkin" && entity.mature)
            ? 1
            : entity.growthRequiredTicks > 0
              ? Math.max(0, Math.min(1, entity.growthProgressTicks / entity.growthRequiredTicks))
              : 1
          : 0;
        if (cropModelKeys[index] === modelKey) return;
        cropModelKeys[index] = modelKey;
        cropModels[index]?.forEach(mesh=>mesh.dispose());
        cropModels[index]=[];
        cropGrowthScales[index] = entity?.type === "pumpkin" && entity.mature ? 1 : 0;
        if (!entity) return;
        const cx=x+0.5, cy=y+0.5;
        const add=(mesh:Mesh,key:keyof typeof entitySurface,z:number) => {
          mesh.position.set(cx,cy,z); mesh.material=entitySurface[key]; mesh.isPickable=false;
          mesh.metadata = { ...(mesh.metadata ?? {}), cropBaseScale: [mesh.scaling.x, mesh.scaling.y, mesh.scaling.z] };
          mesh.scaling.set(0.001,0.001,0.001);
          cropModels[index].push(mesh);
        };
        const type=entity.type;
        const cactusRotation = type === "cactus" ? grassRandom(grassSeed(x, y), 91) * Math.PI * 2 : 0;
        const originOfPumpkin = pumpkinMeasure !== null ? pumpkinMeasure - 1 : index;
        const placements = resolveCropModel(entity, {
          localX: x - originOfPumpkin % snapshot.bounds.width,
          localY: y - Math.floor(originOfPumpkin / snapshot.bounds.width),
          side: pumpkinSide,
        }, models.has);
        if (placements) {
          for (const placement of placements) {
            const node = models.create(placement.key);
            node.position.set(cx + placement.offsetX, cy + placement.offsetY, -0.07);
            node.rotation.z = placement.rotationZ;
            node.metadata = { cropBaseScale: [placement.scale, placement.scale, placement.scale] };
            node.scaling.setAll(0.001);
            cropModels[index].push(node);
          }
          return;
        }
        if (type === "grass") {
          const seed = grassSeed(x, y);
          const clump = grassClumpSource.createInstance("grass-" + x + "-" + y);
          // One complete merged clump per tile: scatter is baked into its source geometry.
          clump.position.set(cx, cy, 1.0);
          clump.rotation.z = (seed % 4) * Math.PI / 2;
          clump.isPickable = false;
          clump.metadata = {
            cropGrowthMode: "translate",
            cropStartZ: 1.0,
            cropTargetZ: 0.07,
          };
          cropModels[index].push(clump);
          shadowGenerator.addShadowCaster(clump, false);
        }
        else if (type==="bush") {
          const foliage = [
            [-0.18, 0, -0.28, 0.42], [0.16, -0.08, -0.31, 0.46],
            [0, 0.17, -0.33, 0.4], [-0.08, -0.18, -0.35, 0.38],
            [0.08, 0.04, -0.53, 0.42],
          ];
          foliage.forEach(([ox, oy, z, diameter], part) => {
            const leaf = MeshBuilder.CreateSphere("bush-leaf-"+x+"-"+y+"-"+part,{diameter,segments:8},scene);
            add(leaf,"bush",z); leaf.position.x += ox; leaf.position.y += oy;
            shadowGenerator.addShadowCaster(leaf, false);
          });
          for (let berry = 0; berry < 4; berry += 1) {
            const angle = berry * Math.PI / 2 + Math.PI / 4;
            const fruit = MeshBuilder.CreateBox("bush-berry-"+x+"-"+y+"-"+berry,{size:0.075},scene);
            add(fruit,"bush",-0.43);
            fruit.material = berrySurface;
            fruit.position.x += Math.cos(angle) * 0.22;
            fruit.position.y += Math.sin(angle) * 0.22;
          }
        }
        else if (type==="tree") {
          const trunk=MeshBuilder.CreateCylinder("tree-trunk-"+x+"-"+y,{height:0.78,diameterTop:0.12,diameterBottom:0.18,tessellation:8},scene);
          trunk.rotation.x=-Math.PI/2; add(trunk,"tree",-0.4); trunk.material=barkSurface;
          shadowGenerator.addShadowCaster(trunk, false);
          const crowns = [
            [-0.19, 0, -0.76, 0.48], [0.18, 0.04, -0.79, 0.5],
            [0, -0.18, -0.82, 0.48], [0.02, 0.17, -0.91, 0.48],
            [0, 0, -1.04, 0.48],
          ];
          crowns.forEach(([ox, oy, z, diameter], part) => {
            const crown=MeshBuilder.CreateSphere("tree-crown-"+x+"-"+y+"-"+part,{diameter,segments:9},scene);
            add(crown,"tree",z); crown.position.x += ox; crown.position.y += oy;            shadowGenerator.addShadowCaster(crown, false);
          });
        }
        else if (type==="carrot") {
          for (let carrot = 0; carrot < 4; carrot += 1) {
            const ox = carrot % 2 === 0 ? -0.2 : 0.2;
            const oy = carrot < 2 ? -0.2 : 0.2;
            const root = MeshBuilder.CreateCylinder("carrot-"+x+"-"+y+"-"+carrot,{height:0.42,diameterTop:0.025,diameterBottom:0.13,tessellation:7},scene);
            root.rotation.x=-Math.PI/2; add(root,"carrot",-0.31);
            root.position.x += ox; root.position.y += oy;
            for (let leafIndex = 0; leafIndex < 4; leafIndex += 1) {
              const leaf = MeshBuilder.CreateBox("carrot-leaf-"+x+"-"+y+"-"+carrot+"-"+leafIndex,{width:0.14,height:0.045,depth:0.025},scene);
              leaf.rotation.z = leafIndex * Math.PI / 2;
              add(leaf,"grass",-0.55);
              leaf.position.x += ox + Math.cos(leafIndex * Math.PI / 2) * 0.055;
              leaf.position.y += oy + Math.sin(leafIndex * Math.PI / 2) * 0.055;
            }
          }
        }
        else if (type==="pumpkin" || type==="dead-pumpkin") {
          const originIndex = pumpkinMeasure !== null ? pumpkinMeasure - 1 : index;
          const originX = originIndex % snapshot.bounds.width;
          const originY = Math.floor(originIndex / snapshot.bounds.width);
          const side = pumpkinSide;
          const dead = type === "dead-pumpkin";
          const surface = dead ? "dead" : "pumpkin";
          const merged = side > 1;
          const localX = x - originX, localY = y - originY;
          const corner = merged && (localX === 0 || localX === side - 1) && (localY === 0 || localY === side - 1);
          const edge = merged && !corner && (localX === 0 || localX === side - 1 || localY === 0 || localY === side - 1);
          const part = corner ? "corner" : edge ? "edge" : "body";
          // Each tile draws its slice of one big square: only the pumpkin's outer
          // edges are inset, inner edges run up to the shared tile border.
          const insetLow = (local: number) => local === 0 ? PUMPKIN_MARGIN : PUMPKIN_SEAM / 2;
          const insetHigh = (local: number) => local === side - 1 ? PUMPKIN_MARGIN : PUMPKIN_SEAM / 2;
          const left = insetLow(localX), right = insetHigh(localX);
          const bottom = insetLow(localY), top = insetHigh(localY);
          const pumpkinBlock = MeshBuilder.CreateBox(
            "pumpkin-"+part+"-"+x+"-"+y,
            { width: 1 - left - right, height: 1 - bottom - top, depth: 0.26 },
            scene,
          );
          add(pumpkinBlock,surface,-0.43);
          // Uneven insets shift the slice away from the tile center.
          pumpkinBlock.position.x += (left - right) / 2;
          pumpkinBlock.position.y += (bottom - top) / 2;
          // A single stem belongs to the whole merged pumpkin and sits at its center,
          // independently of the square tile layout.
          const stemTileX = Math.floor((side - 1) / 2);
          const stemTileY = Math.floor((side - 1) / 2);
          const hasStem = !merged || (localX === stemTileX && localY === stemTileY);
          if (hasStem) {
            const stem = MeshBuilder.CreateCylinder("pumpkin-stem-"+x+"-"+y,{height:0.13,diameter:0.07 + Math.min(side - 1, 4) * 0.025,tessellation:7},scene);
            stem.rotation.x=-Math.PI/2;
            add(stem,"tree",-0.63);
            if (merged) {
              stem.position.x = originX + side / 2;
              stem.position.y = originY + side / 2;
            }
          }
        }
        else if (type==="sunflower") {
          const stem=MeshBuilder.CreateCylinder("sunflower-stem-"+x+"-"+y,{height:0.58,diameter:0.045},scene);
          stem.rotation.x=-Math.PI/2;
          add(stem,"grass",-0.42);
          const petals = Math.max(1, entity.petals ?? 8);
          const headZ = -0.72;
          for (let petal = 0; petal < petals; petal += 1) {
            const angle = petal * Math.PI * 2 / petals;
            const flowerPetal = MeshBuilder.CreateSphere("sunflower-petal-"+x+"-"+y+"-"+petal,{diameter:0.19,segments:8},scene);
            flowerPetal.scaling.set(1.0, 0.62, 0.28);
            flowerPetal.rotation.z = angle;
            add(flowerPetal,"sunflower",headZ);
            flowerPetal.position.set(cx + Math.cos(angle) * 0.135, cy + Math.sin(angle) * 0.135, headZ);
          }
          const center = MeshBuilder.CreateSphere("sunflower-center-"+x+"-"+y,{diameter:0.19,segments:12},scene);
          center.scaling.z = 0.32;
          add(center,"dead",headZ - 0.025);
          center.material = barkSurface;
          center.position.set(cx,cy,headZ - 0.025);
        }
        else if (type==="cactus") {
          const size = Math.max(0, Math.min(9, entity.size ?? 0));
          const height = 0.34 + (size / 9) * 0.66;
          const body=MeshBuilder.CreateCylinder("cactus-"+x+"-"+y,{height,diameterTop:0.16 + (size / 9) * 0.08,diameterBottom:0.2 + (size / 9) * 0.1,tessellation:7},scene);
          body.rotation.x=-Math.PI/2;
          add(body,"cactus",-0.08-height/2);
          let cactusMaterial = cactusSizeSurfaces.get(size);
          if (!cactusMaterial) {
            cactusMaterial = new StandardMaterial("cactus-size-"+size, scene);
            cactusMaterial.diffuseColor = Color3.Lerp(Color3.FromHexString("#929a96"), Color3.FromHexString("#319b62"), size / 9);
            cactusMaterial.specularColor = new Color3(0.04,0.06,0.04);
            cactusSizeSurfaces.set(size, cactusMaterial);
          }
          body.material = cactusMaterial;
          shadowGenerator.addShadowCaster(body, false);
          // Deterministic one or two side arms, each made from smaller rounded cactus segments.
          const branchCount = 1 + (grassSeed(x, y) % 2);
          for (let branch = 0; branch < branchCount; branch += 1) {
            const side = branch === 0 ? -1 : 1;
            const branchHeight = height * (0.28 + branch * 0.08);
            const branchZ = -0.08 - height * (0.48 + branch * 0.17);
            const arm = MeshBuilder.CreateCylinder("cactus-arm-"+x+"-"+y+"-"+branch,{height:branchHeight,diameterTop:0.085,diameterBottom:0.105,tessellation:7},scene);
            arm.rotation.z = side * Math.PI / 2;
            add(arm,"cactus",branchZ);
            arm.position.x += side * (0.13 + height * 0.05);
            arm.material = cactusMaterial;
            const upright = MeshBuilder.CreateCylinder("cactus-arm-tip-"+x+"-"+y+"-"+branch,{height:branchHeight * 0.62,diameterTop:0.075,diameterBottom:0.09,tessellation:7},scene);
            upright.rotation.x = -Math.PI / 2;
            add(upright,"cactus",branchZ - branchHeight * 0.34);
            upright.position.x += side * (0.13 + height * 0.05);
            upright.material = cactusMaterial;
            shadowGenerator.addShadowCaster(arm, false);
            shadowGenerator.addShadowCaster(upright, false);
          }
          // Flowers are pre-created as a small cluster and remain hidden until size 6.
          const flowerSize = Math.max(0, Math.min(1, (size - 6) / 3));
          if (size >= 6) {
            let flowerSurface = cactusFlowerSurfaces.get(size);
            if (!flowerSurface) {
              flowerSurface = material(scene, "cactus-flower-"+size, Color3.Lerp(Color3.FromHexString("#f4a6c7"), Color3.FromHexString("#d81b60"), flowerSize).toHexString());
              cactusFlowerSurfaces.set(size, flowerSurface);
            }
            const flower = MeshBuilder.CreateSphere("cactus-flower-"+x+"-"+y,{diameter:0.07 + flowerSize * 0.09,segments:10},scene);
            add(flower,"cactus",-0.08-height);
            flower.material = flowerSurface;
            shadowGenerator.addShadowCaster(flower, false);
          }
        }
        // Collapse every procedural crop into one multi-material mesh. Its pivot is
        // moved to the tile center so growth scales the complete plant as one object.
        if (type !== "grass" && cropModels[index].every((part) => part instanceof Mesh)) {
          const parts = cropModels[index] as Mesh[];
          if (parts.length > 1) {
            // Restore each part's authored dimensions before baking world transforms.
            parts.forEach((part) => {
              const base = part.metadata?.cropBaseScale as readonly [number, number, number];
              part.scaling.set(base[0], base[1], base[2]);
              part.computeWorldMatrix(true);
            });
            const merged = Mesh.MergeMeshes(parts, true, true, undefined, true, true);
            if (merged) {
              merged.bakeTransformIntoVertices(Matrix.Translation(-cx, -cy, 0));
              merged.position.set(cx, cy, 0);
              merged.scaling.setAll(0.001);
              merged.metadata = { ...(merged.metadata ?? {}), cropBaseScale: [1, 1, 1] };
              merged.isPickable = false;
              cropModels[index] = [merged];
              shadowGenerator.addShadowCaster(merged, false);
            }
          }
        }
        const plantMesh = cropModels[index][0];
        if (plantMesh && type === "pumpkin" && entity.mature) plantMesh.scaling.setAll(1);
        if (plantMesh && type === "cactus") {
          plantMesh.scaling.setAll(1);
          plantMesh.rotation.z = cactusRotation + Math.PI / 2;
          plantMesh.metadata = { ...(plantMesh.metadata ?? {}), cropGrowthMode: "rotate", cropTargetRotation: cactusRotation };
        }
        if (plantMesh && type === "carrot") {
          const flip = grassSeed(x, y) % 2 === 0;
          if (flip) plantMesh.rotation.x = Math.PI;
          else plantMesh.rotation.y = Math.PI;
        }
      });
      if(snapshot.scarecrows!==drawnScarecrows){
        drawnScarecrows=snapshot.scarecrows;
        scarecrowModels.splice(0).forEach(mesh=>mesh.dispose());
        for(const tile of snapshot.scarecrows){
          const {x,y}=tileCenter(tile);
          const post=MeshBuilder.CreateCylinder("scarecrow",{height:0.9,diameterTop:0.5,diameterBottom:0.1},scene);
          post.rotation.x=-Math.PI/2;post.position.set(x+0.28,y+0.28,-0.5);post.isPickable=false;scarecrowModels.push(post);
        }
        // Drawn from the same function the harvest uses, so the picture matches the numbers.
        for(let index=0;index<snapshot.bounds.width*snapshot.bounds.height;index+=1){
          const tile=[index%snapshot.bounds.width,Math.floor(index/snapshot.bounds.width)] as const;
          const boost=yieldMultiplier(snapshot.scarecrows,tile);
          if(boost<=1)continue;
          let surface=influenceSurfaces.get(boost);
          if(!surface){surface=material(scene,"influence-"+boost,"#ffd54a");surface.alpha=0.1+0.5*(boost-1);influenceSurfaces.set(boost,surface);}
          const {x,y}=tileCenter(tile);
          const mark=MeshBuilder.CreatePlane("influence-"+index,{size:0.9,sideOrientation:Mesh.DOUBLESIDE},scene);
          mark.position.set(x,y,-0.03);mark.material=surface;mark.isPickable=false;scarecrowModels.push(mark);
        }
      }
      const nextMazeKey=snapshot.maze?JSON.stringify([snapshot.maze.origin,snapshot.maze.size,snapshot.maze.treasure,snapshot.maze.cells.map(cell=>cell.open)]):"";
      if(nextMazeKey!==previousMazeKey){
        mazeModels.forEach(mesh=>mesh.dispose());mazeModels.clear();previousMazeKey=nextMazeKey;
        if(snapshot.maze){
          const addWall=(name:string,x:number,y:number,width:number,height:number)=>{
            const wall=MeshBuilder.CreateBox("maze-wall-"+name,{width,height,depth:0.28},scene);
            wall.position.set(x,y,-0.22);wall.material=mazeSurface;wall.isPickable=false;mazeModels.set(name,wall);
          };
          for(const cell of snapshot.maze.cells){
            const [x,y]=cell.position,open=new Set(cell.open);
            if(!open.has("right"))addWall(x+","+y+"-r",x+1,y+0.5,0.08,0.94);
            if(!open.has("up"))addWall(x+","+y+"-u",x+0.5,y+1,0.94,0.08);
            if(x===snapshot.maze.origin[0]&&!open.has("left"))addWall(x+","+y+"-l",x,y+0.5,0.08,0.94);
            if(y===snapshot.maze.origin[1]&&!open.has("down"))addWall(x+","+y+"-d",x+0.5,y,0.94,0.08);
          }
          const tx = snapshot.maze.treasure[0] + 0.5, ty = snapshot.maze.treasure[1] + 0.5;
          const treasureA = MeshBuilder.CreateBox("maze-treasure-x-a",{width:0.42,height:0.075,depth:0.045},scene);
          const treasureB = MeshBuilder.CreateBox("maze-treasure-x-b",{width:0.42,height:0.075,depth:0.045},scene);
          treasureA.position.set(tx,ty,-0.095); treasureB.position.set(tx,ty,-0.095);
          treasureA.rotation.z = Math.PI / 4; treasureB.rotation.z = -Math.PI / 4;
          treasureA.material=treasureSurface; treasureB.material=treasureSurface;
          treasureA.isPickable=false; treasureB.isPickable=false;
          mazeModels.set("treasure-a",treasureA); mazeModels.set("treasure-b",treasureB);
        }
      }
      
      
      
      
      
      
    };
    const updateActors = () => {
      const dinosaur = farmState.getDinosaurRenderState();
      const deltaMs = Math.max(0, Math.min(scene.getEngine().getDeltaTime(), 50));
      dinosaurAnimationTime += deltaMs;
      // Body: head (drone) -> every tail tile -> the sliding tail end.
      const points: { x: number; y: number }[] = dinosaur.tail.map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 }));
      const last = points[points.length - 1];
      if (!last) {
        dinosaurTailEnd = null;
      } else {
        if (!dinosaurTailEnd || Math.hypot(last.x - dinosaurTailEnd.x, last.y - dinosaurTailEnd.y) > 2.5) {
          dinosaurTailEnd = { ...last };
        }
        const blend = 1 - Math.exp(-deltaMs / 70);
        dinosaurTailEnd.x += (last.x - dinosaurTailEnd.x) * blend;
        dinosaurTailEnd.y += (last.y - dinosaurTailEnd.y) * blend;
        points.push(dinosaurTailEnd);
        const head = world.drone.position;
        if (Math.hypot(head.x - points[0].x, head.y - points[0].y) < 1.6) points.unshift({ x: head.x, y: head.y });
      }

      let linkCount = 0;
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1], b = points[index];
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance < 0.001) continue;
        let link = dinosaurLinks[linkCount];
        if (!link) {
          link = dinosaurLinkSource.createInstance("dinosaur-link-" + linkCount);
          link.isPickable = false;
          dinosaurLinks.push(link);
        }
        link.setEnabled(true);
        link.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, -0.28);
        link.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
        // The extra width fills the corners.
        link.scaling.set(distance + DINO_BODY_WIDTH, DINO_BODY_WIDTH, DINO_BODY_HEIGHT);
        linkCount += 1;
      }
      for (let index = linkCount; index < dinosaurLinks.length; index += 1) dinosaurLinks[index].setEnabled(false);
      if (dinosaur.apple) {
        const [x, y] = dinosaur.apple;
        appleMesh.setEnabled(true);
        appleLeaf.setEnabled(true);
        const bob = Math.sin(dinosaurAnimationTime * 0.005) * 0.045;
        appleMesh.position.set(x + 0.5, y + 0.5, -0.39 + bob);
        appleMesh.rotation.z = dinosaurAnimationTime * 0.0015;
        appleLeaf.position.set(x + 0.57, y + 0.5, -0.59 + bob);
        appleLeaf.rotation.z = Math.sin(dinosaurAnimationTime * 0.003) * 0.2;
      } else {
        appleMesh.setEnabled(false);
        appleLeaf.setEnabled(false);
      }
      const growthBlend = Math.min(1, deltaMs / 120);
      cropModels.forEach((parts, index) => {
        if (parts.length === 0) return;
        const target = cropGrowthTargets[index];
        // Fully settled crops (mature ones in particular) need no further work until their target changes.
        if (cropGrowthScales[index] === target) return;
        cropGrowthScales[index] += (target - cropGrowthScales[index]) * growthBlend;
        if (Math.abs(target - cropGrowthScales[index]) < 0.001) cropGrowthScales[index] = target;
        const scale = 0.001 + 0.999 * cropGrowthScales[index];
        for (const part of parts) {
          if (part.metadata?.cropGrowthMode === "translate") {
            const startZ = part.metadata.cropStartZ as number;
            const targetZ = part.metadata.cropTargetZ as number;
            part.position.z = startZ + (targetZ - startZ) * cropGrowthScales[index];
            continue;
          }
          if (part.metadata?.cropGrowthMode === "rotate") {
            const targetRotation = part.metadata.cropTargetRotation as number;
            part.rotation.z = targetRotation + (1 - cropGrowthScales[index]) * Math.PI / 2;
            part.scaling.setAll(1);
            continue;
          }
          const base = part.metadata?.cropBaseScale as readonly [number, number, number] | undefined;
          if (base) part.scaling.set(base[0] * scale, base[1] * scale, base[2] * scale);
        }
      });
      
      
    };
    syncFarm();
    updateActors();
    scene.onBeforeRenderObservable.add(() => droneRenderer.syncDrones(dronesRef.current));
    scene.onBeforeRenderObservable.add(syncFarm);
    scene.onBeforeRenderObservable.add(updateActors);
    let sceneReadyActive = true;
    scene.executeWhenReady(() => {
      if (sceneReadyActive) onSceneReadyRef.current?.(true);
    });
    engine.runRenderLoop(() => scene.render());
    const onResize = () => { engine.resize(); notifyCameraChanged(); };
    window.addEventListener("resize", onResize);

    return () => {
      sceneReadyActive = false;
      onSceneReadyRef.current?.(false);
      onDroneRendererRef.current?.(null);
      droneRenderer.dispose();
      models.dispose();
      cropModels.flat().forEach(mesh=>mesh.dispose());
      grassClumpSource.dispose();
      shadowGenerator.dispose();
      barkSurface.dispose(); berrySurface.dispose();
      cactusFlowerSurfaces.forEach(surface => surface.dispose());
      grassSurface.dispose();
      Object.values(entitySurface).forEach(surface=>surface.dispose());
      cactusSizeSurfaces.forEach(surface => surface.dispose());
      dinosaurModels.forEach(mesh => mesh.dispose());
      dinosaurSurface.dispose(); appleSurface.dispose();
      waterSurface.dispose(); mazeSurface.dispose(); treasureSurface.dispose();
      
      
       
        
      soilSurface.dispose();
      onCameraBridge?.(null);
      cameraListeners.clear();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onDebugKeyDown, true);
      debugAxes.dispose();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointermove", hoverUnlessPinching);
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
        aria-label="3D farm grid with hover inspection and a centered drone"
      />
      {hoveredPlot && hoveredTile && (
        <aside
          ref={hoverCardRef}
          className="farm-hover-card"
          style={{ left: hoveredPlot.left, top: hoveredPlot.top }}
          aria-live="polite"
        >
          <div className="farm-hover-card__coordinates">Plot ({hoveredPlot.x}, {hoveredPlot.y}) <span>·</span> Tick {farm.tick}</div>
          <div className="farm-hover-card__section">
            <div className="farm-hover-card__section-title">Terrain</div>
            <div className="farm-hover-card__row"><span>Ground</span><strong>{hoveredTile.ground}</strong></div>
            <div className="farm-hover-card__row"><span>Water level</span><strong>{Math.round(hoveredTile.water * 100)}%</strong></div>
          </div>

          <div className="farm-hover-card__section">
            <div className="farm-hover-card__section-title">Entity</div>
            <div className="farm-hover-card__row"><span>Type</span><strong>{hoveredTile.entity?.type.replace(/-/g, " ") ?? "Empty"}</strong></div>
            {hoveredTile.entity && <>
              <div className="farm-hover-card__row"><span>Status</span><strong>{hoveredTile.entity.mature ? "Mature" : "Growing"}</strong></div>
              <div className="farm-hover-card__row"><span>Planted at</span><strong>Tick {hoveredTile.entity.plantedAtTick}</strong></div>
              <div className="farm-hover-card__row"><span>Age</span><strong>{Math.max(0, (farm.tick - hoveredTile.entity.plantedAtTick) / 20).toFixed(1)}s</strong></div>
              {hoveredTile.entity.growthRequiredTicks > 0 && <>
                <div className="farm-hover-card__row"><span>Growth progress</span><strong>{Math.min(100, Math.round(hoveredTile.entity.growthProgressTicks / hoveredTile.entity.growthRequiredTicks * 100))}%</strong></div>
                <div className="farm-hover-card__track"><span style={{ width: Math.min(100, hoveredTile.entity.growthProgressTicks / hoveredTile.entity.growthRequiredTicks * 100) + "%" }} /></div>
                <div className="farm-hover-card__row"><span>Growth time left</span><strong>{hoveredTile.entity.mature ? "Ready" : Math.max(0, (hoveredTile.entity.growthRequiredTicks - hoveredTile.entity.growthProgressTicks) / 20).toFixed(1) + "s"}</strong></div>
              </>}
              {hoveredTile.entity.type === "sunflower" && <div className="farm-hover-card__row"><span>Sunflower value (petals)</span><strong>{farmState.measureAt([hoveredPlot.x, hoveredPlot.y]) ?? hoveredTile.entity.petals ?? "—"}</strong></div>}
              {hoveredTile.entity.type === "cactus" && <div className="farm-hover-card__row"><span>Cactus value (size)</span><strong>{farmState.measureAt([hoveredPlot.x, hoveredPlot.y]) ?? hoveredTile.entity.size ?? "—"}</strong></div>}
              {hoveredTile.entity.type === "pumpkin" && <div className="farm-hover-card__row"><span>Pumpkin size</span><strong>{(() => { const side = farmState.pumpkinSideAt([hoveredPlot.x, hoveredPlot.y]); return side > 1 ? side + " × " + side + " (" + side * side + " tiles)" : "1 × 1"; })()}</strong></div>}
              
            </>}
          </div>


          

          {hoveredMazeCell && farm.maze && <div className="farm-hover-card__section">
            <div className="farm-hover-card__section-title">Maze</div>
            <div className="farm-hover-card__row"><span>Maze size</span><strong>{farm.maze.size} × {farm.maze.size}</strong></div>
            <div className="farm-hover-card__row"><span>Cell</span><strong>{isMazeTreasure ? "Treasure" : "Hedge"}</strong></div>
            <div className="farm-hover-card__row"><span>Treasure at</span><strong>({farm.maze.treasure[0]}, {farm.maze.treasure[1]})</strong></div>
            <div className="farm-hover-card__row"><span>Open paths</span><strong>{hoveredMazeCell.open.join(", ") || "None"}</strong></div>
          </div>}
        </aside>
      )}
    </div>
  );
}
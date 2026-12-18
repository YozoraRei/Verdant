import { useEffect, useRef, useState } from "react";
import {
  Camera, Color3, Color4, DirectionalLight, DynamicTexture, Engine,
  FreeCamera, HemisphericLight, Matrix, Mesh, MeshBuilder, Plane, type Ray, Scene,
  StandardMaterial, Vector3,
} from "@babylonjs/core";
import { createBabylonDroneRenderer, type DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import { DEFAULT_FARM_BOUNDS, type FarmSnapshot, type Position } from "../game-core/index.ts";
import type { DroneSnapshot } from "../game-core/drone/drone-manager.ts";
import type { FarmState } from "../game-core/farm/farm-state.ts";
import type { AnimalId } from "../game-core/farm/world-expansion.ts";

// Verdant world coordinates: X/Y form the farm ground plane; +Z points down, -Z points up.
export type WorldPoint = readonly [number, number, number];
export type ScreenPoint = { x: number; y: number; visible: boolean };
export type CameraBridge = {
  projectWorld(point: WorldPoint): ScreenPoint | null;
  screenToWorldOnGround(x: number, y: number): WorldPoint | null;
  subscribe(listener: () => void): () => void;
};
type FarmSceneProps = { farm: FarmSnapshot; farmState: FarmState; drones: readonly DroneSnapshot[]; className?: string; onCameraBridge?: (bridge: CameraBridge | null) => void; onDroneRenderer?: (renderer: DroneRenderer | null) => void; onScenePan?: (deltaX: number, deltaY: number) => void; onSceneZoom?: (factor: number, clientX: number, clientY: number) => void };

const TILE_SIZE = 1;
const TILE_PITCH = TILE_SIZE;
const SOIL_DEPTH = 5;
// The farm size comes from the game-core farm configuration (also used for boundary checks).
const GRID_WIDTH = DEFAULT_FARM_BOUNDS.width;
const GRID_HEIGHT = DEFAULT_FARM_BOUNDS.height;
const DRONE_Z = -1.35;
const CAMERA_ELEVATION = (115 * Math.PI) / 180;
const CAMERA_DISTANCE = 10;
const MIN_CAMERA_DISTANCE = 3.2;
const MAX_CAMERA_DISTANCE = 100;
const CAMERA_FOV = 0.8;

// Logical tile [x, y] -> world X/Y of the tile center (Z is the drone's own height).
function tileCenter([x, y]: Position) {
  return { x: x * TILE_PITCH + TILE_PITCH / 2, y: y * TILE_PITCH + TILE_PITCH / 2 };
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
  const grass = material(scene, "grass-top", "#817d23");
  grass.specularColor = new Color3(0.025, 0.03, 0.012);
  const soilBody = material(scene, "warm-soil-body", "#ffffff");
  // Keep soil colors independent from scene lighting while preserving vertex-color gradients.
  (soilBody as StandardMaterial & { useVertexColors: boolean }).useVertexColors = true;
  soilBody.disableLighting = true;
  soilBody.emissiveColor = Color3.White();
  soilBody.diffuseColor = Color3.White();
  soilBody.specularColor = Color3.Black();

  const droneMaterial = material(scene, "drone-body", "#858b91");
  const houseWall = material(scene, "hub-main-house-wall", "#d9bd86");
  const houseRoof = material(scene, "hub-main-house-roof", "#52745a");
  const slaughterWall = material(scene, "hub-slaughterhouse-wall", "#a88d70");
  const slaughterRoof = material(scene, "hub-slaughterhouse-roof", "#66594c");
  const hubDoor = material(scene, "hub-door", "#684b35");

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
        new Vector3(centerX, centerY, grassTopZ - grassThickness / 2),
        grass,
      );
      // Keep the top grass surface clean.
      grassLayer.receiveShadows = false;
      // Hover selection is intentionally based on the soil block, not the grass cap.
      grassLayer.isPickable = false;

    }
  }

  // One continuous, ungridded platform touches the farm's west edge.
  // Match plot soil depth, vertex-color fade, and inset grass cap for a seamless visual style.
  const hubWidth = 13;
  const hubHeight = 32 * TILE_PITCH;
  const hubCenterX = -hubWidth / 2;
  const hubCenterY = GRID_HEIGHT * TILE_PITCH / 2;
  const hubSoilBlock = box(
    scene,
    "hub-platform-soil",
    { width: hubWidth, height: hubHeight, depth: SOIL_DEPTH },
    new Vector3(hubCenterX, hubCenterY, SOIL_DEPTH / 2),
    soilBody,
  );
  const hubSoilPositions = hubSoilBlock.getVerticesData("position");
  const hubSoilNormals = hubSoilBlock.getVerticesData("normal");
  if (hubSoilPositions && hubSoilNormals) {
    const hubSoilColors: number[] = [];
    const backgroundColor = Color3.FromHexString("#758a95");
    const topSoilColor = Color3.FromHexString("#e0a64c");
    const sideSoilColor = Color3.FromHexString("#b07835");
    const fadeStartZ = SOIL_DEPTH * 0.2;
    const fadeEndZ = 1;
    for (let vertex = 0; vertex < hubSoilPositions.length; vertex += 3) {
      const worldZ = hubSoilPositions[vertex + 2] + SOIL_DEPTH / 2;
      const isTopFace = hubSoilNormals[vertex + 2] < -0.5;
      const blend = Math.max(0, Math.min(1, (fadeStartZ - worldZ) / (fadeStartZ - fadeEndZ)));
      const color = isTopFace ? topSoilColor : Color3.Lerp(backgroundColor, sideSoilColor, blend);
      hubSoilColors.push(color.r, color.g, color.b, 1);
    }
    hubSoilBlock.setVerticesData("color", hubSoilColors, false, 4);
  }
  hubSoilBlock.receiveShadows = false;
  hubSoilBlock.isPickable = false;
  // The hub platform has clean, stone-free edges.
  // Temporary landmark: main house at the top, slaughterhouse below and to its right.
  const hubShiftX = 6.5;
  const hubShiftY = 2.5;
  const mainHouse = box(
    scene,
    "hub-main-house",
    { width: 7.2, height: 5.4, depth: 2.1 },
    new Vector3(-14.2 + hubShiftX, 22.1 + hubShiftY, -1.05),
    houseWall,
  );
  mainHouse.isPickable = false;
  const mainHouseRoof = box(
    scene,
    "hub-main-house-roof",
    { width: 7.8, height: 5.9, depth: 0.62 },
    new Vector3(-14.2 + hubShiftX, 22.1 + hubShiftY, -2.41),
    houseRoof,
  );
  mainHouseRoof.isPickable = false;
  const mainHouseDoor = box(
    scene,
    "hub-main-house-door",
    { width: 1.05, height: 0.18, depth: 1.35 },
    new Vector3(-14.2 + hubShiftX, 19.35 + hubShiftY, -0.68),
    hubDoor,
  );
  mainHouseDoor.isPickable = false;

  const slaughterhouse = box(
    scene,
    "hub-slaughterhouse",
    { width: 4.8, height: 4.4, depth: 1.9 },
    new Vector3(-9.1 + hubShiftX, 12.1 + hubShiftY, -0.95),
    slaughterWall,
  );
  slaughterhouse.isPickable = false;
  const slaughterhouseRoof = box(
    scene,
    "hub-slaughterhouse-roof",
    { width: 5.2, height: 4.8, depth: 0.55 },
    new Vector3(-9.1 + hubShiftX, 12.1 + hubShiftY, -2.18),
    slaughterRoof,
  );
  slaughterhouseRoof.isPickable = false;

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

export default function FarmScene({ farm, farmState, drones, className, onCameraBridge, onDroneRenderer, onScenePan, onSceneZoom }: FarmSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const farmRef = useRef(farm);
  farmRef.current = farm;
  const dronesRef = useRef(drones);
  dronesRef.current = drones;
  const [hoveredPlot, setHoveredPlot] = useState<{ x: number; y: number; left: number; top: number } | null>(null);
  const hoverCardRef = useRef<HTMLElement>(null);
  const [debugVisible, setDebugVisible] = useState(false);
  const onScenePanRef = useRef(onScenePan);
  const onSceneZoomRef = useRef(onSceneZoom);
  const onDroneRendererRef = useRef(onDroneRenderer);
  onDroneRendererRef.current = onDroneRenderer;
  onScenePanRef.current = onScenePan;
  onSceneZoomRef.current = onSceneZoom;
  const hoveredTile = hoveredPlot ? farm.tiles[hoveredPlot.y * farm.bounds.width + hoveredPlot.x] : null;
  const hoveredBuilding = hoveredPlot ? farm.buildings.find(building => building.position[0] === hoveredPlot.x && building.position[1] === hoveredPlot.y) : undefined;
  const hoveredAnimals = hoveredPlot ? farm.animals.filter(animal => Math.floor(animal.position[0]) === hoveredPlot.x && Math.floor(animal.position[1]) === hoveredPlot.y) : [];
  const hoveredBeehive = hoveredPlot ? farm.beehives.find(hive => hive.position[0] === hoveredPlot.x && hive.position[1] === hoveredPlot.y) : undefined;
  const hoveredBees = hoveredBeehive ? farm.bees.filter(bee => bee.beehiveId === hoveredBeehive.id) : [];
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
    // Start with logical origin [0, 0] centered in the camera view.
    const home = tileCenter([0, 0]);
    const target = new Vector3(home.x, home.y, 0);
    // Raise the elevated view to 65 degrees, positioning the camera on the +Y side.
    // This orientation maps world +X to screen-right and world +Y to screen-up.
    const horizontalOffset = CAMERA_DISTANCE * Math.cos(CAMERA_ELEVATION);
    const verticalOffset = CAMERA_DISTANCE * Math.sin(CAMERA_ELEVATION);
    const cameraDirection = new Vector3(0, horizontalOffset, -verticalOffset).normalize();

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

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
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

    const stopDragging = (event: PointerEvent) => {
      if (dragPointerId !== event.pointerId) return;
      dragPointerId = null;
      updatePlotHover(event);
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
      // Re-pick after zoom so both the inspector position and inspected plot stay under the cursor.
      updatePlotHover({ clientX: event.clientX, clientY: event.clientY } as PointerEvent);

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

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointermove", updatePlotHover);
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

    const world = buildFarm(scene);

    const soilSurface = material(scene, "soil-surface", "#9b653c");
    const waterSurface = material(scene, "water-surface", "#4b9bd1");
    const fenceSurface = { barn: material(scene,"barn-fence","#8b5b37"), henhouse: material(scene,"henhouse-fence","#d6b46c") };
    const animalSurface = { cow: material(scene,"animal-cow","#f1eee3"), sheep: material(scene,"animal-sheep","#e8e4d8"), pig: material(scene,"animal-pig","#df9a9c"), chicken: material(scene,"animal-chicken","#f0d56a"), duck: material(scene,"animal-duck","#8bb7a0") };
    const animalAccentSurface = {
      dark: material(scene,"animal-accent-dark","#59483b"),
      horn: material(scene,"animal-accent-horn","#e7d9b7"),
      beak: material(scene,"animal-accent-beak","#e99b35"),
      comb: material(scene,"animal-accent-comb","#c94d43"),
    };
    const mazeSurface = material(scene,"maze-hedge","#347a43");
    const treasureSurface = material(scene,"maze-treasure","#e6b83f");
    const beehiveSurface = material(scene, "model-beehive", "#d8c49a");
    const beeYellowSurface = material(scene, "model-bee-yellow", "#f4c542");
    const beeBrownSurface = material(scene, "model-bee-brown", "#6b4328");
    const entitySurface = {
      grass: material(scene, "model-grass", "#78a94d"),
      bush: material(scene, "model-bush", "#397b42"),
      tree: material(scene, "model-tree", "#28663b"),
      carrot: material(scene, "model-carrot", "#ed8734"),
      rice: material(scene, "model-rice", "#88a96a"),
      pumpkin: material(scene, "model-pumpkin", "#e8872f"),
      sunflower: material(scene, "model-sunflower", "#f2c94c"),
      "flower-red": material(scene, "model-flower-red", "#e74c3c"),
      "flower-blue": material(scene, "model-flower-blue", "#3978d4"),
      "flower-yellow": material(scene, "model-flower-yellow", "#f1d34b"),
      cactus: material(scene, "model-cactus", "#3b956a"),
      dead: material(scene, "model-dead", "#8b7960"),
    };
    const groundCaps: {grass: Mesh; soil: Mesh; water: Mesh}[][] = [];
    const cropModels: Mesh[][] = Array.from({length: GRID_WIDTH * GRID_HEIGHT}, () => []);
    const cropModelKeys: Array<string | null> = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, () => null);
    const cropGrowthTargets = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, () => 0);
    const cropGrowthScales = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, () => 0);
    const hiveModels = new Map<string, Mesh>();
    const beeModels = new Map<string, { yellow: [Mesh, Mesh]; brown: Mesh }>();
    const buildingModels = new Map<string,Mesh[]>(), animalModels = new Map<string,Mesh[]>(), mazeModels = new Map<string,Mesh>();
    const animalGrowthScales = new Map<string, number>();
    const createAnimalPart = (id:string, part:string, scale:readonly [number,number,number], offset:readonly [number,number,number], surface:StandardMaterial) => {
      const mesh=MeshBuilder.CreateBox("animal-"+id+"-"+part,{width:1,height:1,depth:1},scene);
      mesh.scaling.set(scale[0],scale[1],scale[2]);
      mesh.position.set(offset[0],offset[1],offset[2]);
      mesh.metadata={localOffset:offset,baseScale:scale};
      mesh.material=surface;mesh.isPickable=false;
      return mesh;
    };
    const createAnimalPlaceholder = (id:string,type:keyof typeof animalSurface):Mesh[] => {
      // Intentionally blocky MVP silhouettes: one body box per animal, with only the requested accents.
      if(type==="cow")return [createAnimalPart(id,"body",[0.64,0.5,0.52],[0,0,0],animalSurface.cow)];
      if(type==="sheep")return [
        createAnimalPart(id,"body",[0.5,0.44,0.42],[0,0,0],animalSurface.sheep),
        createAnimalPart(id,"black-head",[0.2,0.2,0.22],[0.26,0,-0.02],animalAccentSurface.dark),
      ];
      if(type==="pig")return [createAnimalPart(id,"body",[0.52,0.44,0.42],[0,0,0],animalSurface.pig)];
      if(type==="chicken")return [
        createAnimalPart(id,"body",[0.36,0.34,0.34],[0,0,0],animalSurface.chicken),
        createAnimalPart(id,"red-comb",[0.13,0.1,0.09],[0,0,-0.2],animalAccentSurface.comb),
      ];
      return [createAnimalPart(id,"body",[0.44,0.36,0.34],[0,0,0],animalSurface.duck)];
    };

    const droneRenderer = createBabylonDroneRenderer(scene, world.drone, tileCenter, async (_droneId, droneMesh, effect, signal) => {
      const carriedParts = createAnimalPlaceholder("carried-" + effect.animalId, effect.animalType as AnimalId);
      const placeCarried = (x: number, y: number, z: number) => {
        for (const part of carriedParts) {
          const offset = part.metadata?.localOffset as readonly [number, number, number];
          part.position.set(x + offset[0], y + offset[1], z + offset[2]);
        }
      };
      placeCarried(effect.at[0], effect.at[1], -0.55);

      const animateTo = (target: Readonly<{ x: number; y: number; z: number }>, durationMs: number, carrying: boolean) => {
        if (signal.aborted) return Promise.resolve();
        const start = { x: droneMesh.position.x, y: droneMesh.position.y, z: droneMesh.position.z };
        return new Promise<void>(resolve => {
          let elapsed = 0;
          let observer: ReturnType<typeof scene.onBeforeRenderObservable.add> | null = null;
          let finished = false;
          const finish = (snap: boolean) => {
            if (finished) return;
            finished = true;
            if (observer) scene.onBeforeRenderObservable.remove(observer);
            signal.removeEventListener("abort", onAbort);
            if (snap) {
              droneMesh.position.set(target.x, target.y, target.z);
              if (carrying) placeCarried(target.x, target.y, target.z + 0.17);
            }
            resolve();
          };
          const onAbort = () => finish(false);
          signal.addEventListener("abort", onAbort, { once: true });
          observer = scene.onBeforeRenderObservable.add(() => {
            elapsed += scene.getEngine().getDeltaTime();
            const progress = Math.min(1, elapsed / durationMs);
            const eased = progress < 0.5 ? 2 * progress * progress : 1 - ((-2 * progress + 2) ** 2) / 2;
            droneMesh.position.set(
              start.x + (target.x - start.x) * eased,
              start.y + (target.y - start.y) * eased,
              start.z + (target.z - start.z) * eased,
            );
            if (carrying) placeCarried(droneMesh.position.x, droneMesh.position.y, droneMesh.position.z + 0.17);
            if (progress >= 1) finish(true);
          });
        });
      };

      await animateTo({ x: effect.at[0], y: effect.at[1], z: DRONE_Z }, 520, false);
      await animateTo({ x: effect.at[0], y: effect.at[1], z: -0.72 }, 220, false);
      await animateTo({ x: effect.at[0], y: effect.at[1], z: -2.1 }, 280, true);
      await animateTo({ x: effect.slaughterhouse[0], y: effect.slaughterhouse[1], z: -2.1 }, 1500, true);
      await animateTo({ x: effect.slaughterhouse[0], y: effect.slaughterhouse[1], z: -0.72 }, 260, true);
      const home = tileCenter(effect.returnTo);
      if (signal.aborted) {
        droneMesh.position.set(home.x, home.y, DRONE_Z);
        carriedParts.forEach(part => part.dispose());
        return;
      }
      carriedParts.forEach(part => part.dispose());
      await animateTo({ x: home.x, y: home.y, z: DRONE_Z }, 1500, false);
      if (signal.aborted) droneMesh.position.set(home.x, home.y, DRONE_Z);
    });
    onDroneRendererRef.current?.(droneRenderer);
    let previousMazeKey = "";
    for (let y=0; y<GRID_HEIGHT; y++) {
      const row: {grass: Mesh; soil: Mesh; water: Mesh}[] = [];
      for (let x=0; x<GRID_WIDTH; x++) {
        const grass = scene.getMeshByName("plot-"+x+"-"+y+"-grass-top") as Mesh;
        const soil = box(scene, "plot-"+x+"-"+y+"-soil-top", {width:0.92,height:0.92,depth:0.035}, new Vector3(x+0.5,y+0.5,-0.045), soilSurface);
        soil.isPickable = false;
        const water = box(scene,"plot-"+x+"-"+y+"-water-top",{width:0.92,height:0.92,depth:0.035},new Vector3(x+0.5,y+0.5,-0.046),waterSurface);
        water.isPickable=false;
        row.push({grass,soil,water});
      }
      groundCaps.push(row);
    }
    let previousSnapshot: FarmSnapshot | null = null;
    let previousBuildingKey = "";
    const syncFarm = () => {
      const snapshot = farmRef.current;
      if (snapshot === previousSnapshot) return;
      previousSnapshot = snapshot;
      snapshot.tiles.forEach((tile,index) => {
        const x=index%snapshot.bounds.width, y=Math.floor(index/snapshot.bounds.width);
        const caps=groundCaps[y]?.[x];
        if (caps) { caps.grass.setEnabled(tile.ground==="grassland"); caps.soil.setEnabled(tile.ground==="soil"); caps.water.setEnabled(tile.ground==="water"); }
        const entity = tile.entity;
        const modelKey = entity ? [entity.type, entity.plantedAtTick, entity.petals ?? "", entity.size ?? ""].join(":") : null;
        cropGrowthTargets[index] = entity
          ? entity.growthRequiredTicks > 0
            ? Math.max(0, Math.min(1, entity.growthProgressTicks / entity.growthRequiredTicks))
            : 1
          : 0;
        if (cropModelKeys[index] === modelKey) return;
        cropModelKeys[index] = modelKey;
        cropModels[index]?.forEach(mesh=>mesh.dispose());
        cropModels[index]=[];
        cropGrowthScales[index] = 0;
        if (!entity) return;
        const cx=x+0.5, cy=y+0.5;
        const add=(mesh:Mesh,key:keyof typeof entitySurface,z:number) => {
          mesh.position.set(cx,cy,z); mesh.material=entitySurface[key]; mesh.isPickable=false;
          mesh.metadata = { ...(mesh.metadata ?? {}), cropBaseScale: [mesh.scaling.x, mesh.scaling.y, mesh.scaling.z] };
          mesh.scaling.set(0.001,0.001,0.001);
          cropModels[index].push(mesh);
        };
        const type=entity.type;
        if (type==="grass") { for(let i=0;i<4;i++){const m=MeshBuilder.CreateBox("grass-"+x+"-"+y+"-"+i,{width:0.05,height:0.3,depth:0.04},scene);m.rotation.x=-Math.PI/2;m.rotation.z=i*Math.PI/2;add(m,"grass",-0.28);} }
        else if (type==="bush") add(MeshBuilder.CreateSphere("bush-"+x+"-"+y,{diameter:0.62,segments:7},scene),"bush",-0.4);
        else if (type==="tree") { const trunk=MeshBuilder.CreateCylinder("tree-trunk-"+x+"-"+y,{height:0.72,diameter:0.15},scene);trunk.rotation.x=-Math.PI/2;add(trunk,"tree",-0.42);add(MeshBuilder.CreateSphere("tree-crown-"+x+"-"+y,{diameter:0.72,segments:7},scene),"tree",-0.82); }
        else if (type==="carrot") { const root=MeshBuilder.CreateCylinder("carrot-"+x+"-"+y,{height:0.55,diameterTop:0.03,diameterBottom:0.2},scene);root.rotation.x=-Math.PI/2;add(root,"carrot",-0.38); }
        else if (type==="rice") { const stem=MeshBuilder.CreateCylinder("rice-"+x+"-"+y,{height:0.48,diameter:0.055},scene);stem.rotation.x=-Math.PI/2;add(stem,"rice",-0.4); }
        else if (type==="pumpkin"||type==="dead-pumpkin") add(MeshBuilder.CreateSphere("pumpkin-"+x+"-"+y,{diameter:0.62,segments:8},scene),"pumpkin",-0.42);
        else if (type==="sunflower") { const stem=MeshBuilder.CreateCylinder("sunflower-stem-"+x+"-"+y,{height:0.62,diameter:0.05},scene);stem.rotation.x=-Math.PI/2;add(stem,"grass",-0.42);add(MeshBuilder.CreateSphere("sunflower-head-"+x+"-"+y,{diameter:0.4,segments:7},scene),"sunflower",-0.76); }
        else if (type==="flower-red" || type==="flower-blue" || type==="flower-yellow") { const stem=MeshBuilder.CreateCylinder("flower-stem-"+x+"-"+y,{height:0.42,diameter:0.045},scene);stem.rotation.x=-Math.PI/2;add(stem,"grass",-0.34);add(MeshBuilder.CreateSphere("flower-head-"+x+"-"+y,{diameter:0.28,segments:8},scene),type,-0.58); }
        else if (type==="cactus") { const body=MeshBuilder.CreateCylinder("cactus-"+x+"-"+y,{height:0.72,diameter:0.22},scene);body.rotation.x=-Math.PI/2;add(body,"cactus",-0.48); }
      });
      // Fence geometry changes only when shelter topology or species grouping changes, not on every world snapshot.
      const buildingKey = snapshot.buildings.map(building => building.id + ":" + building.type + ":" + building.groupId).join("|");
      if (buildingKey !== previousBuildingKey) {
        previousBuildingKey = buildingKey;
        for(const parts of buildingModels.values())parts.forEach(mesh=>mesh.dispose());
        buildingModels.clear();
      for(const building of snapshot.buildings){
        const [x,y]=building.position,z=-0.22;
        const neighbors={
          west:snapshot.buildings.find(other=>other.position[0]===x-1&&other.position[1]===y),
          east:snapshot.buildings.find(other=>other.position[0]===x+1&&other.position[1]===y),
          south:snapshot.buildings.find(other=>other.position[0]===x&&other.position[1]===y-1),
          north:snapshot.buildings.find(other=>other.position[0]===x&&other.position[1]===y+1),
        };
        const merged=(other:typeof building|undefined)=>!!other&&other.type===building.type&&other.groupId===building.groupId;
        const makeFence=(part:string,width:number,height:number,px:number,py:number)=>{
          const fence=MeshBuilder.CreateBox("building-"+building.id+"-"+part,{width,height,depth:0.32},scene);
          fence.position.set(px,py,z);fence.material=fenceSurface[building.type];fence.isPickable=false;return fence;
        };
        const parts:Mesh[]=[];
        if(!merged(neighbors.south))parts.push(makeFence("fence-south",1,0.09,x+0.5,y));
        if(!merged(neighbors.north))parts.push(makeFence("fence-north",1,0.09,x+0.5,y+1));
        if(!merged(neighbors.west))parts.push(makeFence("fence-west",0.09,1,x,y+0.5));
        if(!merged(neighbors.east))parts.push(makeFence("fence-east",0.09,1,x+1,y+0.5));
        buildingModels.set(building.id,parts);
      }
      }
      const activeAnimals=new Set(snapshot.animals.map(a=>a.id));
      for(const [id,parts] of animalModels) if(!activeAnimals.has(id)){parts.forEach(mesh=>mesh.dispose());animalModels.delete(id);animalGrowthScales.delete(id);}
      for(const animal of snapshot.animals){
        if(!animalModels.has(animal.id)){animalModels.set(animal.id,createAnimalPlaceholder(animal.id,animal.type));animalGrowthScales.set(animal.id,0);}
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
          const treasure=MeshBuilder.CreateBox("maze-treasure",{width:0.34,height:0.34,depth:0.3},scene);
          treasure.position.set(snapshot.maze.treasure[0]+0.5,snapshot.maze.treasure[1]+0.5,-0.46);
          treasure.material=treasureSurface;treasure.isPickable=false;mazeModels.set("treasure",treasure);
        }
      }
      const activeHives = new Set(snapshot.beehives.map(hive => hive.id));
      for (const [id, mesh] of hiveModels) if (!activeHives.has(id)) { mesh.dispose(); hiveModels.delete(id); }
      for (const hive of snapshot.beehives) {
        let mesh = hiveModels.get(hive.id);
        if (!mesh) {
          mesh = MeshBuilder.CreateBox("beehive-" + hive.id, { width: 0.48, height: 0.48, depth: 0.42 }, scene);
          mesh.material = beehiveSurface; mesh.isPickable = false;
          mesh.scaling.set(0.001, 0.001, 0.001);
          mesh.metadata = { appearanceScale: 0 };
          hiveModels.set(hive.id, mesh);
        }
        mesh.position.set(hive.position[0] + 0.5, hive.position[1] + 0.5, -0.24);
      }
      const activeBees = new Set(snapshot.bees.map(bee => bee.id));
      for (const [id, parts] of beeModels) if (!activeBees.has(id)) {
        parts.yellow[0].dispose(); parts.yellow[1].dispose(); parts.brown.dispose();
        beeModels.delete(id);
      }
      for (const bee of snapshot.bees) {
        let parts = beeModels.get(bee.id);
        if (!parts) {
          const first = MeshBuilder.CreateBox("bee-yellow-a-" + bee.id, { width: 0.2, height: 0.11, depth: 0.1 }, scene);
          const second = MeshBuilder.CreateBox("bee-yellow-b-" + bee.id, { width: 0.2, height: 0.11, depth: 0.1 }, scene);
          const body = MeshBuilder.CreateBox("bee-brown-" + bee.id, { width: 0.16, height: 0.12, depth: 0.11 }, scene);
          first.material = beeYellowSurface; second.material = beeYellowSurface; body.material = beeBrownSurface;
          first.isPickable = false; second.isPickable = false; body.isPickable = false;
          parts = { yellow: [first, second], brown: body }; beeModels.set(bee.id, parts);
        }

      }
    };
    const updateActors = () => {
      const deltaMs = Math.max(0, Math.min(scene.getEngine().getDeltaTime(), 50));
      const growthBlend = Math.min(1, deltaMs / 120);
      cropModels.forEach((parts, index) => {
        if (parts.length === 0) return;
        cropGrowthScales[index] += (cropGrowthTargets[index] - cropGrowthScales[index]) * growthBlend;
        const scale = 0.001 + 0.999 * cropGrowthScales[index];
        for (const part of parts) {
          const base = part.metadata?.cropBaseScale as readonly [number, number, number];
          part.scaling.set(base[0] * scale, base[1] * scale, base[2] * scale);
        }
      });
      for (const hive of hiveModels.values()) {
        const current = (hive.metadata?.appearanceScale as number | undefined) ?? 1;
        const next = current + (1 - current) * growthBlend;
        hive.metadata = { ...(hive.metadata ?? {}), appearanceScale: next };
        hive.scaling.set(next, next, next);
      }
      const live = farmState.getRenderState();
      const alpha = live.alpha;
      for (const animal of live.animals) {
        const parts = animalModels.get(animal.id);
        if (!parts) continue;
        const x = animal.previousX + (animal.x - animal.previousX) * alpha;
        const y = animal.previousY + (animal.y - animal.previousY) * alpha;
        const dx = animal.x - animal.previousX, dy = animal.y - animal.previousY;
        const angle = dx * dx + dy * dy > 1e-8 ? Math.atan2(dy, dx) : parts[0].rotation.z;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const targetGrowth = Math.max(0, Math.min(1, animal.growthProgress));
        const currentGrowth = animalGrowthScales.get(animal.id) ?? 0;
        const nextGrowth = currentGrowth + (targetGrowth - currentGrowth) * growthBlend;
        animalGrowthScales.set(animal.id, nextGrowth);
        const growthScale = 0.001 + 0.999 * nextGrowth;
        for (const mesh of parts) {
          const offset = mesh.metadata?.localOffset as readonly [number, number, number];
          const baseScale = mesh.metadata?.baseScale as readonly [number, number, number];
          mesh.position.set(x + offset[0] * cos - offset[1] * sin, y + offset[0] * sin + offset[1] * cos, -0.55 + offset[2]);
          mesh.scaling.set(baseScale[0] * growthScale, baseScale[1] * growthScale, baseScale[2] * growthScale);
          mesh.rotation.z = angle;
        }
      }
      for (const bee of live.bees) {
        const parts = beeModels.get(bee.id);
        if (!parts) continue;
        const x = bee.previousX + (bee.x - bee.previousX) * alpha;
        const y = bee.previousY + (bee.y - bee.previousY) * alpha;
        const dx = bee.x - bee.previousX, dy = bee.y - bee.previousY;
        const angle = dx * dx + dy * dy > 1e-8 ? Math.atan2(dy, dx) : parts.brown.rotation.z;
        const wingX = Math.cos(angle) * 0.12, wingY = Math.sin(angle) * 0.12;
        parts.yellow[0].position.set(x - wingX, y - wingY, -0.82);
        parts.yellow[1].position.set(x + wingX, y + wingY, -0.82);
        parts.brown.position.set(x, y, -0.82);
        parts.yellow[0].rotation.z = angle;
        parts.yellow[1].rotation.z = angle;
        parts.brown.rotation.z = angle;
      }
    };
    syncFarm();
    updateActors();
    scene.onBeforeRenderObservable.add(() => droneRenderer.syncDrones(dronesRef.current));
    scene.onBeforeRenderObservable.add(syncFarm);
    scene.onBeforeRenderObservable.add(updateActors);
    engine.runRenderLoop(() => scene.render());
    const onResize = () => { engine.resize(); notifyCameraChanged(); };
    window.addEventListener("resize", onResize);

    return () => {
      onDroneRendererRef.current?.(null);
      droneRenderer.dispose();
      cropModels.flat().forEach(mesh=>mesh.dispose());
      Object.values(entitySurface).forEach(surface=>surface.dispose());
      buildingModels.forEach(parts=>parts.forEach(mesh=>mesh.dispose())); animalModels.forEach(parts=>parts.forEach(mesh=>mesh.dispose())); mazeModels.forEach(mesh=>mesh.dispose());
      Object.values(fenceSurface).forEach(surface=>surface.dispose()); Object.values(animalSurface).forEach(surface=>surface.dispose()); Object.values(animalAccentSurface).forEach(surface=>surface.dispose());
      waterSurface.dispose(); mazeSurface.dispose(); treasureSurface.dispose();
      hiveModels.forEach(mesh => mesh.dispose());
      beeModels.forEach(parts => { parts.yellow[0].dispose(); parts.yellow[1].dispose(); parts.brown.dispose(); });
      beeModels.clear(); hiveModels.clear();
      beehiveSurface.dispose(); beeYellowSurface.dispose(); beeBrownSurface.dispose();
      soilSurface.dispose();
      onCameraBridge?.(null);
      cameraListeners.clear();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onDebugKeyDown, true);
      debugAxes.dispose();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointermove", updatePlotHover);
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
              {hoveredTile.entity.petals !== undefined && <div className="farm-hover-card__row"><span>Petals</span><strong>{hoveredTile.entity.petals}</strong></div>}
              {hoveredTile.entity.size !== undefined && <div className="farm-hover-card__row"><span>Cactus size</span><strong>{hoveredTile.entity.size}</strong></div>}
              <div className="farm-hover-card__row"><span>Pollinated</span><strong>{hoveredTile.entity.pollinated ? "Yes · 1.5× growth / 2× yield" : "No"}</strong></div>
            </>}
          </div>

          {hoveredBuilding && <div className="farm-hover-card__section">
            <div className="farm-hover-card__section-title">Animal shelter</div>
            <div className="farm-hover-card__row"><span>Building</span><strong>{hoveredBuilding.type}</strong></div>
            <div className="farm-hover-card__row"><span>Connected plots</span><strong>{hoveredBuilding.size}</strong></div>
            <div className="farm-hover-card__row"><span>Population</span><strong>{hoveredBuilding.population} / {hoveredBuilding.capacity}</strong></div>
            <div className="farm-hover-card__row"><span>Storage capacity</span><strong>{hoveredBuilding.storageCapacity}</strong></div>
            <div className="farm-hover-card__row"><span>Production efficiency</span><strong>{hoveredBuilding.productionEfficiency.toFixed(2)}×</strong></div>
            <div className="farm-hover-card__row"><span>Breeding efficiency</span><strong>{hoveredBuilding.reproductionEfficiency.toFixed(2)}×</strong></div>
            <div className="farm-hover-card__row"><span>Water puddle</span><strong>{hoveredBuilding.puddle ? `${hoveredBuilding.water} / 4` : "No"}</strong></div>
          </div>}

          {hoveredAnimals.length > 0 && <div className="farm-hover-card__section">
            <div className="farm-hover-card__section-title">Animals on this plot ({hoveredAnimals.length})</div>
            {hoveredAnimals.map(animal => <div className="farm-hover-card__actor" key={animal.id}>
              <strong>{animal.type} · {animal.stage}</strong>
              <div className="farm-hover-card__row"><span>Growth</span><strong>{Math.round(animal.growthProgress * 100)}%</strong></div>
              <div className="farm-hover-card__row"><span>Age</span><strong>{(animal.ageTicks / 20).toFixed(1)}s</strong></div>
              <div className="farm-hover-card__row"><span>Fed time left</span><strong>{(animal.fedTicks / 20).toFixed(1)}s</strong></div>
              <div className="farm-hover-card__row"><span>Breeding cooldown</span><strong>{(animal.reproductionCooldownTicks / 20).toFixed(1)}s</strong></div>
              <div className="farm-hover-card__row"><span>Thirsty</span><strong>{animal.thirsty ? "Yes" : "No"}</strong></div>
            </div>)}
          </div>}

          {hoveredBeehive && <div className="farm-hover-card__section">
            <div className="farm-hover-card__section-title">Beehive</div>
            <div className="farm-hover-card__row"><span>Honey stored</span><strong>{hoveredBeehive.honey} / 5</strong></div>
            <div className="farm-hover-card__row"><span>Bees</span><strong>{hoveredBees.length}</strong></div>
            {hoveredBees.map(bee => <div className="farm-hover-card__row" key={bee.id}><span>{bee.id}</span><strong>{bee.state.toLowerCase()}{bee.carryingPollen ? " · carrying pollen" : ""}</strong></div>)}
          </div>}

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

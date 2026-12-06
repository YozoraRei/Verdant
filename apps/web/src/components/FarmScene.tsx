import { useEffect, useRef, useState } from "react";
import {
  Camera, Color3, Color4, DirectionalLight, DynamicTexture, Engine,
  FreeCamera, HemisphericLight, Matrix, Mesh, MeshBuilder, Plane, type Ray, Scene,
  StandardMaterial, Vector3,
} from "@babylonjs/core";
import { createBabylonDroneRenderer, type DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import { DEFAULT_FARM_BOUNDS, type FarmSnapshot, type Position } from "../game-core/index.ts";

// Verdant world coordinates: X/Y form the farm ground plane; +Z points down, -Z points up.
export type WorldPoint = readonly [number, number, number];
export type ScreenPoint = { x: number; y: number; visible: boolean };
export type CameraBridge = {
  projectWorld(point: WorldPoint): ScreenPoint | null;
  screenToWorldOnGround(x: number, y: number): WorldPoint | null;
  subscribe(listener: () => void): () => void;
};
type FarmSceneProps = { farm: FarmSnapshot; className?: string; onCameraBridge?: (bridge: CameraBridge | null) => void; onDroneRenderer?: (renderer: DroneRenderer | null) => void; onScenePan?: (deltaX: number, deltaY: number) => void; onSceneZoom?: (factor: number, clientX: number, clientY: number) => void };

const TILE_SIZE = 1;
const TILE_PITCH = TILE_SIZE;
const SOIL_DEPTH = 5;
const STONE_Z_ZONE = SOIL_DEPTH * 0.2;
// The farm size comes from the game-core farm configuration (also used for boundary checks).
const GRID_WIDTH = DEFAULT_FARM_BOUNDS.width;
const GRID_HEIGHT = DEFAULT_FARM_BOUNDS.height;
const DRONE_Z = -1.35;
const CAMERA_ELEVATION = (120 * Math.PI) / 180;
const CAMERA_DISTANCE = 5;
const MIN_CAMERA_DISTANCE = 4.5;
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
      // Keep the entire stone inside the upper 20% of the soil, measured down from Z=0.
      const vertical = half + random() * (STONE_Z_ZONE - size);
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

  const stoneMaterials = [
    material(scene, "stone-warm-light", "#a39987"),
    material(scene, "stone-warm-mid", "#8f8574"),
    material(scene, "stone-warm-dark", "#756c5e"),
  ];
  const droneMaterial = material(scene, "drone-body", "#4d8580");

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
      // Keep the top grass clean; side stones are not intended to shadow this surface.
      grassLayer.receiveShadows = false;
      // Hover selection is intentionally based on the soil block, not the grass cap.
      grassLayer.isPickable = false;

      addPebbles(scene, id, centerX, centerY, stoneMaterials, {
        left: x === 0,
        right: x === GRID_WIDTH - 1,
        front: y === 0,
        back: y === GRID_HEIGHT - 1,
      });

    }
  }

  // The drone starts on tile [0, 0]; its logical position lives in game-core.
  const home = tileCenter([0, 0]);
  const drone = box(
    scene,
    "drone",
    { width: TILE_SIZE * 0.8, height: TILE_SIZE * 0.8, depth: 0.2 },
    new Vector3(home.x, home.y, DRONE_Z),
    droneMaterial,
  );
  // The drone is decorative and does not cast a shadow.
  return { drone };
}

export default function FarmScene({ farm, className, onCameraBridge, onDroneRenderer, onScenePan, onSceneZoom }: FarmSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const farmRef = useRef(farm);
  farmRef.current = farm;
  const [hoveredPlot, setHoveredPlot] = useState<{ x: number; y: number; left: number; top: number } | null>(null);
  const [debugVisible, setDebugVisible] = useState(false);
  const onScenePanRef = useRef(onScenePan);
  const onSceneZoomRef = useRef(onSceneZoom);
  const onDroneRendererRef = useRef(onDroneRenderer);
  onDroneRendererRef.current = onDroneRenderer;
  onScenePanRef.current = onScenePan;
  onSceneZoomRef.current = onSceneZoom;
  const hoveredTile = hoveredPlot ? farm.tiles[hoveredPlot.y * farm.bounds.width + hoveredPlot.x] : null;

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
    // Keep the 60-degree elevated view, positioning the camera on the +Y side.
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
      if (dragPointerId !== null) return;
      const rect = canvas.getBoundingClientRect();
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
      const left = Math.max(8, Math.min(rect.width - 258, event.clientX - rect.left + 14));
      const top = Math.max(8, Math.min(rect.height - 190, event.clientY - rect.top + 14));
      showPlotOutline(x * TILE_PITCH + TILE_PITCH / 2, y * TILE_PITCH + TILE_PITCH / 2);
      setHoveredPlot({ x, y, left, top });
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
      onSceneZoomRef.current?.(previousDistance / cameraDistance, event.clientX, event.clientY);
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

    const droneRenderer = createBabylonDroneRenderer(scene, world.drone, tileCenter);
    onDroneRendererRef.current?.(droneRenderer);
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
      wheat: material(scene, "model-wheat", "#c7a54a"),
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
    const hiveModels = new Map<string, Mesh>();
    const beeModels = new Map<string, { yellow: [Mesh, Mesh]; brown: Mesh }>();
    const beePreviousPositions = new Map<string, readonly [number, number]>();
    const buildingModels = new Map<string,Mesh[]>(), animalModels = new Map<string,Mesh[]>(), mazeModels = new Map<string,Mesh>();
    const createAnimalPart = (id:string, part:string, scale:readonly [number,number,number], offset:readonly [number,number,number], surface:StandardMaterial, boxShape=false) => {
      const mesh = boxShape
        ? MeshBuilder.CreateBox("animal-"+id+"-"+part,{width:1,height:1,depth:1},scene)
        : MeshBuilder.CreateSphere("animal-"+id+"-"+part,{diameter:1,segments:8},scene);
      mesh.scaling.set(scale[0],scale[1],scale[2]);
      mesh.position.set(offset[0],offset[1],offset[2]);
      mesh.metadata = { localOffset: offset };
      mesh.material=surface;mesh.isPickable=false;
      return mesh;
    };
    const createAnimalPlaceholder = (id:string,type:keyof typeof animalSurface):Mesh[] => {
      const parts:Mesh[]=[];
      const add=(part:string,scale:readonly [number,number,number],offset:readonly [number,number,number],surface=animalSurface[type],boxShape=false) => {
        parts.push(createAnimalPart(id,part,scale,offset,surface,boxShape));
      };
      if(type==="cow"){
        add("body",[0.42,0.27,0.25],[0,0,0]);
        add("head",[0.18,0.18,0.2],[0.23,0,-0.015]);
        add("muzzle",[0.1,0.12,0.09],[0.32,0,-0.045],animalAccentSurface.horn);
        add("horn-left",[0.045,0.045,0.11],[0.19,-0.09,0.11],animalAccentSurface.horn);
        add("horn-right",[0.045,0.045,0.11],[0.19,0.09,0.11],animalAccentSurface.horn);
        for(const [i,x] of [-0.14,0.14].entries())for(const [j,y] of [-0.085,0.085].entries())add("leg-"+i+"-"+j,[0.055,0.055,0.2],[x,y,-0.19],animalAccentSurface.dark,true);
      }else if(type==="sheep"){
        add("wool-core",[0.38,0.3,0.27],[0,0,0]);
        for(let i=0;i<5;i++){const angle=i*Math.PI*2/5;add("wool-"+i,[0.17,0.16,0.16],[Math.cos(angle)*0.16,Math.sin(angle)*0.12,0.025]);}
        add("face",[0.16,0.14,0.18],[0.22,0,-0.015],animalAccentSurface.dark);
        for(let i=0;i<4;i++)add("leg-"+i,[0.05,0.05,0.17],[i<2?-0.13:0.13,i%2===0?-0.09:0.09,-0.19],animalAccentSurface.dark,true);
      }else if(type==="pig"){
        add("body",[0.4,0.29,0.25],[0,0,0]);
        add("head",[0.2,0.2,0.2],[0.22,0,-0.015]);
        add("snout",[0.11,0.13,0.1],[0.33,0,-0.045],animalAccentSurface.beak);
        add("ear-left",[0.09,0.07,0.11],[0.16,-0.11,0.11]);
        add("ear-right",[0.09,0.07,0.11],[0.16,0.11,0.11]);
        for(let i=0;i<4;i++)add("leg-"+i,[0.055,0.055,0.17],[i<2?-0.13:0.13,i%2===0?-0.09:0.09,-0.18],animalAccentSurface.dark,true);
      }else if(type==="chicken"){
        add("body",[0.25,0.2,0.2],[-0.02,0,0]);
        add("head",[0.13,0.13,0.14],[0.13,0,-0.04]);
        add("beak",[0.09,0.07,0.06],[0.23,0,-0.055],animalAccentSurface.beak);
        add("comb",[0.055,0.055,0.09],[0.12,0,-0.15],animalAccentSurface.comb);
        add("wing-left",[0.13,0.07,0.11],[-0.02,-0.13,-0.015]);
        add("wing-right",[0.13,0.07,0.11],[-0.02,0.13,-0.015]);
        for(let i=0;i<2;i++)add("leg-"+i,[0.035,0.035,0.12],[0,i===0?-0.06:0.06,-0.17],animalAccentSurface.beak,true);
      }else{
        add("body",[0.29,0.22,0.2],[-0.02,0,0]);
        add("head",[0.15,0.15,0.15],[0.17,0,-0.025]);
        add("bill",[0.13,0.09,0.055],[0.27,0,-0.045],animalAccentSurface.beak,true);
        add("wing-left",[0.15,0.08,0.12],[-0.04,-0.14,0]);
        add("wing-right",[0.15,0.08,0.12],[-0.04,0.14,0]);
        add("tail",[0.1,0.1,0.09],[-0.2,0,-0.005]);
      }
      return parts;
    };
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
    const syncFarm = () => {
      const snapshot = farmRef.current;
      if (snapshot === previousSnapshot) return;
      previousSnapshot = snapshot;
      snapshot.tiles.forEach((tile,index) => {
        const x=index%snapshot.bounds.width, y=Math.floor(index/snapshot.bounds.width);
        const caps=groundCaps[y]?.[x];
        if (caps) { caps.grass.setEnabled(tile.ground==="grassland"); caps.soil.setEnabled(tile.ground==="soil"); caps.water.setEnabled(tile.ground==="water"); }
        const entity = tile.entity;
        const modelKey = entity ? [entity.type, entity.plantedAtTick, entity.mature, entity.petals ?? "", entity.size ?? "", entity.pollinated ?? false].join(":") : null;
        if (cropModelKeys[index] === modelKey) return;
        cropModelKeys[index] = modelKey;
        cropModels[index]?.forEach(mesh=>mesh.dispose());
        cropModels[index]=[];
        if (!entity) return;
        const cx=x+0.5, cy=y+0.5;
        const add=(mesh:Mesh,key:keyof typeof entitySurface,z:number) => { mesh.position.set(cx,cy,z); mesh.material=entitySurface[key]; mesh.isPickable=false; if(!entity.mature) mesh.scaling.scaleInPlace(0.78); cropModels[index].push(mesh); };
        const type=entity.type;
        if (type==="grass") { for(let i=0;i<4;i++){const m=MeshBuilder.CreateBox("grass-"+x+"-"+y+"-"+i,{width:0.05,height:0.3,depth:0.04},scene);m.rotation.x=-Math.PI/2;m.rotation.z=i*Math.PI/2;add(m,"grass",-0.28);} }
        else if (type==="bush") add(MeshBuilder.CreateSphere("bush-"+x+"-"+y,{diameter:0.62,segments:7},scene),"bush",-0.4);
        else if (type==="tree") { const trunk=MeshBuilder.CreateCylinder("tree-trunk-"+x+"-"+y,{height:0.72,diameter:0.15},scene);trunk.rotation.x=-Math.PI/2;add(trunk,"tree",-0.42);add(MeshBuilder.CreateSphere("tree-crown-"+x+"-"+y,{diameter:0.72,segments:7},scene),"tree",-0.82); }
        else if (type==="carrot") { const root=MeshBuilder.CreateCylinder("carrot-"+x+"-"+y,{height:0.55,diameterTop:0.03,diameterBottom:0.2},scene);root.rotation.x=-Math.PI/2;add(root,"carrot",-0.38); }
        else if (type==="wheat") { const stem=MeshBuilder.CreateCylinder("wheat-"+x+"-"+y,{height:0.58,diameter:0.045},scene);stem.rotation.x=-Math.PI/2;add(stem,"wheat",-0.42); }
        else if (type==="rice") { const stem=MeshBuilder.CreateCylinder("rice-"+x+"-"+y,{height:0.48,diameter:0.055},scene);stem.rotation.x=-Math.PI/2;add(stem,"rice",-0.4); }
        else if (type==="pumpkin"||type==="dead-pumpkin") add(MeshBuilder.CreateSphere("pumpkin-"+x+"-"+y,{diameter:0.62,segments:8},scene),"pumpkin",-0.42);
        else if (type==="sunflower") { const stem=MeshBuilder.CreateCylinder("sunflower-stem-"+x+"-"+y,{height:0.62,diameter:0.05},scene);stem.rotation.x=-Math.PI/2;add(stem,"grass",-0.42);add(MeshBuilder.CreateSphere("sunflower-head-"+x+"-"+y,{diameter:0.4,segments:7},scene),"sunflower",-0.76); }
        else if (type==="flower-red" || type==="flower-blue" || type==="flower-yellow") { const stem=MeshBuilder.CreateCylinder("flower-stem-"+x+"-"+y,{height:0.42,diameter:0.045},scene);stem.rotation.x=-Math.PI/2;add(stem,"grass",-0.34);add(MeshBuilder.CreateSphere("flower-head-"+x+"-"+y,{diameter:0.28,segments:8},scene),type,-0.58); }
        else if (type==="cactus") { const body=MeshBuilder.CreateCylinder("cactus-"+x+"-"+y,{height:0.72,diameter:0.22},scene);body.rotation.x=-Math.PI/2;add(body,"cactus",-0.48); }
      });
      const activeBuildings=new Set(snapshot.buildings.map(b=>b.id));
      for(const [id,parts] of buildingModels) if(!activeBuildings.has(id)){parts.forEach(mesh=>mesh.dispose());buildingModels.delete(id);}
      for(const building of snapshot.buildings){
        let parts=buildingModels.get(building.id);
        if(!parts){
          const x=building.position[0]+0.5,y=building.position[1]+0.5,z=-0.22;
          const makeFence=(part:string,width:number,height:number,px:number,py:number)=>{
            const fence=MeshBuilder.CreateBox("building-"+building.id+"-"+part,{width,height,depth:0.32},scene);
            fence.position.set(x+px,y+py,z);fence.material=fenceSurface[building.type];fence.isPickable=false;return fence;
          };
          // A barn/henhouse is one plot enclosed by four fence sides, not a solid 3D block.
          parts=[
            makeFence("fence-south",0.94,0.075,0,-0.46),
            makeFence("fence-north",0.94,0.075,0,0.46),
            makeFence("fence-west",0.075,0.94,-0.46,0),
            makeFence("fence-east",0.075,0.94,0.46,0),
          ];
          buildingModels.set(building.id,parts);
        }
      }
      const activeAnimals=new Set(snapshot.animals.map(a=>a.id));
      for(const [id,parts] of animalModels) if(!activeAnimals.has(id)){parts.forEach(mesh=>mesh.dispose());animalModels.delete(id);}
      for(const animal of snapshot.animals){
        let parts=animalModels.get(animal.id);
        if(!parts){parts=createAnimalPlaceholder(animal.id,animal.type);animalModels.set(animal.id,parts);}
        const building=snapshot.buildings.find(b=>b.id===animal.buildingId);
        if(building){
          const index=snapshot.animals.filter(a=>a.buildingId===animal.buildingId).findIndex(a=>a.id===animal.id);
          const cx=building.position[0]+0.5+((index%2)-0.5)*0.22;
          const cy=building.position[1]+0.5+(Math.floor(index/2)-0.5)*0.22;
          for(const mesh of parts){
            const offset=mesh.metadata?.localOffset as readonly [number,number,number];
            mesh.position.set(cx+offset[0],cy+offset[1],-0.55+offset[2]);
          }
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
          mesh.material = beehiveSurface; mesh.isPickable = false; hiveModels.set(hive.id, mesh);
        }
        mesh.position.set(hive.position[0] + 0.5, hive.position[1] + 0.5, -0.24);
      }
      const activeBees = new Set(snapshot.bees.map(bee => bee.id));
      for (const [id, parts] of beeModels) if (!activeBees.has(id)) {
        parts.yellow[0].dispose(); parts.yellow[1].dispose(); parts.brown.dispose();
        beeModels.delete(id); beePreviousPositions.delete(id);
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
        const [x, y] = bee.position;
        const previous = beePreviousPositions.get(bee.id);
        const angle = previous ? Math.atan2(y - previous[1], x - previous[0]) : 0;
        beePreviousPositions.set(bee.id, [x, y]);
        const dx = Math.cos(angle) * 0.12, dy = Math.sin(angle) * 0.12;
        parts.yellow[0].position.set(x - dx, y - dy, -0.82);
        parts.yellow[1].position.set(x + dx, y + dy, -0.82);
        parts.brown.position.set(x, y, -0.82);
        for (const mesh of [...parts.yellow, parts.brown]) mesh.rotation.z = angle;
      }
    };
    syncFarm();
    scene.onBeforeRenderObservable.add(syncFarm);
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
      beeModels.clear(); hiveModels.clear(); beePreviousPositions.clear();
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
        <aside className="farm-hover-card" style={{ left: hoveredPlot.left, top: hoveredPlot.top }} aria-live="polite">
          <div className="farm-hover-card__coordinates">x = {hoveredPlot.x} <span>·</span> y = {hoveredPlot.y}</div>
          <div className="farm-hover-card__row"><span>Entity</span><strong>{hoveredTile.entity?.type ?? "None"}</strong></div>
          <div className="farm-hover-card__row"><span>Ground</span><strong>{hoveredTile.ground}</strong></div>
          <div className="farm-hover-card__row"><span>Water</span><strong>{Math.round(hoveredTile.water * 100)}%</strong></div>
          {hoveredTile.entity && <>
            <div className="farm-hover-card__row"><span>Growth</span><strong>{hoveredTile.entity.mature ? "Mature" : "Growing"}</strong></div>
            <div className="farm-hover-card__row"><span>Planted tick</span><strong>{hoveredTile.entity.plantedAtTick}</strong></div>
            {hoveredTile.entity.petals !== undefined && <div className="farm-hover-card__row"><span>Petals</span><strong>{hoveredTile.entity.petals}</strong></div>}
            {hoveredTile.entity.size !== undefined && <div className="farm-hover-card__row"><span>Size</span><strong>{hoveredTile.entity.size}</strong></div>}
            {hoveredTile.entity.pollinated && <div className="farm-hover-card__row"><span>Pollination</span><strong>Yes · 1.5× growth / 2× yield</strong></div>}
            {debugVisible && hoveredTile.entity.growthRequired > 0 && (
              <div className="farm-hover-card__progress">
                <div className="farm-hover-card__row"><span>Progress</span><strong>{Math.min(100, Math.round(hoveredTile.entity.growthProgress / hoveredTile.entity.growthRequired * 100))}%</strong></div>
                <div className="farm-hover-card__track"><span style={{ width: Math.min(100, hoveredTile.entity.growthProgress / hoveredTile.entity.growthRequired * 100) + "%" }} /></div>
              </div>
            )}
          </>}
        </aside>
      )}
    </div>
  );
}

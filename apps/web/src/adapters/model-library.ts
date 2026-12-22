import { LoadAssetContainerAsync, TransformNode, type AssetContainer, type Scene } from "@babylonjs/core";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";
import { MODEL_FILES, type ModelKey } from "../config/models.ts";

/** Register lazy loader factories; the glTF implementation is imported only when a model is loaded. */
registerBuiltInLoaders();

/** Loads the manifest's .glb files and hands out copies. */
export function createModelLibrary(scene: Scene, onLoaded: () => void) {
  const containers = new Map<ModelKey, AssetContainer>();
  const entries = Object.entries(MODEL_FILES) as [ModelKey, string][];
  let disposed = false;

  if (entries.length) {
    void Promise.all(entries.map(async ([key, file]) => {
      try {
        const container = await LoadAssetContainerAsync(`/assets/models/${file}`, scene);
        if (disposed) container.dispose(); else containers.set(key, container);
      } catch (error) {
        console.warn(`[verdant] model "${key}" failed to load; keeping the placeholder`, error);
      }
    })).then(() => { if (!disposed) onLoaded(); })
      .catch(error => console.warn("[verdant] glTF loader unavailable", error));
  }

  return {
    has: (key: ModelKey) => containers.has(key),
    /** Node whose origin is the tile centre at ground level. */
    create(key: ModelKey): TransformNode {
      const root = new TransformNode(`model-${key}`, scene);
      // glTF is Y-up; Verdant's ground is XY with -Z up. Inner node turns X, outer node turns Z.
      const turn = new TransformNode(`model-${key}-turn`, scene);
      turn.parent = root;
      turn.rotation.z = Math.PI;
      const up = new TransformNode(`model-${key}-up`, scene);
      up.parent = turn;
      up.rotation.x = -Math.PI / 2;
      const copy = containers.get(key)!.instantiateModelsToScene(undefined, false, { doNotInstantiate: true });
      for (const node of copy.rootNodes) node.parent = up;
      // Animations are not played yet; dispose the clones so they do not pile up each time a crop is rebuilt.
      copy.animationGroups.forEach(group => group.dispose());
      copy.skeletons.forEach(skeleton => skeleton.dispose());
      for (const mesh of root.getChildMeshes()) mesh.isPickable = false;
      return root;
    },
    dispose() {
      disposed = true;
      containers.forEach(container => container.dispose());
      containers.clear();
    },
  };
}

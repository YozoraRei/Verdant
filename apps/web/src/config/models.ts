/**
 * 3D model manifest. A key listed in MODEL_FILES replaces the procedural placeholder; anything not listed keeps it.
 * Naming and authoring rules: public/assets/models/README.md.
 */
export type ModelKey =
  | "grass" | "bush" | "tree" | "carrot" | "dead-pumpkin"
  | "sunflower" | `sunflower-${number}`
  | "cactus" | `cactus-size-${number}`
  | "pumpkin-single" | "pumpkin-corner" | "pumpkin-edge" | "pumpkin-center" | "pumpkin-stem";

/** Example: "cactus-size-9": "cactus/cactus_size-9.glb" (paths are relative to /assets/models/). */
export const MODEL_FILES: Partial<Record<ModelKey, string>> = {};

export type Placement = { key: ModelKey; rotationZ: number; offsetX: number; offsetY: number; scale: number };
type CropLike = { type: string; size?: number | null; petals?: number | null };
type Tile = { localX: number; localY: number; side: number };

const QUARTER = Math.PI / 2;

/** Which piece of a merged pumpkin a tile draws. Corner and edge are authored facing low Y (corner: low X too). */
export function pumpkinPiece({ localX, localY, side }: Tile): { key: ModelKey; rotationZ: number } {
  const west = localX === 0, east = localX === side - 1, south = localY === 0, north = localY === side - 1;
  if (side <= 1) return { key: "pumpkin-single", rotationZ: 0 };
  if ((west || east) && (south || north)) return { key: "pumpkin-corner", rotationZ: QUARTER * (south ? (west ? 0 : 1) : (east ? 2 : 3)) };
  if (south || east || north || west) return { key: "pumpkin-edge", rotationZ: QUARTER * (south ? 0 : east ? 1 : north ? 2 : 3) };
  return { key: "pumpkin-center", rotationZ: 0 };
}

/** Returns the models to place on one tile, or null to use the procedural placeholder. */
export function resolveCropModel(entity: CropLike, tile: Tile, has: (key: ModelKey) => boolean): Placement[] | null {
  const place = (key: ModelKey, extra: Partial<Placement> = {}): Placement => ({ key, rotationZ: 0, offsetX: 0, offsetY: 0, scale: 1, ...extra });
  const first = (...keys: ModelKey[]) => keys.find(has);

  if (entity.type === "cactus") {
    const size = Math.max(0, Math.min(9, entity.size ?? 0));
    if (has(`cactus-size-${size}`)) return [place(`cactus-size-${size}`)];
    // One generic cactus: scale it so size stays readable, matching the placeholder's height range.
    return has("cactus") ? [place("cactus", { scale: 0.34 + (size / 9) * 0.66 })] : null;
  }
  if (entity.type === "sunflower") {
    const key = first(`sunflower-${entity.petals ?? 0}`, "sunflower");
    return key ? [place(key)] : null;
  }
  if (entity.type === "pumpkin") {
    const piece = pumpkinPiece(tile);
    if (!has(piece.key)) return null;
    // A merged set is all-or-nothing, so placeholder and model tiles never mix inside one pumpkin.
    if (tile.side > 1 && !(has("pumpkin-corner") && (tile.side < 3 || (has("pumpkin-edge") && has("pumpkin-center"))))) return null;
    const placements = [place(piece.key, { rotationZ: piece.rotationZ })];
    const stemTile = Math.floor((tile.side - 1) / 2);
    if (tile.side > 1 && has("pumpkin-stem") && tile.localX === stemTile && tile.localY === stemTile) {
      // The stem belongs to the whole pumpkin, so it sits at the merged centre.
      const offset = tile.side / 2 - stemTile - 0.5;
      placements.push(place("pumpkin-stem", { offsetX: offset, offsetY: offset }));
    }
    return placements;
  }
  const key = entity.type as ModelKey;
  return has(key) ? [place(key)] : null;
}

/**
 * Farm geometry shared by the game domain and the renderer.
 * Valid tile coordinates are 0 <= x < width and 0 <= y < height.
 */
export type FarmBounds = Readonly<{ width: number; height: number }>;

/**
 * The farm built by FarmScene and enforced by Game Core. 4x4 so that short loops are easy to follow
 * (on 2x2, three moves would bounce between two tiles). Must be square for get_world_size().
 */
export const DEFAULT_FARM_BOUNDS: FarmBounds = { width: 4, height: 4 };

export function assertValidBounds(bounds: FarmBounds): void {
  if (!Number.isInteger(bounds.width) || !Number.isInteger(bounds.height) || bounds.width < 1 || bounds.height < 1) {
    throw new RangeError(`Farm bounds must be positive integers, got ${bounds.width}x${bounds.height}`);
  }
}

export function isInsideFarm(x: number, y: number, bounds: FarmBounds): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < bounds.width && y < bounds.height;
}

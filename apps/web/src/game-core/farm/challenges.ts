import type { ItemId } from "./items.ts";

export type ChallengeProgress = Readonly<{
  harvested: Readonly<Partial<Record<ItemId, number>>>;
  /** Largest single harvest per item, before scarecrow boosts. */
  best: Readonly<Partial<Record<ItemId, number>>>;
  nQueensSolved: boolean;
}>;

export type Challenge = Readonly<{ id: string; title: string; goal: string; after?: string; done: (p: ChallengeProgress) => boolean }>;

const total = (item: ItemId, n: number) => (p: ChallengeProgress) => (p.harvested[item] ?? 0) >= n;
const single = (item: ItemId, n: number) => (p: ChallengeProgress) => (p.best[item] ?? 0) >= n;

export const CHALLENGES: readonly Challenge[] = [
  { id: "hay", title: "Cỏ khô", goal: "Thu hoạch 50 hay bằng vòng lặp.", done: total("hay", 50) },
  { id: "wood", title: "Lấy gỗ", goal: "Thu hoạch 100 wood; xen kẽ tree và bush.", after: "hay", done: total("wood", 100) },
  { id: "carrot", title: "Cà rốt", goal: "Thu hoạch 100 carrot.", after: "wood", done: total("carrot", 100) },
  { id: "pumpkin", title: "Bí khổng lồ", goal: "Một lần thu ít nhất 27 pumpkin (khối 3×3); trồng lại bí chết.", after: "carrot", done: single("pumpkin", 27) },
  { id: "sunflower", title: "Hoa mặt trời", goal: "Nhận thưởng power: từ 10 bông, thu bông nhiều cánh nhất.", after: "pumpkin", done: single("power", 8) },
  { id: "cactus", title: "Sắp xếp xương rồng", goal: "Một lần thu ít nhất 16 cactus bằng measure() và swap().", after: "sunflower", done: single("cactus", 16) },
  { id: "maze", title: "Mê cung", goal: "Thu ít nhất 16 gold từ kho báu.", after: "cactus", done: single("gold", 16) },
  { id: "n-queens", title: "N-Queens (riêng của VERDANT)", goal: "N bù nhìn không tấn công nhau trên nông trại N×N.", done: p => p.nQueensSolved },
];

/** Adds newly met challenges; a challenge only counts once its prerequisite is complete. */
export function completeChallenges(done: Set<string>, progress: ChallengeProgress): void {
  for (const c of CHALLENGES) if ((!c.after || done.has(c.after)) && c.done(progress)) done.add(c.id);
}

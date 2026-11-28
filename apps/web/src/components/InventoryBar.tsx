import type { CSSProperties } from "react";

export type InventoryResourceId =
  | "hay"
  | "wood"
  | "carrot"
  | "pumpkin"
  | "cactus"
  | "gold"
  | "bone"
  | "power"
  | "water"
  | "fertilizer"
  | "weird-substance";

type ResourceDefinition = {
  id: InventoryResourceId;
  name: string;
  icon: string;
};

const RESOURCES: ResourceDefinition[] = [
  { id: "hay", name: "Hay", icon: "🌾" },
  { id: "wood", name: "Wood", icon: "🪵" },
  { id: "carrot", name: "Carrot", icon: "🥕" },
  { id: "pumpkin", name: "Pumpkin", icon: "🎃" },
  { id: "cactus", name: "Cactus", icon: "🌵" },
  { id: "gold", name: "Gold", icon: "🪙" },
  { id: "bone", name: "Bone", icon: "🦴" },
  { id: "power", name: "Power", icon: "⚡" },
  { id: "water", name: "Water", icon: "💧" },
  { id: "fertilizer", name: "Fertilizer", icon: "🧪" },
  { id: "weird-substance", name: "Weird Substance", icon: "🧬" },
];

type InventoryBarProps = {
  unlockedResources: readonly InventoryResourceId[];
  amounts: Partial<Record<InventoryResourceId, number>>;
};

function formatAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "0";
  if (amount >= 1_000_000_000) return `${trimZeros(amount / 1_000_000_000)}B`;
  if (amount >= 1_000_000) return `${trimZeros(amount / 1_000_000)}M`;
  if (amount >= 1_000) return `${trimZeros(amount / 1_000)}K`;
  return Math.floor(amount).toLocaleString("en-US");
}

function trimZeros(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

export default function InventoryBar({ unlockedResources, amounts }: InventoryBarProps) {
  const unlocked = new Set(unlockedResources);

  return (
    <aside className="inventory-bar" aria-label="Inventory">
      {RESOURCES.filter((resource) => unlocked.has(resource.id)).map((resource) => {
        const amount = formatAmount(amounts[resource.id] ?? 0);
        return (
          <div
            className="inventory-bar__item"
            key={resource.id}
            title={resource.name}
            aria-label={`${resource.name}: ${amount}`}
          >
            <span className="inventory-bar__icon" aria-hidden="true">{resource.icon}</span>
            <strong className="inventory-bar__amount">{amount}</strong>
          </div>
        );
      })}
    </aside>
  );
}

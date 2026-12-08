import { useState } from "react";
import type { ItemId } from "../game-core/index.ts";

type ResourceDefinition = { id: ItemId; name: string; icon: string };
const RESOURCES: ResourceDefinition[] = [
  { id: "hay", name: "Hay", icon: "🌾" }, { id: "rice", name: "Rice", icon: "🍚" },
  { id: "wood", name: "Wood", icon: "🪵" }, { id: "carrot", name: "Carrot", icon: "🥕" },
  { id: "pumpkin", name: "Pumpkin", icon: "🎃" }, { id: "cactus", name: "Cactus", icon: "🌵" },
  { id: "gold", name: "Gold", icon: "🪙" }, { id: "bone", name: "Bone", icon: "🦴" },
  { id: "power", name: "Power", icon: "⚡" }, { id: "water", name: "Water", icon: "💧" },
  { id: "fertilizer", name: "Fertilizer", icon: "💩" }, { id: "weird-substance", name: "Weird Substance", icon: "🧪" },
  { id: "honey", name: "Honey", icon: "🍯" }, { id: "milk", name: "Milk", icon: "🥛" },
  { id: "wool", name: "Wool", icon: "🧶" }, { id: "eggs", name: "Eggs", icon: "🥚" },
  { id: "beef", name: "Beef", icon: "🥩" }, { id: "mutton", name: "Mutton", icon: "🍖" },
  { id: "pork", name: "Pork", icon: "🥓" }, { id: "chicken-meat", name: "Chicken Meat", icon: "🍗" },
  { id: "duck-meat", name: "Duck Meat", icon: "🦆" },
];
type Props = { amounts: Partial<Record<ItemId, number>> };
function formatAmount(amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) return "0";
  const fmt = (value: number) => value.toFixed(2).replace(/\.?0+$/, "");
  if (amount >= 1_000_000_000) return `${fmt(amount / 1_000_000_000)}B`;
  if (amount >= 1_000_000) return `${fmt(amount / 1_000_000)}M`;
  if (amount >= 1_000) return `${fmt(amount / 1_000)}K`;
  return fmt(amount);
}
export default function InventoryBar({ amounts }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <aside className="inventory-compact" aria-label="Inventory resources">
        {RESOURCES.map(resource => (
          <div className="inventory-compact__item" key={resource.id} title={resource.name} aria-label={`${resource.name}: ${formatAmount(amounts[resource.id] ?? 0)}`}>
            <span aria-hidden="true">{resource.icon}</span>
            <strong>{formatAmount(amounts[resource.id] ?? 0)}</strong>
          </div>
        ))}
      </aside>
      <aside className={`inventory-drawer${open ? " is-open" : ""}`} aria-label="Inventory">
        <button className="inventory-drawer__toggle" type="button" aria-label={open ? "Close inventory" : "Open inventory"} aria-expanded={open} onClick={() => setOpen(value => !value)}>
          <span aria-hidden="true">{open ? "‹" : "›"}</span><small>ITEMS</small>
        </button>
        <div className="inventory-drawer__panel" aria-hidden={!open}>
          <header className="inventory-drawer__header">
            <div><strong>Inventory</strong><span>{RESOURCES.length} items & resources</span></div>
            <button type="button" aria-label="Close inventory" onClick={() => setOpen(false)}>×</button>
          </header>
          <div className="inventory-drawer__grid">
            {RESOURCES.map(resource => {
              const amount = formatAmount(amounts[resource.id] ?? 0);
              return <div className="inventory-drawer__item" key={resource.id} title={resource.name}>
                <span className="inventory-drawer__icon" aria-hidden="true">{resource.icon}</span>
                <span className="inventory-drawer__name">{resource.name}</span>
                <strong className="inventory-drawer__amount">{amount}</strong>
              </div>;
            })}
          </div>
        </div>
      </aside>
    </>
  );
}

import { useSyncExternalStore } from "react";
import { CHALLENGES } from "../game-core/farm/challenges.ts";
import type { FarmState } from "../game-core/farm/farm-state.ts";

export function ChallengePanel({ farm }: { farm: FarmState }) {
  const completed = useSyncExternalStore(farm.subscribe, () => farm.completedChallenges);
  const done = new Set(completed.split(","));
  return (
    <details style={{ position: "fixed", top: 8, right: 8, zIndex: 20, maxWidth: "min(320px, 80vw)", maxHeight: "60vh", overflow: "auto", padding: 8, borderRadius: 8, background: "#1e2a1eee", color: "#eef5e6", fontSize: 13 }}>
      <summary>Thử thách {CHALLENGES.filter(c => done.has(c.id)).length}/{CHALLENGES.length}</summary>
      {CHALLENGES.map(c => {
        const locked = c.after !== undefined && !done.has(c.after);
        return <p key={c.id} style={{ opacity: locked ? 0.5 : 1 }}>{done.has(c.id) ? "✅" : locked ? "🔒" : "⬜"} <b>{c.title}</b><br />{c.goal}</p>;
      })}
    </details>
  );
}

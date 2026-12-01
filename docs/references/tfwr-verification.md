# TFWR fidelity: verification matrix

Sources (accessed 2026-12-01): TFWR wiki (thefarmerwasreplaced.wiki.gg) pages Tooltips Code, Entities, Items, Unlocks, Plant growth, Entity Planting Costs, Pumpkins, Cactus, Trees, Sunflowers, Carrots, Grass, Watering, Polyculture, Execution Details, Timing. Community sources were used only to cross-check (Steam guides).

## Verified and implemented
API names/parameters/returns/tick costs; Entities/Grounds/Items/Unlocks members; growth ranges; planting-cost table; ground rules; tree 5 wood + neighbour slowdown; pumpkin 20% death, dead-pumpkin rules, n^3 / 6n^2 giant yield; cactus sizes 0-9, sorted-chain rule, n^2 yield, wiki example grids; sunflower 7-15 petals, 8x bonus with >=10 flowers; water (0-1, 1x-5x, 0.25/tank, 1%/s drying, 1 tank/10 s); fertilizer -2 s; power (2x speed, 6000 ticks each); 400 ticks/s.

## Implemented but partly unverified (flagged in `EntityDefinition.unverified` or here)
- Base yields not on the wiki: grass 1 hay (inferred from "100%"), bush 1 wood, carrot 1, sunflower 1 power.
- `plantCost` for carrot and pumpkin: the wiki's code-derived table (512) conflicts with the wiki's own get_cost() example.
- Planting over the grass cover replaces it; tilling clears the tile; fertilizer on an empty/grown tile returns False without being consumed; watering clamps at 1.
- Giant pumpkins: wiki only states the all-ripe-square case; non-square layouts use a greedy largest-square split. `measure()` on pumpkins returns a shared group number (the wiki only says "mysterious number").
- Sunflower: "the next harvest also pays no bonus" is implemented as one skipped bonus.
- Adjacency (trees, cactus, pumpkin) does not wrap; `measure(direction)` and `swap` do wrap like `move`.
- Unlock gating of `measure`, `swap`, `can_move`, `num_unlocked` and item unlocks is inferred; fertilizer income amount is assumed 1.
- Drying has no random variance.

## Not implemented
Polyculture/`get_companion` (candidate set and multiplier semantics unclear), multi-drone, mazes/Hedge/Treasure, dinosaurs/Apple, infection, hats, `clear/reset/set_world_size/set_execution_speed/unlock/simulate`, upgrade levels, special soils (Loam).

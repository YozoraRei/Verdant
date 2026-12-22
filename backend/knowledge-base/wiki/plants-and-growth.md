# TFWR plants and growth reference

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Plant_Growth
Related pages: https://thefarmerwasreplaced.wiki.gg/wiki/Grass ; https://thefarmerwasreplaced.wiki.gg/wiki/Trees ; https://thefarmerwasreplaced.wiki.gg/wiki/Carrots ; https://thefarmerwasreplaced.wiki.gg/wiki/Pumpkins ; https://thefarmerwasreplaced.wiki.gg/wiki/Sunflowers ; https://thefarmerwasreplaced.wiki.gg/wiki/Cactus

## General guidance

Plant growth is affected by the entity type and farm conditions. Consult the individual entity page for exact growth, planting and harvest rules. Verdant's current implementation stores growth ranges and entity behavior in `apps/web/src/game-core/farm/farm-entities.ts` and applies lifecycle rules in `farm-state.ts`.

## Watering

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Watering

The ground water level ranges from 0 to 1. Growth speed scales from 1x at water level 0 to 5x at level 1. Water dries over time; the wiki describes average loss and random variance. The wiki describes a water tank as adding 0.25 water and passive water income after the Watering unlock. Verdant's implementation uses a deterministic decay approximation; do not describe that as exact random TFWR behavior.

## Trees

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Trees

Tree growth is slowed by neighboring trees. Verdant currently encodes a slowdown factor for directly adjacent trees; refer to source for the exact simulated adjacency rule.

## Pumpkins

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Pumpkins

Pumpkins can die when reaching maturity and adjacent ripe pumpkins can form a giant pumpkin. Verdant has explicit grouping/yield logic, but its verification notes warn that behavior outside the documented all-ripe square case needs focused testing.

## Sunflowers

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Sunflowers

Sunflowers have petal counts; harvesting the sunflower with the most petals while at least 10 sunflowers are present can trigger an 8x Power bonus. Verdant encodes a 7–15 petal range, a 10-flower threshold and an 8x multiplier. Some follow-up behavior remains marked for verification.

## Cacti

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Cactus

Cacti have sizes and are harvested in sorted chains. Verdant encodes cactus sizes 0–9 and a chain-yield rule. Check current `farm-state.ts` and tests for the implemented ordering and edge cases.

## Important uncertainty

The Verdant verification matrix explicitly marks some base yields, carrot/pumpkin planting costs, fertilizer passive-income amount, and edge cases as unverified. Do not present these values as confirmed TFWR parity merely because a value exists in code.

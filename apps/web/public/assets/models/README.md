# Crop models

## Adding a model
1. Export a `.glb` (textures embedded) into `crops/`, `cactus/` or `pumpkin/`.
2. Add one line to `MODEL_FILES` in `src/config/models.ts`.
Anything not listed keeps its current placeholder.

## Authoring rules
- 1 unit = 1 tile. Origin at the tile centre on the ground.
- Blender default glTF export (+Y up). Blender's top view matches the game's top view; Blender -Y is the near side.
- Apply all transforms before export.

## Names (key = file)
| Key | File |
| --- | --- |
| grass, bush, tree, carrot | crops/<key>.glb |
| sunflower, or sunflower-7 … sunflower-15 (petal count) | crops/sunflower[_petals-N].glb |
| dead-pumpkin | pumpkin/dead-pumpkin.glb |
| cactus (generic, scaled by size) | cactus/cactus.glb |
| cactus-size-0 … cactus-size-9 (wins over generic) | cactus/cactus_size-N.glb |
| pumpkin-single | pumpkin/pumpkin_single.glb |
| pumpkin-corner, -edge, -center, -stem | pumpkin/pumpkin_<piece>.glb |

Several cactus shapes are supported per size (one model per size value).

## Pumpkin tiling
Each piece fills one tile. Include the outer margin (about 0.21) in the mesh and run inner sides to the tile border.
- corner: outer sides face Blender -X and -Y. The game rotates it for the other three corners.
- edge: outer side faces -Y. Rotated for the other three sides.
- center: interior tiles (3x3 and larger). stem (optional): placed once at the middle of a merged pumpkin.
- A merged pumpkin uses models only if every piece it needs exists (2x2: corner; 3x3+: corner, edge, center).

Not yet swappable: drones, hats, scarecrow, apple, dinosaur body, maze walls, treasure.

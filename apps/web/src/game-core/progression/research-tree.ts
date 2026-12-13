/**
 * Research tree: the single source of truth for what can be unlocked and in which order.
 * The UI renders it and the Game API Registry references node ids from here.
 *
 * Language-feature nodes (Loops, Variables, Functions, Lists, Dictionaries, Operators,
 * Import, Utilities, Debug) are lessons/display-only: Verdant never locks standard Python syntax,
 * and their descriptions must not claim to unlock it (enforced by a test).
 * They still exist in the tree as progression milestones and prerequisites for other nodes.
 * `cost` is the player-facing resource price parsed by ProgressionState; language nodes never gate Python syntax.
 */
export type ResearchNodeDefinition = Readonly<{
  id: string;
  label: string;
  description: string;
  cost: string;
  code: string;
}>;

export const RESEARCH_NODES: readonly ResearchNodeDefinition[] = [
  { id: "Loops", label: "Loops", description: "Starting point of the tree. Python loops (for, while) are plain Python and always available.", cost: "Free", code: "for / while" },
  { id: "Speed", label: "Speed", description: "Increases Drone movement and movement-action throughput by 1.5×.", cost: "20 Hay", code: "move()" },
  { id: "Grass", label: "Grass", description: "Unlocks harvesting and doubles Hay yield from Grass (provisional Verdant balance).", cost: "100 Hay", code: "harvest()" },
  { id: "Expand", label: "Expand", description: "Unlocks Drone movement across the starter farm grid.", cost: "30 Hay", code: "move()" },
  { id: "Plant", label: "Plant", description: "Unlocks crop planting and beehive construction.", cost: "50 Hay", code: "plant()" },
  { id: "Carrots", label: "Carrots", description: "Unlocks soil preparation and carrot planting.", cost: "50 Wood", code: "carrot" },
  { id: "Debug", label: "Debug", description: "Lesson: print() is always available and shows its output in the editor console.", cost: "50 Hay + 50 Wood", code: "print()" },
  { id: "Operators", label: "Operators", description: "Lesson: arithmetic, comparison and logic operators are always available. Opens the Senses branch.", cost: "150 Hay + 10 Wood", code: "1 + 1" },
  { id: "Watering", label: "Watering", description: "Unlocks water use and passive Water supply.", cost: "50 Wood", code: "Items.Water" },
  { id: "Trees", label: "Trees", description: "Unlocks Tree planting and tree-neighbor growth interactions.", cost: "50 Wood + 70 Carrot", code: "tree" },
  { id: "Timing", label: "Timing", description: "Unlocks world-time and Run execution-unit queries.", cost: "1,000 Pumpkin", code: "get_time()" },
  { id: "Senses", label: "Senses", description: "Unlocks queries for Drone position, ground, entities and harvest readiness.", cost: "100 Hay", code: "can_harvest()" },
  { id: "Variables", label: "Variables", description: "Lesson: variables are plain Python and always available.", cost: "35 Carrot", code: "x = 1" },
  { id: "Fertilizer", label: "Fertilizer", description: "Unlocks fertilizer use and passive Fertilizer supply.", cost: "500 Wood", code: "Items.Fertilizer" },
  { id: "Sunflowers", label: "Sunflowers", description: "Unlocks Sunflower planting and Power generation.", cost: "500 Carrot", code: "sunflower" },
  { id: "Pumpkins", label: "Pumpkins", description: "Unlocks Pumpkin planting and giant-pumpkin growth and harvest rules.", cost: "500 Wood + 200 Carrot", code: "pumpkin" },
  { id: "Megafarm", label: "Megafarm", description: "Unlocks multiple Drones working in parallel on the shared farm.", cost: "1,000 Pumpkin", code: "spawn_drone()" },
  { id: "Lists", label: "Lists", description: "Lesson: lists are plain Python and always available.", cost: "500 Carrot", code: "[]" },
  { id: "Functions", label: "Functions", description: "Lesson: defining your own functions with def is always available.", cost: "40 Carrot", code: "def" },
  { id: "Cactus", label: "Cactus", description: "Unlocks Cactus planting, size sensing and sorted-chain harvesting.", cost: "5,000 Pumpkin", code: "cactus" },
  { id: "Mazes", label: "Mazes", description: "Unlocks maze generation and Treasure recovery using Weird Substance.", cost: "1,000 Weird Substance", code: "Items.Weird_Substance" },
  { id: "Dictionaries", label: "Dictionaries", description: "Lesson: dictionaries and sets are plain Python and always available.", cost: "2,500 Pumpkin", code: "{}" },
  { id: "Import", label: "Import", description: "Workspace-only imports are supported; arbitrary standard-library and external imports remain restricted.", cost: "80 Carrot", code: "import" },
  { id: "Utilities", label: "Utilities", description: "Lesson: built-ins such as min(), max() and abs() are always available. random() is not available yet.", cost: "1,000 Pumpkin", code: "min() max()" },
  { id: "Costs", label: "Costs", description: "Unlocks get_cost(thing) for inspecting planting and research costs.", cost: "2,500 Pumpkin", code: "get_cost()" },
  { id: "Auto_Unlock", label: "Auto Unlock", description: "Unlocks the unlock() Game API so programs can purchase research nodes.", cost: "5,000 Pumpkin", code: "unlock(Unlocks.Carrots)" },
];

/** [parent, child] pairs. Every node except the root has exactly one parent. */
export const RESEARCH_EDGES: ReadonlyArray<readonly [string, string]> = [
  ["Loops", "Speed"], ["Loops", "Grass"],
  ["Speed", "Expand"], ["Speed", "Plant"],
  ["Plant", "Carrots"], ["Plant", "Debug"], ["Plant", "Operators"],
  ["Debug", "Timing"],
  ["Carrots", "Watering"], ["Carrots", "Trees"],
  ["Operators", "Senses"], ["Operators", "Variables"],
  ["Watering", "Fertilizer"], ["Watering", "Sunflowers"],
  ["Trees", "Pumpkins"],
  ["Variables", "Lists"], ["Variables", "Functions"],
  ["Pumpkins", "Cactus"], ["Fertilizer", "Mazes"], ["Mazes", "Megafarm"],
  ["Lists", "Dictionaries"],
  ["Functions", "Import"], ["Functions", "Utilities"],
  ["Dictionaries", "Costs"], ["Costs", "Auto_Unlock"],
];

/** Nodes that teach plain Python. They never gate language features. */
export const LANGUAGE_LESSON_NODE_IDS: readonly string[] = [
  "Loops", "Debug", "Operators", "Variables", "Lists", "Functions", "Dictionaries", "Import", "Utilities",
];

export const RESEARCH_ROOT_ID = "Loops";

export function researchParentOf(nodeId: string): string | null {
  return RESEARCH_EDGES.find(([, child]) => child === nodeId)?.[0] ?? null;
}

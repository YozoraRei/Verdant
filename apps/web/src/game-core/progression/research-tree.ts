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
  { id: "Speed", label: "Speed", description: "Increases the speed of both the drone and code execution.", cost: "20 Hay", code: "set_speed()" },
  { id: "Grass", label: "Grass", description: "Increases the yield of grass.", cost: "100 Hay", code: "harvest()" },
  { id: "Expand", label: "Expand", description: "Expands the farm land and unlocks movement. Further upgrades expand the farm and clear it.", cost: "30 Hay", code: "move()" },
  { id: "Plant", label: "Plant", description: "Unlocks planting.", cost: "50 Hay", code: "plant()" },
  { id: "Carrots", label: "Carrots", description: "Till the soil and plant carrots. Upgrades increase carrot yield and cost.", cost: "50 Wood", code: "carrot" },
  { id: "Debug", label: "Debug", description: "Lesson: print() is always available and shows its output in the editor console.", cost: "50 Hay + 50 Wood", code: "print()" },
  { id: "Operators", label: "Operators", description: "Lesson: arithmetic, comparison and logic operators are always available. Opens the Senses branch.", cost: "150 Hay + 10 Wood", code: "1 + 1" },
  { id: "Watering", label: "Watering", description: "Water the plants to make them grow faster. Upgrades provide more water.", cost: "50 Wood", code: "water()" },
  { id: "Trees", label: "Trees", description: "Unlocks trees. Upgrades increase the yield of bushes and trees.", cost: "50 Wood + 70 Carrot", code: "tree" },
  { id: "Debug_2", label: "Debug_2", description: "Functions to temporarily slow down the execution and make the farm smaller.", cost: "500 Gold", code: "debug()" },
  { id: "Timing", label: "Timing", description: "It's about time!", cost: "1,000 Pumpkin", code: "get_time()" },
  { id: "Senses", label: "Senses", description: "The drone can see what's under it and where it is.", cost: "100 Hay", code: "can_harvest()" },
  { id: "Variables", label: "Variables", description: "Lesson: variables are plain Python and always available.", cost: "35 Carrot", code: "x = 1" },
  { id: "Fertilizer", label: "Fertilizer", description: "Grow plants instantly. Upgrades provide more fertilizer.", cost: "500 Wood", code: "fertilize()" },
  { id: "Sunflowers", label: "Sunflowers", description: "Unlocks sunflowers and power. Upgrades increase the power gained from sunflowers.", cost: "500 Carrot", code: "sunflower" },
  { id: "Pumpkins", label: "Pumpkins", description: "Unlocks pumpkins. Upgrades increase the yield and cost of pumpkins.", cost: "500 Wood + 200 Carrot", code: "pumpkin" },
  { id: "Simulation", label: "Simulation", description: "Test faster and under reproducible conditions.", cost: "5,000 Gold", code: "simulate()" },
  { id: "Megafarm", label: "Megafarm", description: "Unlocks multiple Drones working in parallel on the shared farm.", cost: "1,000 Pumpkin", code: "spawn_drone()" },
  { id: "Lists", label: "Lists", description: "Lesson: lists are plain Python and always available.", cost: "500 Carrot", code: "[]" },
  { id: "Functions", label: "Functions", description: "Lesson: defining your own functions with def is always available.", cost: "40 Carrot", code: "def" },
  { id: "Cactus", label: "Cactus", description: "Unlocks cactus. Upgrades increase the yield and cost of cactus.", cost: "5,000 Pumpkin", code: "cactus" },
  { id: "Dinosaurs", label: "Dinosaurs", description: "Unlocks majestic ancient creatures. Upgrades increase the yield and cost of dinosaurs.", cost: "2,000 Cactus", code: "dinosaur" },
  { id: "Mazes", label: "Mazes", description: "Unlocks a maze with a treasure in the middle. Upgrades increase treasure gold and the weird substance needed to spawn a maze.", cost: "1,000 Weird Substance", code: "maze" },
  { id: "Leaderboard", label: "Leaderboard", description: "Enter the leaderboard for the fastest times.", cost: "2,000,000 Bone + 1,000,000 Gold", code: "rank()" },
  { id: "Dictionaries", label: "Dictionaries", description: "Lesson: dictionaries and sets are plain Python and always available.", cost: "2,500 Pumpkin", code: "{}" },
  { id: "Import", label: "Import", description: "Lesson placeholder. Importing modules is disabled in Verdant; use the Game API instead.", cost: "80 Carrot", code: "import" },
  { id: "Utilities", label: "Utilities", description: "Lesson: built-ins such as min(), max() and abs() are always available. random() is not available yet.", cost: "1,000 Pumpkin", code: "min() max()" },
  { id: "Polyculture", label: "Polyculture", description: "Use companion planting to increase the yield. Upgrades increase the yield multiplier.", cost: "3,000 Pumpkin", code: "companion" },
  { id: "Costs", label: "Costs", description: "Allows access to the cost of things.", cost: "2,500 Pumpkin", code: "get_cost()" },
  { id: "Auto_Unlock", label: "Auto_Unlock", description: "Automatically unlock things.", cost: "5,000 Pumpkin", code: "auto_unlock()" },
];

/** [parent, child] pairs. Every node except the root has exactly one parent. */
export const RESEARCH_EDGES: ReadonlyArray<readonly [string, string]> = [
  ["Loops", "Speed"], ["Loops", "Grass"],
  ["Speed", "Expand"], ["Speed", "Plant"],
  ["Plant", "Carrots"], ["Plant", "Debug"], ["Plant", "Operators"],
  ["Carrots", "Watering"], ["Carrots", "Trees"],
  ["Debug", "Debug_2"], ["Debug", "Timing"],
  ["Operators", "Senses"], ["Operators", "Variables"],
  ["Watering", "Fertilizer"], ["Watering", "Sunflowers"],
  ["Trees", "Pumpkins"],
  ["Timing", "Simulation"], ["Mazes", "Megafarm"],
  ["Variables", "Lists"], ["Variables", "Functions"],
  ["Pumpkins", "Cactus"], ["Cactus", "Dinosaurs"], ["Fertilizer", "Mazes"],
  ["Simulation", "Leaderboard"],
  ["Lists", "Dictionaries"],
  ["Functions", "Import"], ["Functions", "Utilities"],
  ["Pumpkins", "Polyculture"],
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

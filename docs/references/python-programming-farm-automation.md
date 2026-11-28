# Python-like Programming & Function-based Farm Automation References

> Research track: M1 — Research & Architecture  
> Scope: public repositories that let players write Python or Python-like programs and call game-provided functions to control a robot, drone, or simulated farm.  
> Checked: 2026-11-28

## 1. Research objective

This supplement narrows the Game Engine research toward the programming experience of *The Farmer Was Replaced*:

- Players write code with familiar constructs such as variables, `if`, `for`, `while`, and user-defined functions.
- The game exposes a domain-specific API such as `move()`, `harvest()`, `plant()`, or `can_harvest()`.
- Function calls cause observable actions in a grid/farm/factory world.
- Execution can be observed, stopped, stepped, or constrained by the game.
- Learning content can unlock language features and APIs progressively.

The references below are research material, not an adoption decision. No external source code or assets are copied into Verdant.

## 2. Repository shortlist

### 2.1 Code Farm

- **Repository:** [Visa-Aliso/codefarm](https://github.com/Visa-Aliso/codefarm)
- **Type:** Educational farming game with embedded Python.
- **Stack stated by the README:** C++17, Qt Quick/QML, pybind11 and embedded Python.
- **Relevant mechanics:**
  - A farm drone is controlled by short Python scripts.
  - The game supports Run, Pause, Reset and Step execution.
  - Farm state includes grid cells, tilled soil, crops, water, fertilizer, bugs, maturity, harvest goals and tick limits.
  - Levels are JSON-driven and can restrict available APIs, Python built-ins, syntax features and crop types.
  - The README documents action APIs including `move(direction)`, `till()`, `plant(crop)`, `water()`, `fertilize()`, `spray()`, `wait()`, and `harvest()`; query APIs include `get_pos()`, `get_current()`, `get_map_size()`, `get_tick()`, `get_goals()`, and `debug()`.
  - Its learning path includes sequencing, loops, conditions, helper functions, return values, lists, dictionaries and comprehensions.
- **Value for Verdant:** The closest concept-level reference in this shortlist for a farm + Python API + staged curriculum + step execution. Particularly useful for inspecting how levels declare allowed syntax and API functions.
- **MVP fit:** Very high as a gameplay and learning-design reference. It is a student project and its README explicitly warns that the simulation has bugs and is not production quality.
- **License/reuse:** GitHub repository metadata did not declare an SPDX license when checked. Treat code and assets as **not cleared for reuse** until the owner adds or confirms a license.
- **Maintenance signal at check:** 0 stars, 0 forks; last push shown by GitHub as 2026-07-05.

### 2.2 Code Arena — Farm Bot Programming Game

- **Repository:** [Gitodear/Code-Arena-v1.1](https://github.com/Gitodear/Code-Arena-v1.1)
- **Type:** Small Pygame game where Python code controls a farming robot.
- **Stack stated by the README:** Python 3.9+ and Pygame 2.6+.
- **Relevant mechanics:**
  - 8×8 farm with crops and an in-game code editor.
  - The player script receives an `api` object, rather than unrestricted access to game internals.
  - Documented API includes `api.move(dx, dy)`, `api.harvest()`, `api.can_harvest()`, `api.get_pos()`, `api.get_world_size()`, and `api.crops_left()`.
  - Supports a selected set of Python built-ins, `print()`, Run/Stop, and visible execution at 8 actions per second.
  - The README describes a background-thread runtime, action hand-off to the main game loop, and a stop check on each line of player code.
  - The README explicitly warns that its restricted environment is a learning-game guard rail, not a security sandbox.
- **Value for Verdant:** A compact example for the boundary between player code and game API, the editor/output panel, one-action-per-tick execution, stop behavior and a small farm world.
- **MVP fit:** High for inspecting a small prototype and learning-game interaction patterns. Its farm mechanics are intentionally simple.
- **License/reuse:** MIT, confirmed by repository metadata and the repository's LICENSE reference.
- **Maintenance signal at check:** 0 stars, 0 forks; last push shown by GitHub as 2026-10-15.

### 2.3 ReFactory

- **Repository:** [MaxPrehoda/refactory](https://github.com/MaxPrehoda/refactory)
- **Type:** Browser-based factory automation programming game.
- **Stack stated by the README:** SvelteKit 5, TypeScript, Pyodide (Python in WebAssembly), HTML Canvas and Svelte stores.
- **Relevant mechanics:**
  - Players write Python to control a robot and automate resource collection and production.
  - The README exposes an object-oriented API, including methods such as `robot.move_to(x, y)`, `robot.get_nearby_resources(radius)`, `robot.pickup(resource)`, `robot.get_inventory()`, `robot.get_nearby_machines(radius)`, `robot.dropoff(machine)`, `robot.get_status()`, and `robot.get_energy()`.
  - The README's project structure separates `pythonExecutor`, `robotController`, `machineController`, game loop, state and UI components.
  - Includes interactive tutorial and energy/resource mechanics.
- **Value for Verdant:** Useful for studying browser-side Python execution through Pyodide, a robot-object API, and separation between Python execution, simulation controllers and UI.
- **MVP fit:** Medium to high as a technical reference if Verdant later chooses a real Python runtime. Factory gameplay itself is less relevant than the runtime integration.
- **License/reuse:** The README states MIT. GitHub repository metadata did not return an SPDX license identifier at the time checked; verify the actual LICENSE file and its scope before reuse.
- **Maintenance signal at check:** 0 stars, 0 forks; last push shown by GitHub as 2025-10-22.

### 2.4 The Farmer Was Replaced — Simulator

- **Repository:** [KiBk/thefarmerwasreplaced](https://github.com/KiBk/thefarmerwasreplaced)
- **Type:** Local Python sandbox/simulator for prototyping programs for *The Farmer Was Replaced*; it is not the original game's source code.
- **Stack stated by the README:** Python 3.10+ and PyYAML.
- **Relevant mechanics:**
  - `src/simulator.py` executes a supplied game program and simulates growth, watering, trades, movement, mazes and power.
  - Includes sample programs under `example/` and a mirrored game reference under `doc/`.
  - Supports configurable time-based and throughput-based simulation and reports inventory deltas and production rates.
  - The README notes that some game mechanics and unlock effects are approximations.
- **Value for Verdant:** Useful as a reference for the semantics and behavior of The Farmer Was Replaced-style APIs and for thinking about deterministic simulation/reporting. It is not a ready-made web game engine or editor.
- **MVP fit:** Medium as a domain-mechanics reference; low as a directly reusable gameplay foundation.
- **License/reuse:** GitHub repository metadata did not declare an SPDX license when checked. Do not reuse code until licensing is clarified.
- **Maintenance signal at check:** 0 stars, 0 forks; last push shown by GitHub as 2025-12-22.

### 2.5 GRobot

- **Repository:** [uh-mickwal/GRobot](https://github.com/uh-mickwal/GRobot)
- **Type:** Pure-Python grid-world simulated robot and client API.
- **Stack stated by the README:** Python and standard library; README describes Python 2/3 compatibility.
- **Relevant mechanics:**
  - A 30×30 editable grid world with walls and robot trails.
  - A Python client creates robot objects with `NewRobot(...)`; methods include `forward()`, `right()`, `left()`, `look()`, and `init(x, y)`.
  - The robot API reports collisions and nearby walls/robots.
- **Value for Verdant:** A small conceptual reference for robot objects, grid coordinates, movement, sensing and collision outcomes.
- **MVP fit:** Low to medium. It does not model farming, crops or learning progression, and its last push shown by GitHub is old (2021-06-10).
- **License/reuse:** GitHub repository metadata did not declare an SPDX license when checked. Do not reuse code until licensing is clarified.

## 3. Comparison

| Repository | Python-like player code | Farm/grid domain | Game API | Observable/controlled execution | Best research use |
|---|---|---|---|---|---|
| Code Farm | Full Python subset, progressively unlocked | Farm grid | Drone functions | Run/Pause/Reset/Step | Closest overall farm-programming reference |
| Code Arena | Python with restricted built-ins | 8×8 farm | `api.*` methods | One action per tick; Run/Stop | Small code/API/runtime prototype |
| ReFactory | Python via Pyodide | Factory world | `robot.*` methods | Real-time simulation | Browser Python integration and separation of concerns |
| TFW Simulator | Python scripts | Simulated farm mechanics | Game-like functions | Batch/time/throughput simulation | Game-mechanics behavior and simulation reports |
| GRobot | Python client program | Generic grid world | Robot object methods | Adjustable-speed robot simulation | Grid movement and sensing API |

## 4. Research takeaways for Verdant

1. **Treat the game API as the product's central programming surface.** The API should be small, explicit and documented. The player's code should interact with the world through approved functions/objects, not internal engine objects.
2. **Unlock syntax and APIs progressively.** Code Farm demonstrates a level-driven approach in which syntax, built-ins, crops and available drone functions can vary by level.
3. **Make execution observable and interruptible.** Code Arena and Code Farm both describe step/tick-oriented execution and stop/pause controls. These are useful learning affordances, not just runtime details.
4. **Separate code execution from world mutation.** ReFactory's documented separation between Python executor, robot controller, game loop and state is a useful inspection target.
5. **Do not treat a restricted Python environment as a security boundary.** Code Arena explicitly warns about this. Any future execution of learner-supplied code needs a separately designed isolation and resource-limiting strategy.
6. **Keep mission validation authoritative.** Program output should be evaluated against trusted game state and mission goals, consistent with Verdant's existing server-authoritative product principle.

## 5. Fit with Verdant's current MVP scope

The current Verdant README explicitly scopes the first version to a **project-defined command language** and says **arbitrary user code execution is not in the first version**.

Therefore, this research does **not** recommend switching the MVP to unrestricted Python or adopting an embedded Python runtime by default. The repositories can inform a Python-like experience—familiar control-flow syntax, user-defined functions where supported, and farm-specific APIs—while implementation can remain a bounded DSL/interpreter until a separate security and architecture decision is approved.

A practical next inspection should compare **Code Farm** and **Code Arena** at the level of:

- Player API surface and function semantics.
- Parsing/validation and allowed syntax.
- Execution controller, action queue and tick scheduling.
- Stop, pause, step and execution-budget behavior.
- Farm state updates and mission/goal validation.
- Test coverage and licensing boundaries.

No architecture, runtime, dependency or code-reuse decision is made by this research note.

## 6. Source links and check date

All repository descriptions above were checked against the public GitHub repository pages and README files on **2026-11-28**:

- [Code Farm repository](https://github.com/Visa-Aliso/codefarm) · [README](https://github.com/Visa-Aliso/codefarm/blob/main/README.md)
- [Code Arena repository](https://github.com/Gitodear/Code-Arena-v1.1) · [README](https://github.com/Gitodear/Code-Arena-v1.1/blob/main/README.md) · [LICENSE](https://github.com/Gitodear/Code-Arena-v1.1/blob/main/LICENSE)
- [ReFactory repository](https://github.com/MaxPrehoda/refactory) · [README](https://github.com/MaxPrehoda/refactory/blob/main/README.md)
- [The Farmer Was Replaced Simulator repository](https://github.com/KiBk/thefarmerwasreplaced) · [README](https://github.com/KiBk/thefarmerwasreplaced/blob/main/README.md)
- [GRobot repository](https://github.com/uh-mickwal/GRobot) · [README](https://github.com/uh-mickwal/GRobot/blob/master/README.md)

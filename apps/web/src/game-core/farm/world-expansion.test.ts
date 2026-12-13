import assert from "node:assert/strict";
import testCase from "node:test";
import { FarmState } from "./farm-state.ts";
import { createDefaultRegistry } from "../api/definitions.ts";

const bounds = { width: 16, height: 16 };
function buildPen(farm: FarmState, x: number, y: number, type: "barn" | "henhouse" = "barn", width = 2, height = 2) {
  for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) assert.equal(farm.buildAt([x + dx, y + dy], type), true);
}

testCase("public game time is derived from world ticks", () => {
  const farm = new FarmState(bounds);
  farm.advance(19);
  assert.equal(farm.seconds, 0.95);
  assert.equal(farm.getSnapshot().seconds, 0.95);
  farm.advance(1);
  assert.equal(farm.seconds, 1);
  assert.equal(farm.getSnapshot().seconds, 1);
});

testCase("terrain transitions follow the exact till/puddle table and stay local", () => {
  const farm = new FarmState(bounds);
  assert.equal(farm.tillAt([0, 0]), "soil");
  assert.equal(farm.tillAt([0, 0]), "grassland");
  assert.equal(farm.puddleAt([0, 0]), "water");
  assert.equal(farm.tillAt([0, 0]), "soil");
  assert.equal(farm.puddleAt([0, 0]), "water");
  assert.equal(farm.puddleAt([0, 0]), "grassland");
  assert.equal(farm.groundAt([1, 0]), "grassland");
});

testCase("Rice requires Water and follows the normal crop lifecycle", () => {
  const farm = new FarmState(bounds);
  farm.tillAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "rice").planted, false);
  farm.puddleAt([0, 0]);
  assert.deepEqual(farm.plantAt([0, 0], "rice"), { planted: true });
  farm.advance(120);
  const result = farm.harvestAt([0, 0]);
  assert.equal(result.harvested, true);
  if (result.harvested) assert.equal(result.gained.rice, 1);
});

testCase("connected shelters gain one animal per four plots, then one per two plots", () => {
  const farm = new FarmState(bounds);
  buildPen(farm,0,0,"barn",2,2);
  assert.equal(farm.getSnapshot().buildings.find(b=>b.position[0]===0)?.capacity,1);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  assert.equal(farm.addAnimalAt([1,0],"cow"),false);
  assert.equal(farm.addAnimalAt([0,0],"sheep"),false);
  assert.equal(farm.buildAt([2,0],"barn"),true);
  assert.equal(farm.buildAt([3,0],"barn"),true);
  assert.equal(farm.addAnimalAt([2,0],"cow"),true);
  assert.equal(farm.getSnapshot().buildings.find(b=>b.position[0]===0)?.capacity,2);
  assert.equal(farm.addAnimalAt([3,0],"cow"),false);
  assert.equal(farm.buildAt([16,13],"barn"),false);
  const hens=new FarmState(bounds);
  buildPen(hens,0,0,"henhouse");
  assert.equal(hens.addAnimalAt([0,0],"duck"),true);
  assert.equal(hens.addAnimalAt([0,0],"cow"),false);
});

testCase("rebuilding an empty shelter plot removes its fence and preserves the ground", () => {
  const farm = new FarmState(bounds);
  farm.puddleAt([1,1]);
  assert.equal(farm.buildAt([1,1],"barn"),true);
  assert.equal(farm.plantAt([1,1],"rice").planted,false);
  assert.equal(farm.buildAt([1,1],"barn"),true);
  assert.equal(farm.getSnapshot().buildings.some(b=>b.position[0]===1&&b.position[1]===1),false);
  assert.equal(farm.groundAt([1,1]),"water");
  assert.equal(farm.plantAt([1,1],"rice").planted,true);
});

testCase("a shelter cannot be removed while an animal occupies its plot", () => {
  const farm=new FarmState(bounds);
  buildPen(farm,0,0);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  assert.equal(farm.buildAt([0,0],"barn"),false);
});


testCase("building clears only its own plot", () => {
  const farm = new FarmState(bounds);
  farm.tillAt([1, 1]);
  farm.tillAt([2, 1]);
  assert.equal(farm.plantAt([1, 1], "bush").planted, true);
  assert.equal(farm.plantAt([2, 1], "bush").planted, true);
  assert.equal(farm.buildAt([1, 1], "barn"), true);
  assert.equal(farm.entityAt([1, 1]), null);
  assert.equal(farm.entityAt([2, 1])?.type, "bush");
});

testCase("feeding consumes Hay, Carrot or Rice according to species and Pig has no passive product", () => {
  const farm = new FarmState(bounds, { hay: 2, carrot: 1, rice: 1 });
  buildPen(farm,0,0,"barn");
  buildPen(farm,5,0,"barn");
  buildPen(farm,10,0,"barn");
  buildPen(farm,0,5,"henhouse");
  farm.addAnimalAt([0, 0], "cow");
  farm.addAnimalAt([5, 0], "sheep");
  farm.addAnimalAt([10, 0], "pig");
  farm.addAnimalAt([0, 5], "chicken");
  assert.equal(farm.feedAt([0, 0]), true);
  assert.equal(farm.feedAt([5, 0]), true);
  assert.equal(farm.feedAt([10, 0]), true);
  assert.equal(farm.feedAt([0, 5]), true);
  assert.equal(farm.itemCount("hay"), 0);
  assert.equal(farm.itemCount("carrot"), 0);
  assert.equal(farm.itemCount("rice"), 0);
  farm.advance(600);
  assert.equal(farm.itemCount("milk"), 1);
  assert.equal(farm.itemCount("wool"), 1);
  assert.equal(farm.itemCount("eggs"), 1);
  assert.equal(farm.itemCount("pork"), 0);
});

testCase("automatic breeding requires food, a compatible adult pair, cooldown and free capacity", () => {
  const farm = new FarmState(bounds, { hay: 2 }, { random: () => 0 });
  buildPen(farm,0,0,"barn",5,2);
  farm.addAnimalAt([0, 0], "cow");
  farm.addAnimalAt([1, 0], "cow");
  farm.advance(1);
  assert.equal(farm.itemCount("hay"), 1);
  assert.equal(farm.itemCount("wood"), 0);
  assert.equal(farm.getSnapshot().animals.length, 3);
  assert.ok(farm.getSnapshot().animals.filter(animal => animal.stage === "adult").every(animal => animal.reproductionCooldownTicks > 0));
  farm.advance(1);
  assert.equal(farm.getSnapshot().animals.length, 3);
});

testCase("breeding chance increases with each eligible world tick", () => {
  const farm = new FarmState(bounds, { hay: 2 }, { random: () => 0.001 });
  buildPen(farm,0,0,"barn",5,2);
  farm.addAnimalAt([0,0],"cow");
  farm.addAnimalAt([1,0],"cow");
  farm.advance(1);
  assert.equal(farm.getSnapshot().animals.length,2);
  farm.advance(20);
  assert.equal(farm.getSnapshot().animals.length,2);
  farm.advance(30);
  assert.equal(farm.getSnapshot().animals.length,3);
  assert.equal(farm.itemCount("hay"),1);
});

testCase("automatic breeding does not happen without the species food resource", () => {
  const farm = new FarmState(bounds, {}, { random: () => 0 });
  buildPen(farm,0,0,"barn",5,2);
  farm.addAnimalAt([0, 0], "cow");
  farm.addAnimalAt([1, 0], "cow");
  farm.advance(200);
  assert.equal(farm.getSnapshot().animals.length, 2);
});

testCase("automatically born animals grow into adults over time", () => {
  const farm = new FarmState(bounds, { hay: 1 }, { random: () => 0 });
  buildPen(farm,0,0,"barn",4,2);
  farm.addAnimalAt([0,0],"cow");
  farm.addAnimalAt([1,0],"cow");
  farm.advance(1);
  const baby=farm.getSnapshot().animals.find(animal=>animal.stage==="baby");
  assert.ok(baby);
  assert.equal(baby?.ageTicks,0);
  assert.equal(baby?.growthProgress,0);
  assert.ok((baby?.position[0] ?? -1)>=0.18 && (baby?.position[0] ?? 99)<=3.82);
  assert.ok((baby?.position[1] ?? -1)>=0.46 && (baby?.position[1] ?? 99)<=1.54);
  const liveBaby=farm.getRenderState().animals.find(animal=>animal.id===baby?.id);
  assert.equal(liveBaby?.stage,"baby");
  assert.equal(liveBaby?.growthProgress,0);

  farm.advance(600); // 30 seconds at 20 world ticks per second.
  const growing=farm.getSnapshot().animals.find(animal=>animal.id===baby?.id);
  assert.equal(growing?.stage,"baby");
  assert.ok(Math.abs((growing?.growthProgress ?? 0)-0.5)<1e-6);

  farm.advance(600); // Another 30 seconds completes the growth period.
  const adult=farm.getSnapshot().animals.find(animal=>animal.id===baby?.id);
  assert.equal(adult?.stage,"adult");
  assert.equal(adult?.growthProgress,1);
  assert.equal(farm.getRenderState().animals.find(animal=>animal.id===baby?.id)?.stage,"adult");
});

testCase("maze cleanup preserves the live animal array so later add_animal spawns render", () => {
  const farm=new FarmState(bounds,{"weird-substance":4});
  assert.equal(farm.plantAt([0,0],"bush").planted,true);
  buildPen(farm,1,0,"barn",4,4);
  assert.equal(farm.addAnimalAt([1,0],"cow"),true);
  const liveAnimals=farm.getRenderState().animals;
  assert.equal(liveAnimals.length,1);

  assert.equal(farm.useItemAt([0,0],"weird-substance",4),true);
  assert.equal(liveAnimals.length,0);
  buildPen(farm,6,0,"barn",2,2);
  assert.equal(farm.addAnimalAt([6,0],"cow"),true);
  assert.equal(farm.getRenderState().animals,liveAnimals);
  assert.equal(liveAnimals.length,1);
  assert.equal(liveAnimals[0].id,"animal-2");
  assert.equal(farm.getSnapshot().animals[0].stage,"adult");
});

testCase("maze is connected, blocks walls, exposes treasure and awards Gold", () => {
  const farm = new FarmState(bounds, { "weird-substance": 4 });
  farm.tillAt([1, 1]);
  assert.equal(farm.plantAt([1, 1], "bush").planted, true);
  assert.equal(farm.useItemAt([1, 1], "weird-substance", 4), true);
  assert.equal(farm.itemCount("weird-substance"), 0);
  const maze = farm.getSnapshot().maze;
  assert.ok(maze);
  assert.equal(maze?.size, 4);
  assert.deepEqual(farm.measureTreasureAt([1, 1]), maze!.treasure);
  assert.equal(farm.entityAt(maze!.treasure)?.type, "treasure");
  const hedgeCell = maze!.cells.find(cell => cell.position[0] !== maze!.treasure[0] || cell.position[1] !== maze!.treasure[1])!;
  assert.equal(farm.entityAt(hedgeCell.position)?.type, "hedge");
  const directions = ["up", "right", "down", "left"] as const;
  for (const cell of maze!.cells) {
    for (const direction of cell.open) assert.equal(farm.canMoveAt(cell.position, direction), true);
    for (const direction of directions) if (!cell.open.includes(direction)) assert.equal(farm.canMoveAt(cell.position, direction), false);
  }
  const result = farm.harvestAt(maze!.treasure);
  assert.equal(result.harvested, true);
  assert.equal(farm.itemCount("gold"), 16);
  assert.equal(farm.getSnapshot().maze, null);
});

testCase("registry exposes maze and bee systems but keeps future livestock APIs out of the player surface", () => {
  const registry = createDefaultRegistry();
  for (const name of ["puddle", "build", "use_item", "measure"]) assert.ok(registry.get(name));
  for (const name of ["feed", "butcher", "add_animal", "get_pen_population", "get_pen_capacity"]) {
    assert.equal(registry.get(name), undefined);
  }
  const manifest = registry.pythonManifest();
  assert.ok(manifest.constants.rice);
  assert.ok(manifest.constants.beehive);
  assert.equal(manifest.constants.cow, undefined);
  assert.equal(manifest.constants.henhouse, undefined);
});

testCase("maze coverage resets covered crops and shelters to grassland", () => {
  const farm = new FarmState(bounds, { "weird-substance": 2 });
  assert.equal(farm.buildAt([2,1], "barn"), true);
  assert.equal(farm.buildAt([1,2], "barn"), true);
  assert.equal(farm.buildAt([2,2], "barn"), true);
  assert.equal(farm.plantAt([1,1], "bush").planted, true);
  assert.equal(farm.useItemAt([1,1], "weird-substance", 2), true);
  const maze = farm.getSnapshot().maze!;
  assert.equal(maze.cells.length, 4);
  for (const cell of maze.cells) {
    assert.equal(farm.groundAt(cell.position), "grassland");
    assert.equal(farm.entityAt(cell.position)?.type === "hedge" || farm.entityAt(cell.position)?.type === "treasure", true);
  }
  assert.equal(farm.getSnapshot().buildings.length, 0);
  farm.harvestAt(maze.treasure);
  for (const cell of maze.cells) assert.equal(farm.groundAt(cell.position), "grassland");
});

testCase("harvesting a hedge destroys the maze without a Gold payout", () => {
  const farm = new FarmState(bounds, { "weird-substance": 4 });
  farm.tillAt([1, 1]);
  farm.plantAt([1, 1], "bush");
  farm.useItemAt([1, 1], "weird-substance", 4);
  const maze = farm.getSnapshot().maze!;
  const wrong = maze.cells.find(cell => cell.position[0] !== maze.treasure[0] || cell.position[1] !== maze.treasure[1])!.position;
  const result = farm.harvestAt(wrong);
  assert.equal(result.harvested, true);
  if (result.harvested) assert.equal(result.destroyed, true);
  assert.equal(farm.itemCount("gold"), 0);
  assert.equal(farm.getSnapshot().maze, null);
});

testCase("using Weird Substance on Treasure pays the area and relocates it", () => {
  const farm = new FarmState(bounds, { "weird-substance": 8 });
  farm.tillAt([1, 1]);
  farm.plantAt([1, 1], "bush");
  farm.useItemAt([1, 1], "weird-substance", 4);
  const first = farm.getSnapshot().maze!;
  assert.equal(farm.useItemAt(first.treasure, "weird-substance", 4), true);
  const second = farm.getSnapshot().maze!;
  assert.notDeepEqual(second.treasure, first.treasure);
  assert.equal(farm.itemCount("gold"), 16);
  assert.equal(farm.itemCount("weird-substance"), 0);
});

testCase("maze treasure reuse is capped at 300 relocations", () => {
  const farm = new FarmState(bounds, { "weird-substance": 1208 });
  farm.tillAt([1, 1]);
  farm.plantAt([1, 1], "bush");
  farm.useItemAt([1, 1], "weird-substance", 4);
  for (let i = 0; i < 300; i++) {
    const treasure = farm.getSnapshot().maze!.treasure;
    assert.equal(farm.useItemAt(treasure, "weird-substance", 4), true);
  }
  const finalTreasure = farm.getSnapshot().maze!.treasure;
  assert.equal(farm.useItemAt(finalTreasure, "weird-substance", 4), false);
  assert.equal(farm.itemCount("weird-substance"), 4);
  assert.equal(farm.itemCount("gold"), 300 * 16);
});

testCase("Carrot and Pumpkin remain Soil-only", () => {
  const farm = new FarmState(bounds, { hay: 512, wood: 512, carrot: 512 });
  farm.tillAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "carrot").planted, true);
  farm.tillAt([1, 0]);
  farm.puddleAt([1, 0]);
  assert.equal(farm.plantAt([1, 0], "carrot").planted, false);
  assert.equal(farm.plantAt([1, 0], "pumpkin").planted, false);
  farm.tillAt([2, 0]);
  assert.equal(farm.plantAt([2, 0], "pumpkin").planted, true);
});

testCase("feeding refuses an animal when its required food is unavailable", () => {
  const farm = new FarmState(bounds, { rice: 1 });
  buildPen(farm,0,0);
  farm.addAnimalAt([0, 0], "cow");
  assert.equal(farm.feedAt([0, 0]), false);
  assert.equal(farm.itemCount("rice"), 1);
});

testCase("automatic breeding needs a same-species pair, available food and spare capacity", () => {
  const single = new FarmState(bounds, { hay: 1 }, { random: () => 0 });
  buildPen(single,0,0);
  single.addAnimalAt([0,0],"cow");
  single.advance(200);
  assert.equal(single.getSnapshot().animals.length, 1);

  const mixed = new FarmState(bounds, { hay: 1 }, { random: () => 0 });
  buildPen(mixed,0,0);
  mixed.addAnimalAt([0,0],"cow");
  assert.equal(mixed.addAnimalAt([0, 0], "sheep"), false);

  const noFood = new FarmState(bounds, {}, { random: () => 0 });
  buildPen(noFood,0,0,"barn",3,2);
  noFood.addAnimalAt([0,0],"cow");
  noFood.addAnimalAt([1,0],"cow");
  noFood.advance(200);
  assert.equal(noFood.getSnapshot().animals.length, 2);

  const fullPen = new FarmState(bounds, { hay: 1 }, { random: () => 0 });
  buildPen(fullPen,0,0,"barn",3,2); // Six plots have capacity for exactly two animals.
  fullPen.addAnimalAt([0,0],"cow");
  fullPen.addAnimalAt([1,0],"cow");
  fullPen.advance(200);
  assert.equal(fullPen.getSnapshot().animals.length, 2);
});

testCase("butcher randomly removes one animal from the current pen and stores its meat", () => {
  const farm = new FarmState(bounds, {}, { random: () => 0.99 });
  buildPen(farm,0,0,"barn",4,2);
  farm.addAnimalAt([0,0],"cow");
  farm.addAnimalAt([1,0],"cow");
  farm.addAnimalAt([2,0],"cow");
  const butchered = farm.butcherAt([0,0]);
  assert.ok(butchered);
  assert.equal(butchered?.type,"cow");
  assert.equal(farm.getSnapshot().animals.length,2);
  assert.equal(farm.itemCount("beef"),1);
});

testCase("butcher only selects mature adults and refuses a pen containing only babies", () => {
  const farm = new FarmState(bounds, { hay: 1 }, { random: () => 0 });
  buildPen(farm,0,0,"barn",4,2);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  assert.equal(farm.addAnimalAt([1,0],"cow"),true);
  farm.advance(1);
  const baby = farm.getSnapshot().animals.find(animal => animal.stage === "baby");
  assert.ok(baby);

  const first = farm.butcherAt([0,0]);
  assert.ok(first);
  assert.notEqual(first?.id,baby?.id);
  const second = farm.butcherAt([0,0]);
  assert.ok(second);
  assert.notEqual(second?.id,baby?.id);

  assert.equal(farm.getSnapshot().animals.length,1);
  assert.equal(farm.getSnapshot().animals[0].stage,"baby");
  assert.equal(farm.butcherAt([0,0]),null);
  assert.equal(farm.itemCount("beef"),2);
});

testCase("butcher grants the correct meat for every species", () => {
  const cases=[
    ["cow","barn","beef"],["sheep","barn","mutton"],["pig","barn","pork"],
    ["chicken","henhouse","chicken-meat"],["duck","henhouse","duck-meat"],
  ] as const;
  for(const [species,shelter,meat] of cases){
    const farm=new FarmState(bounds);
    buildPen(farm,0,0,shelter);
    assert.equal(farm.addAnimalAt([0,0],species),true);
    assert.equal(farm.butcherAt([0,0])?.type,species);
    assert.equal(farm.itemCount(meat),1);
  }
});

testCase("butcher returns no animal and grants no meat when the pen is empty", () => {
  const farm = new FarmState(bounds);
  buildPen(farm,0,0);
  assert.equal(farm.butcherAt([0,0]),null);
  assert.equal(farm.itemCount("beef"),0);
});

testCase("product storage capacity prevents production overflow", () => {
  const farm = new FarmState(bounds, { hay: 1, milk: 40 });
  buildPen(farm,0,0);
  farm.addAnimalAt([0,0],"cow");
  farm.feedAt([0, 0]);
  farm.advance(600);
  assert.equal(farm.itemCount("milk"), 40);
});

testCase("animals drink from a nearby shelter puddle without entering its water plot", () => {
  const farm=new FarmState(bounds, {}, { random: () => 0.8 });
  farm.puddleAt([5,0]);
  buildPen(farm,0,0,"barn",6,1);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  assert.equal(farm.getSnapshot().buildings.find(b=>b.position[0]===5)?.water,4);
  farm.advance(1300); // 65 seconds: just after the thirst threshold, before the puddle refill interval.
  const animal=farm.getSnapshot().animals[0];
  assert.equal(animal.thirsty,false);
  assert.ok(animal.position[0]<5, "animal should drink from the adjacent plot, not enter the puddle plot");
  assert.equal(farm.getSnapshot().buildings.find(b=>b.position[0]===5)?.water,3);
});


testCase("the global population limit is sixteen animals per species", () => {
  const farm=new FarmState(bounds);
  let added=0;
  for(let y=0;y<=12&&added<16;y+=3){
    for(let x=0;x<=12&&added<16;x+=3){
      buildPen(farm,x,y,"barn");
      assert.equal(farm.addAnimalAt([x,y],"cow"),true);
      added++;
    }
  }
  buildPen(farm,0,12,"barn");
  assert.equal(farm.getSnapshot().animals.filter(a=>a.type==="cow").length,16);
  assert.equal(farm.addAnimalAt([0,12],"cow"),false);
});


testCase("animals start roaming immediately without an initial idle interval", () => {
  const farm = new FarmState(bounds, {}, { random: () => 0.25 });
  buildPen(farm, 0, 0, "barn", 2, 2);
  assert.equal(farm.addAnimalAt([0, 0], "cow"), true);
  const initial = farm.getSnapshot().animals[0].position;
  farm.advance(40);
  const roaming = farm.getSnapshot().animals[0].position;
  assert.ok(Math.hypot(roaming[0] - initial[0], roaming[1] - initial[1]) > 0.01);
});

testCase("animals only become thirsty after sixty seconds", () => {
  const farm=new FarmState(bounds, {}, { random: () => 0.25 });
  buildPen(farm,0,0,"barn",2,2);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  farm.advance(1199);
  assert.equal(farm.getSnapshot().animals[0].thirsty,false);
  farm.advance(1);
  assert.equal(farm.getSnapshot().animals[0].thirsty,true);
});

testCase("animals stay clear of the outer fence while roaming", () => {
  const farm=new FarmState(bounds, {}, { random: () => 0.25 });
  buildPen(farm,0,0,"barn",2,2);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  for(let tick=0;tick<700;tick++){
    farm.advance(1);
    if(tick%10!==0)continue;
    const [x,y]=farm.getSnapshot().animals[0].position;
    assert.ok(x>=0.46&&x<=1.54, `animal crossed the west/east fence at x=${x}`);
    assert.ok(y>=0.46&&y<=1.54, `animal crossed the north/south fence at y=${y}`);
  }
});

testCase("animals move continuously inside a connected pen without snapping to plot centers", () => {
  const farm=new FarmState(bounds, {}, { random: () => 0.25 });
  buildPen(farm,0,0,"barn",2,2);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  const initial=farm.getSnapshot().animals[0].position;
  farm.advance(300);
  const moved=farm.getSnapshot().animals[0].position;
  assert.ok(Math.hypot(moved[0]-initial[0],moved[1]-initial[1])>0.05);
  assert.ok(moved[0]>0.46&&moved[0]<1.54&&moved[1]>0.46&&moved[1]<1.54);
  assert.ok(Math.abs((moved[0]%1)-0.5)>0.01||Math.abs((moved[1]%1)-0.5)>0.01);
});

testCase("realtime ticks throttle immutable React snapshots while preserving live render state", () => {
  const farm=new FarmState(bounds);
  let notifications=0;
  farm.subscribe(()=>{notifications++;});
  const live=farm.getRenderState();
  farm.advanceRealtimeTick();farm.advanceRealtimeTick();farm.advanceRealtimeTick();
  assert.equal(notifications,0);
  farm.advanceRealtimeTick();
  assert.equal(notifications,1);
  farm.setRenderInterpolationAlpha(0.5);
  assert.equal(farm.getRenderState(),live);
  assert.equal(live.alpha,0.5);
  assert.equal(farm.getSnapshot().tick,4);
});


testCase("live actor render references remain valid after clearing and rebuilding the farm", () => {
  const farm=new FarmState(bounds);
  const live=farm.getRenderState();
  buildPen(farm,0,0,"barn",2,2);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  assert.equal(live.animals.length,1);
  farm.clear();
  assert.equal(live.animals.length,0);
  buildPen(farm,0,0,"barn",2,2);
  assert.equal(farm.addAnimalAt([0,0],"cow"),true);
  assert.equal(live.animals.length,1);
});

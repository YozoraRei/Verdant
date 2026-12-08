import type { FarmBounds } from "./farm-bounds.ts";
import type { Direction, Position } from "../drone/drone-state.ts";
import type { ItemId } from "./items.ts";
import { WORLD_TICKS_PER_SECOND } from "./ticks.ts";
export type BuildingType = "barn" | "henhouse";
export type AnimalId = "cow" | "sheep" | "pig" | "chicken" | "duck";
export type AnimalLifeStage = "baby" | "adult";
export const ANIMAL_GROWTH_TICKS = 60 * WORLD_TICKS_PER_SECOND;
const BREEDING_BASE_CHANCE_PER_TICK = 1 - Math.pow(1 - 0.01, 1 / WORLD_TICKS_PER_SECOND);
const BREEDING_MAX_CHANCE_PER_TICK = 1 - Math.pow(1 - 0.5, 1 / WORLD_TICKS_PER_SECOND);
const BREEDING_RAMP_TICKS = 98 * WORLD_TICKS_PER_SECOND;
const BREEDING_CHANCE_INCREASE_PER_TICK = (BREEDING_MAX_CHANCE_PER_TICK - BREEDING_BASE_CHANCE_PER_TICK) / BREEDING_RAMP_TICKS;
export type AnimalRenderState = Readonly<{id:string;type:AnimalId;x:number;y:number;previousX:number;previousY:number;stage:AnimalLifeStage;growthProgress:number}>;
export type ButcheredAnimal = Readonly<{id:string;type:AnimalId;position:readonly [number,number]}>;
export type WorldExpansionSnapshot = Readonly<{
  buildings: readonly Readonly<{id:string;type:BuildingType;position:Position;groupId:string;size:number;capacity:number;population:number;storageCapacity:number;productionEfficiency:number;reproductionEfficiency:number;puddle:boolean;water:number}>[];
  animals: readonly Readonly<{id:string;type:AnimalId;buildingId:string;position:readonly [number,number];fedTicks:number;reproductionCooldownTicks:number;thirsty:boolean;stage:AnimalLifeStage;ageTicks:number;growthProgress:number}>[];
  maze: Readonly<{origin:Position;size:number;treasure:Position;cells:readonly Readonly<{position:Position;open:readonly Direction[]}>[]}> | null;
}>;
type Building={id:string;type:BuildingType;position:Position;puddle:boolean;water:number;waterElapsedTicks:number};
type Animal={id:string;type:AnimalId;buildingId:string;currentBuildingId:string;goalBuildingId:string;waypointBuildingId:string;x:number;y:number;previousX:number;previousY:number;vx:number;vy:number;targetX:number;targetY:number;waitTicks:number;fedTicks:number;cooldownTicks:number;productionElapsedTicks:number;thirstElapsedTicks:number;thirsty:boolean;ageTicks:number;stage:AnimalLifeStage;growthProgress:number};
type Cell={x:number;y:number;walls:Record<Direction,boolean>};
type Maze={origin:Position;size:number;cells:Cell[];treasure:Position;relocations:number};
const rules:Record<AnimalId,{building:BuildingType;food:ItemId;product:ItemId|null;meat:ItemId}>={
 cow:{building:"barn",food:"hay",product:"milk",meat:"beef"},
 sheep:{building:"barn",food:"hay",product:"wool",meat:"mutton"},
 pig:{building:"barn",food:"carrot",product:null,meat:"pork"},
 chicken:{building:"henhouse",food:"rice",product:"eggs",meat:"chicken-meat"},
 duck:{building:"henhouse",food:"rice",product:"eggs",meat:"duck-meat"},
};
const dirs:Direction[]=["up","right","down","left"];
const delta:Record<Direction,[number,number]>={up:[0,1],right:[1,0],down:[0,-1],left:[-1,0]};
const opposite:Record<Direction,Direction>={up:"down",right:"left",down:"up",left:"right"};
export class FarmWorldExpansion {
 #bounds:FarmBounds; #items:Record<ItemId,number>; #random:()=>number;
 #buildings:Building[]=[]; #animals:Animal[]=[]; #maze:Maze|null=null; #bid=1; #aid=1; #buildingAt:(Building|null)[]; #buildingById=new Map<string,Building>(); #groupCache=new Map<string,Building[]>(); #breedingElapsedTicks=new Map<string,number>();
 constructor(bounds:FarmBounds,items:Record<ItemId,number>,random:()=>number){this.#bounds=bounds;this.#items=items;this.#random=random;this.#buildingAt=Array(bounds.width*bounds.height).fill(null);}
 clear(){this.#buildings.length=0;this.#animals.length=0;this.#maze=null;this.#bid=1;this.#aid=1;this.#buildingAt.fill(null);this.#buildingById.clear();this.#groupCache.clear();this.#breedingElapsedTicks.clear();}
 getRenderAnimals():readonly AnimalRenderState[]{return this.#animals;}
 buildAt(p:Position,type:BuildingType){
  if(p[0]<0||p[1]<0||p[0]>=this.#bounds.width||p[1]>=this.#bounds.height)return false;
  const existing=this.#at(p);
  if(existing){if(existing.type!==type||this.#animals.some(a=>a.buildingId===existing.id||a.currentBuildingId===existing.id||a.goalBuildingId===existing.id||a.waypointBuildingId===existing.id||(Math.floor(a.x)===p[0]&&Math.floor(a.y)===p[1])))return false;this.#buildings=this.#buildings.filter(b=>b.id!==existing.id);this.#buildingAt[this.#index(p)]=null;this.#buildingById.delete(existing.id);this.#groupCache.clear();return true;}
  const building={id:"building-"+this.#bid++,type,position:p,puddle:false,water:0,waterElapsedTicks:0};this.#buildings.push(building);this.#buildingAt[this.#index(p)]=building;this.#buildingById.set(building.id,building);this.#groupCache.clear();return true;
 }
 addAnimalAt(p:Position,type:AnimalId){
  const b=this.#at(p);if(!b||b.type!==rules[type].building)return false;
  const group=this.#group(b,type),herd=this.#animals.filter(a=>group.some(g=>g.id===a.buildingId));
  if(herd.some(a=>a.type!==type))return false;
  if(this.#animals.filter(a=>a.type===type).length>=16)return false;
  if(herd.length>=this.#capacity(group.length))return false;
  const [x,y]=this.#safePosition(b,group,b.position[0]+0.5,b.position[1]+0.5);
  this.#animals.push({id:"animal-"+this.#aid++,type,buildingId:b.id,currentBuildingId:b.id,goalBuildingId:"",waypointBuildingId:b.id,x,y,previousX:x,previousY:y,vx:0,vy:0,targetX:x,targetY:y,waitTicks:0,fedTicks:0,cooldownTicks:0,productionElapsedTicks:0,thirstElapsedTicks:0,thirsty:false,ageTicks:ANIMAL_GROWTH_TICKS,stage:"adult",growthProgress:1});this.#groupCache.clear();return true;
 }
 setPuddleAt(p:Position,active:boolean){const b=this.#at(p);if(!b)return;b.puddle=active;b.water=active?4:0;b.waterElapsedTicks=0;}
 hasBuildingAt(p:Position){return !!this.#at(p);}
 feedAt(p:Position){
  const b=this.#at(p);if(!b)return false;const g=this.#group(b);
  const a=this.#animals.find(x=>g.some(y=>y.id===x.buildingId)&&x.fedTicks<=0&&this.#items[rules[x.type].food]>=1);if(!a)return false;
  const food=rules[a.type].food;
  this.#items[food]--;a.fedTicks=60*WORLD_TICKS_PER_SECOND;return true;
 }
 butcherAt(p:Position):ButcheredAnimal|null{
  const b=this.#at(p);if(!b)return null;
  const group=this.#group(b),groupIds=new Set(group.map(plot=>plot.id));
  const candidates=this.#animals.filter(animal=>groupIds.has(animal.buildingId)&&animal.stage==="adult");
  if(!candidates.length)return null;
  const index=Math.min(candidates.length-1,Math.floor(this.#random()*candidates.length));
  const animal=candidates[index],meat=rules[animal.type].meat;
  if(this.#items[meat]>=this.#buildings.length*10)return null;
  const result={id:animal.id,type:animal.type,position:[animal.x,animal.y] as const};
  this.#items[meat]++;this.#animals.splice(this.#animals.indexOf(animal),1);this.#groupCache.clear();
  return result;
 }
 #tryAutomaticBreeding(){
  const handled=new Set<string>(),eligibleKeys=new Set<string>();
  for(const seed of this.#buildings){
   const species=this.#species(seed);
   if(!species)continue;
   const group=this.#group(seed,species);
   const key=group.map(plot=>plot.id).sort().join("|")+":"+species;
   if(handled.has(key))continue;
   handled.add(key);
   const groupIds=new Set(group.map(plot=>plot.id));
   const herd=this.#animals.filter(animal=>animal.type===species&&groupIds.has(animal.buildingId));
   if(herd.length>=this.#capacity(group.length)||this.#animals.filter(animal=>animal.type===species).length>=16)continue;
   const adults=herd.filter(animal=>animal.stage==="adult"&&animal.cooldownTicks<=0);
   const pairs:Array<[Animal,Animal]>=[];
   for(let i=0;i<adults.length;i++)for(let j=i+1;j<adults.length;j++)pairs.push([adults[i],adults[j]]);
   const food=rules[species].food;
   if(!pairs.length||this.#items[food]<1)continue;
   eligibleKeys.add(key);
   const elapsedTicks=this.#breedingElapsedTicks.get(key)??0;
   const chanceThisTick=Math.min(BREEDING_MAX_CHANCE_PER_TICK,BREEDING_BASE_CHANCE_PER_TICK+(elapsedTicks+0.5)*BREEDING_CHANCE_INCREASE_PER_TICK);
   if(this.#random()>=chanceThisTick){
    this.#breedingElapsedTicks.set(key,elapsedTicks+1);
    continue;
   }
   const pair=pairs[Math.min(pairs.length-1,Math.floor(this.#random()*pairs.length))]??pairs[0];
   if(!pair)continue;
   const [a,mate]=pair;
   this.#items[food]--;
   const cooldownTicks=Math.ceil(120*WORLD_TICKS_PER_SECOND/this.#eff(group.length));
   a.cooldownTicks=cooldownTicks;mate.cooldownTicks=cooldownTicks;
   const current=this.#buildingById.get(a.currentBuildingId);
   const home=this.#buildingById.get(a.buildingId)??seed;
   const spawnBuilding=current&&group.includes(current)&&!current.puddle?current:group.find(plot=>!plot.puddle)??home;
   const spawnX=spawnBuilding===current?a.x:spawnBuilding.position[0]+0.5;
   const spawnY=spawnBuilding===current?a.y:spawnBuilding.position[1]+0.5;
   const [x,y]=this.#safePosition(spawnBuilding,group,spawnX,spawnY);
   this.#animals.push({id:"animal-"+this.#aid++,type:species,buildingId:a.buildingId,currentBuildingId:spawnBuilding.id,goalBuildingId:"",waypointBuildingId:spawnBuilding.id,x,y,previousX:x,previousY:y,vx:0,vy:0,targetX:x,targetY:y,waitTicks:0,fedTicks:0,cooldownTicks,productionElapsedTicks:0,thirstElapsedTicks:0,thirsty:false,ageTicks:0,stage:"baby",growthProgress:0});
   this.#breedingElapsedTicks.delete(key);
   this.#groupCache.clear();
  }
  for(const key of this.#breedingElapsedTicks.keys())if(!eligibleKeys.has(key))this.#breedingElapsedTicks.delete(key);
 }
 advance(){
  for(const b of this.#buildings){if(!b.puddle||b.water>=4)continue;b.waterElapsedTicks++;while(b.waterElapsedTicks>=10*WORLD_TICKS_PER_SECOND&&b.water<4){b.water++;b.waterElapsedTicks-=10*WORLD_TICKS_PER_SECOND;}if(b.water>=4)b.waterElapsedTicks=0;}
  for(const a of this.#animals){
   a.previousX=a.x;a.previousY=a.y;a.cooldownTicks=Math.max(0,a.cooldownTicks-1);
   if(a.stage==="baby"){a.ageTicks=Math.min(ANIMAL_GROWTH_TICKS,a.ageTicks+1);if(a.ageTicks>=ANIMAL_GROWTH_TICKS){a.stage="adult";a.growthProgress=1;}else a.growthProgress=a.ageTicks/ANIMAL_GROWTH_TICKS;}
   if(a.fedTicks>0){a.fedTicks--;const product=rules[a.type].product;if(product){const b=this.#buildings.find(x=>x.id===a.buildingId),eff=this.#eff(b?this.#group(b,a.type).length:1),intervalTicks=Math.max(1,Math.ceil(30*WORLD_TICKS_PER_SECOND/eff));a.productionElapsedTicks++;while(a.productionElapsedTicks>=intervalTicks){if(this.#items[product]<this.#buildings.length*10)this.#items[product]++;a.productionElapsedTicks-=intervalTicks;}}}
   a.thirstElapsedTicks++;if(a.thirstElapsedTicks>=60*WORLD_TICKS_PER_SECOND)a.thirsty=true;
   const home=this.#buildingById.get(a.buildingId);if(!home)continue;const group=this.#group(home,a.type);
   let current=this.#buildingById.get(a.currentBuildingId)??home;
   if(a.thirsty){
    const waterTarget=group.filter(b=>b.puddle&&b.water>0)
     .map(b=>({building:b,distance:Math.hypot(b.position[0]+.5-a.x,b.position[1]+.5-a.y)}))
     .filter(candidate=>candidate.distance<=1.05)
     .sort((left,right)=>left.distance-right.distance)[0]?.building;
    if(waterTarget){waterTarget.water--;a.thirsty=false;a.thirstElapsedTicks=0;a.goalBuildingId="";a.vx=0;a.vy=0;a.waitTicks=Math.round((12+this.#random()*8)*WORLD_TICKS_PER_SECOND);continue;}
   }
   let goal=group.find(b=>b.id===a.goalBuildingId);
   if(a.waitTicks>0){a.waitTicks--;a.vx=0;a.vy=0;continue;}
   if(!goal||Math.hypot(a.targetX-a.x,a.targetY-a.y)<.12){
    if(goal&&Math.hypot(a.targetX-a.x,a.targetY-a.y)<.12){a.x=a.targetX;a.y=a.targetY;a.vx=0;a.vy=0;a.currentBuildingId=a.waypointBuildingId;current=this.#buildingById.get(a.currentBuildingId)??current;if(a.currentBuildingId!==goal.id){this.#setAnimalWaypoint(a,this.#nextStep(current,goal,group)??goal,group);}}
    else{
     const roamingPlots=group.filter(b=>!b.puddle);
     const choices=roamingPlots.length?roamingPlots:group;
     const destination=choices[Math.min(choices.length-1,Math.floor(this.#random()*choices.length))]??current;
     this.#setAnimalGoal(a,current,destination,group);goal=destination;
    }
   }
   if(goal&&Math.hypot(a.targetX-a.x,a.targetY-a.y)<.12){
    if(a.currentBuildingId===goal.id){a.waitTicks=Math.round((15+this.#random()*15)*WORLD_TICKS_PER_SECOND);a.goalBuildingId="";}
   }
   this.#moveAnimal(a,group);
  }
  this.#tryAutomaticBreeding();
 }

 clearPlotsForMaze(positions:readonly Position[]){
  const keys=new Set(positions.map(p=>p[0]+","+p[1]));
  const removed=this.#buildings.filter(b=>keys.has(b.position[0]+","+b.position[1]));
  if(!removed.length)return;
  const removedIds=new Set(removed.map(b=>b.id));
  this.#buildings=this.#buildings.filter(b=>!removedIds.has(b.id));
  for(const b of removed){this.#buildingAt[this.#index(b.position)]=null;this.#buildingById.delete(b.id);}
  const survivingAnimals=this.#animals.filter(animal=>!removedIds.has(animal.buildingId));
  this.#animals.splice(0,this.#animals.length,...survivingAnimals);
  for(const a of this.#animals){
   if(removedIds.has(a.currentBuildingId)){
    a.currentBuildingId=a.buildingId;
    const homePosition=this.#buildingById.get(a.buildingId)?.position;
    if(homePosition){a.x=homePosition[0]+.5;a.y=homePosition[1]+.5;a.previousX=a.x;a.previousY=a.y;}
   }
   if(removedIds.has(a.goalBuildingId)||removedIds.has(a.waypointBuildingId)){a.goalBuildingId="";a.waypointBuildingId=a.currentBuildingId;a.targetX=a.x;a.targetY=a.y;a.vx=0;a.vy=0;}
  }
  this.#groupCache.clear();
 }
 canMove(p:Position,d:Direction){
  const m=this.#maze;if(!m||!this.#contains(m,p))return true;
  const c=m.cells[(p[1]-m.origin[1])*m.size+p[0]-m.origin[0]],v=delta[d];
  return !!c&&!c.walls[d]&&this.#contains(m,[p[0]+v[0],p[1]+v[1]]);
 }
 createMazeAt(p:Position,n:number,onBush:boolean){
  if(!onBush||this.#maze||!Number.isInteger(n)||n<1||this.#items["weird-substance"]<n||
    p[0]+n>this.#bounds.width||p[1]+n>this.#bounds.height)return false;
  const cells:Cell[]=Array.from({length:n*n},(_,i)=>({x:i%n,y:Math.floor(i/n),walls:{up:true,right:true,down:true,left:true}}));
  const seen=new Set([0]),stack=[0];
  while(stack.length){const i=stack[stack.length-1],x=i%n,y=Math.floor(i/n);
   const choices=dirs.map(d=>({d,x:x+delta[d][0],y:y+delta[d][1]})).filter(q=>q.x>=0&&q.y>=0&&q.x<n&&q.y<n&&!seen.has(q.y*n+q.x));
   if(!choices.length){stack.pop();continue;}const q=choices[Math.min(choices.length-1,Math.floor(this.#random()*choices.length))],j=q.y*n+q.x;
   cells[i].walls[q.d]=false;cells[j].walls[opposite[q.d]]=false;seen.add(j);stack.push(j);
  }
  const dist=new Map([[0,0]]),queue=[0];for(let k=0;k<queue.length;k++){const i=queue[k],c=cells[i];
   for(const d of dirs){if(c.walls[d])continue;const x=c.x+delta[d][0],y=c.y+delta[d][1],j=y*n+x;if(!dist.has(j)){dist.set(j,dist.get(i)!+1);queue.push(j);}}
  }
  const far=Math.min(n*n-1,Math.floor(this.#random()*n*n));this.#items["weird-substance"]-=n;
  this.#maze={origin:p,size:n,cells,treasure:[p[0]+far%n,p[1]+Math.floor(far/n)],relocations:0};return true;
 }
 mazeEntityAt(p:Position):"treasure"|"hedge"|null {
  if(!this.#maze||!this.#contains(this.#maze,p))return null;
  return this.#maze.treasure[0]===p[0]&&this.#maze.treasure[1]===p[1]?"treasure":"hedge";
 }
 measureTreasureAt(p:Position):Position|null {
  if(!this.#maze||!this.#contains(this.#maze,p))return null;
  return this.#maze.treasure;
 }
 harvestTreasureAt(p:Position):number|null {
  if(this.mazeEntityAt(p)!=="treasure")return null;
  const gold=this.#maze!.size*this.#maze!.size;this.#items.gold+=gold;this.#maze=null;return gold;
 }
 harvestWrongMazeTileAt(p:Position):boolean {
  if(this.mazeEntityAt(p)!=="hedge")return false;
  this.#maze=null;return true;
 }
 reuseMazeAt(p:Position,amount:number):boolean {
  const maze=this.#maze;
  if(!maze||this.mazeEntityAt(p)!=="treasure"||amount!==maze.size||this.#items["weird-substance"]<amount||maze.relocations>=300)return false;
  this.#items["weird-substance"]-=amount;  this.#items.gold+=maze.size*maze.size;
  maze.relocations++;
  const old=(maze.treasure[1]-maze.origin[1])*maze.size+maze.treasure[0]-maze.origin[0];
  let next=Math.floor(this.#random()*maze.size*maze.size);
  if(maze.size*maze.size>1&&next===old)next=(next+1)% (maze.size*maze.size);
  maze.treasure=[maze.origin[0]+next%maze.size,maze.origin[1]+Math.floor(next/maze.size)];
  for(const cell of maze.cells)for(const direction of ["right","up"] as const){
    const d=delta[direction],nx=cell.x+d[0],ny=cell.y+d[1];
    if(nx>=maze.size||ny>=maze.size||!cell.walls[direction]||this.#random()>=0.12)continue;
    cell.walls[direction]=false;
    maze.cells[ny*maze.size+nx].walls[opposite[direction]]=false;
  }
  return true;
 }
  getSnapshot():WorldExpansionSnapshot{return{
  buildings:this.#buildings.map(b=>{const species=this.#species(b),g=this.#group(b,species);return{id:b.id,type:b.type,position:b.position,groupId:g.map(x=>x.id).sort()[0],size:g.length,capacity:this.#capacity(g.length),
   population:this.#animals.filter(a=>g.some(x=>x.id===a.buildingId)).length,storageCapacity:g.length*10,
   productionEfficiency:this.#eff(g.length),reproductionEfficiency:this.#eff(g.length),puddle:b.puddle,water:b.water};}),
  animals:this.#animals.map(a=>({id:a.id,type:a.type,buildingId:a.buildingId,position:[a.x,a.y] as const,fedTicks:a.fedTicks,reproductionCooldownTicks:a.cooldownTicks,thirsty:a.thirsty,stage:a.stage,ageTicks:a.ageTicks,growthProgress:a.growthProgress})),
  maze:this.#maze?{origin:this.#maze.origin,size:this.#maze.size,treasure:this.#maze.treasure,
   cells:this.#maze.cells.map(c=>({position:[this.#maze!.origin[0]+c.x,this.#maze!.origin[1]+c.y] as Position,open:dirs.filter(d=>!c.walls[d])}))}:null,
 };}
 #safePosition(plot:Building,group:readonly Building[],x:number,y:number):[number,number]{
  const has=(dx:number,dy:number)=>group.some(candidate=>candidate.position[0]===plot.position[0]+dx&&candidate.position[1]===plot.position[1]+dy);
  const minX=plot.position[0]+(has(-1,0)?0.18:0.46),maxX=plot.position[0]+1-(has(1,0)?0.18:0.46);
  const minY=plot.position[1]+(has(0,-1)?0.18:0.46),maxY=plot.position[1]+1-(has(0,1)?0.18:0.46);
  return [Math.max(minX,Math.min(maxX,x)),Math.max(minY,Math.min(maxY,y))];
 }
 #at(p:Position){return this.#buildings.find(b=>b.position[0]===p[0]&&b.position[1]===p[1]);}
 #touches(a:Building,b:Building){return Math.abs(a.position[0]-b.position[0])+Math.abs(a.position[1]-b.position[1])===1;}
 #species(building:Building):AnimalId|null{return this.#animals.find(a=>a.buildingId===building.id)?.type??null;}
 #group(seed:Building,species:AnimalId|null=this.#species(seed)){
  const key=seed.id+":"+(species??"empty"),cached=this.#groupCache.get(key);if(cached)return cached;
  const neighborsOf=(plot:Building)=>this.#buildings.filter(other=>other.id!==plot.id&&other.type===seed.type&&this.#touches(plot,other));
  const seedSpecies=new Set(neighborsOf(seed).map(b=>this.#species(b)).filter((v):v is AnimalId=>v!==null));
  if(species===null&&seedSpecies.size>1){const isolated=[seed];this.#groupCache.set(key,isolated);return isolated;}
  const out=[seed],seen=new Set([seed.id]);
  for(let i=0;i<out.length;i++)for(const b of this.#buildings){
   const candidateSpecies=this.#species(b),adjacentSpecies=new Set(neighborsOf(b).map(x=>this.#species(x)).filter((v):v is AnimalId=>v!==null));
   if(b.type!==seed.type||seen.has(b.id)||!this.#touches(out[i],b)||(species!==null&&candidateSpecies!==null&&candidateSpecies!==species))continue;
   if(species!==null&&[...adjacentSpecies].some(v=>v!==species))continue;
   if(species===null&&adjacentSpecies.size>1)continue;
   if(species===null&&candidateSpecies!==null)species=candidateSpecies;
   out.push(b);seen.add(b.id);
  }
  this.#groupCache.set(key,out);return out;
 }
 #setAnimalGoal(a:Animal,current:Building,destination:Building,group:Building[]){a.goalBuildingId=destination.id;this.#setAnimalWaypoint(a,this.#nextStep(current,destination,group)??destination,group);}
 #setAnimalWaypoint(a:Animal,waypoint:Building,group:Building[]){
  a.waypointBuildingId=waypoint.id;
  const has=(dx:number,dy:number)=>group.some(b=>b.position[0]===waypoint.position[0]+dx&&b.position[1]===waypoint.position[1]+dy);
  const lowX=waypoint.position[0]+(has(-1,0)?0.18:0.46),highX=waypoint.position[0]+1-(has(1,0)?0.18:0.46);
  const lowY=waypoint.position[1]+(has(0,-1)?0.18:0.46),highY=waypoint.position[1]+1-(has(0,1)?0.18:0.46);
  a.targetX=lowX+this.#random()*(highX-lowX);
  a.targetY=lowY+this.#random()*(highY-lowY);
 }
 #moveAnimal(a:Animal,group:Building[]){
  const dx=a.targetX-a.x,dy=a.targetY-a.y,distance=Math.hypot(dx,dy);
  if(distance<0.035){a.x=a.targetX;a.y=a.targetY;a.vx=0;a.vy=0;return;}
  const acceleration=1.8/(WORLD_TICKS_PER_SECOND*WORLD_TICKS_PER_SECOND),maxSpeed=0.38/WORLD_TICKS_PER_SECOND,desiredSpeed=Math.min(maxSpeed,Math.sqrt(2*acceleration*distance));
  const desiredX=dx/distance*desiredSpeed,desiredY=dy/distance*desiredSpeed;
  let changeX=desiredX-a.vx,changeY=desiredY-a.vy;const change=Math.hypot(changeX,changeY),maxChange=acceleration;
  if(change>maxChange&&change>0){changeX*=maxChange/change;changeY*=maxChange/change;}
  a.vx+=changeX;a.vy+=changeY;const nextX=a.x+a.vx,nextY=a.y+a.vy;
  const px=Math.floor(nextX),py=Math.floor(nextY),candidate=px>=0&&py>=0&&px<this.#bounds.width&&py<this.#bounds.height?this.#buildingAt[py*this.#bounds.width+px]:null;
  if(!candidate||!group.includes(candidate)){a.vx=0;a.vy=0;return;}
  const has=(dx:number,dy:number)=>group.some(b=>b.position[0]===px+dx&&b.position[1]===py+dy);
  const minX=px+(has(-1,0)?0:0.46),maxX=px+1-(has(1,0)?0:0.46);
  const minY=py+(has(0,-1)?0:0.46),maxY=py+1-(has(0,1)?0:0.46);
  if(nextX<minX||nextX>maxX||nextY<minY||nextY>maxY){a.vx=0;a.vy=0;return;}
  a.x=nextX;a.y=nextY;
 }
 #nextStep(from:Building,to:Building,group:Building[]){if(from.id===to.id)return from;const traversable=group.some(b=>!b.puddle)?group.filter(b=>!b.puddle):group;const queue=[from],seen=new Set([from.id]),first=new Map<string,Building>();for(let i=0;i<queue.length;i++){const node=queue[i];for(const next of traversable){if(seen.has(next.id)||!this.#touches(node,next))continue;seen.add(next.id);first.set(next.id,node.id===from.id?next:first.get(node.id)!);if(next.id===to.id)return first.get(next.id);queue.push(next);}}return undefined;}
 #index(p:Position){return p[1]*this.#bounds.width+p[0];}
 #capacity(n:number){return n<4?0:1+Math.floor((n-4)/2);}
 #eff(n:number){return 1+Math.min(3,Math.max(0,n-1))*.1;}
 #contains(m:Maze,p:Position){return p[0]>=m.origin[0]&&p[1]>=m.origin[1]&&p[0]<m.origin[0]+m.size&&p[1]<m.origin[1]+m.size;}
}
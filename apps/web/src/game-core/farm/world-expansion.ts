import type { FarmBounds } from "./farm-bounds.ts";
import type { Direction, Position } from "../drone/drone-state.ts";
import type { ItemId } from "./items.ts";
export type BuildingType = "barn" | "henhouse";
export type AnimalId = "cow" | "sheep" | "pig" | "chicken" | "duck";
export type WorldExpansionSnapshot = Readonly<{
  buildings: readonly Readonly<{id:string;type:BuildingType;position:Position;groupId:string;size:number;capacity:number;population:number;storageCapacity:number;productionEfficiency:number;reproductionEfficiency:number;puddle:boolean;water:number}>[];
  animals: readonly Readonly<{id:string;type:AnimalId;buildingId:string;position:readonly [number,number];fedSeconds:number;reproductionCooldown:number;thirsty:boolean}>[];
  maze: Readonly<{origin:Position;size:number;treasure:Position;cells:readonly Readonly<{position:Position;open:readonly Direction[]}>[]}> | null;
}>;
type Building={id:string;type:BuildingType;position:Position;puddle:boolean;water:number;waterElapsed:number};
type Animal={id:string;type:AnimalId;buildingId:string;x:number;y:number;targetX:number;targetY:number;fed:number;cooldown:number;elapsed:number;thirstElapsed:number;thirsty:boolean};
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
 #buildings:Building[]=[]; #animals:Animal[]=[]; #maze:Maze|null=null; #bid=1; #aid=1;
 constructor(bounds:FarmBounds,items:Record<ItemId,number>,random:()=>number){this.#bounds=bounds;this.#items=items;this.#random=random;}
 clear(){this.#buildings=[];this.#animals=[];this.#maze=null;this.#bid=1;this.#aid=1;}
 buildAt(p:Position,type:BuildingType){
  if(p[0]<0||p[1]<0||p[0]>=this.#bounds.width||p[1]>=this.#bounds.height)return false;
  if(this.#buildings.some(b=>b.position[0]===p[0]&&b.position[1]===p[1]))return false;
  this.#buildings.push({id:"building-"+this.#bid++,type,position:p});return true;
 }
 addAnimalAt(p:Position,type:AnimalId){
  const b=this.#at(p);if(!b||b.type!==rules[type].building)return false;
  const group=this.#group(b,type),herd=this.#animals.filter(a=>group.some(g=>g.id===a.buildingId));
  if(herd.some(a=>a.type!==type))return false;
  if(this.#animals.filter(a=>a.type===type).length>=16)return false;
  if(herd.length>=this.#capacity(group.length))return false;
  const x=b.position[0]+0.5,y=b.position[1]+0.5;
  this.#animals.push({id:"animal-"+this.#aid++,type,buildingId:b.id,x,y,targetX:x,targetY:y,fed:0,cooldown:0,elapsed:0,thirstElapsed:0,thirsty:false});return true;
 }
 setPuddleAt(p:Position,active:boolean){const b=this.#at(p);if(!b)return;b.puddle=active;b.water=active?4:0;b.waterElapsed=0;}
 hasBuildingAt(p:Position){return !!this.#at(p);}
 advance(seconds:number){
  for(const b of this.#buildings){if(!b.puddle||b.water>=4)continue;b.waterElapsed+=seconds;while(b.waterElapsed>=10&&b.water<4){b.water++;b.waterElapsed-=10;}}
  for(const a of this.#animals){
   a.cooldown=Math.max(0,a.cooldown-seconds);
   if(a.fed>0){const active=Math.min(seconds,a.fed);a.fed=Math.max(0,a.fed-seconds);const product=rules[a.type].product;if(product){const b=this.#buildings.find(x=>x.id===a.buildingId),eff=this.#eff(b?this.#group(b).length:1),interval=30/eff;a.elapsed+=active;while(a.elapsed+1e-9>=interval){if(this.#items[product]<this.#buildings.length*10)this.#items[product]++;a.elapsed-=interval;}}}
   a.thirstElapsed+=seconds;if(a.thirstElapsed>=30)a.thirsty=true;
   const home=this.#buildings.find(b=>b.id===a.buildingId);if(!home)continue;const group=this.#group(home);
   const current=this.#buildings.find(b=>Math.floor(a.x)===b.position[0]&&Math.floor(a.y)===b.position[1])??home;
   let destination:Building|undefined;
   if(a.thirsty){const waterPlots=group.filter(b=>b.puddle&&b.water>0);if(waterPlots.length){destination=waterPlots.reduce((best,b)=>!best||Math.hypot(b.position[0]+.5-a.x,b.position[1]+.5-a.y)<Math.hypot(best.position[0]+.5-a.x,best.position[1]+.5-a.y)?b:best,undefined as Building|undefined);}}
   if(!destination&&Math.hypot(a.targetX-a.x,a.targetY-a.y)<0.08){
    const neighbors=group.filter(b=>this.#touches(current,b));
    destination=neighbors.length?neighbors[Math.min(neighbors.length-1,Math.floor(this.#random()*neighbors.length))]:current;
    a.targetX=destination.position[0]+.5;a.targetY=destination.position[1]+.5;
   }else if(destination){
    const next=this.#nextStep(current,destination,group);if(next){a.targetX=next.position[0]+.5;a.targetY=next.position[1]+.5;}
   }
   const dx=a.targetX-a.x,dy=a.targetY-a.y,distance=Math.hypot(dx,dy),step=Math.min(distance,1.25*seconds);
   if(distance>1e-6){a.x+=dx/distance*step;a.y+=dy/distance*step;}
   if(a.thirsty&&destination&&Math.hypot(a.x-(destination.position[0]+.5),a.y-(destination.position[1]+.5))<.12&&destination.water>0){destination.water--;a.thirsty=false;a.thirstElapsed=0;}
  }
 }
}
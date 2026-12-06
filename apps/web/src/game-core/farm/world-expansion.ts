import type { FarmBounds } from "./farm-bounds.ts";
import type { Direction, Position } from "../drone/drone-state.ts";
import type { ItemId } from "./items.ts";
export type BuildingType = "barn" | "henhouse";
export type AnimalId = "cow" | "sheep" | "pig" | "chicken" | "duck";
export type WorldExpansionSnapshot = Readonly<{
  buildings: readonly Readonly<{id:string;type:BuildingType;position:Position;groupId:string;size:number;capacity:number;population:number;storageCapacity:number;productionEfficiency:number;reproductionEfficiency:number}>[];
  animals: readonly Readonly<{id:string;type:AnimalId;buildingId:string;fedSeconds:number;reproductionCooldown:number}>[];
  maze: Readonly<{origin:Position;size:number;treasure:Position;cells:readonly Readonly<{position:Position;open:readonly Direction[]}>[]}> | null;
}>;
type Building={id:string;type:BuildingType;position:Position};
type Animal={id:string;type:AnimalId;buildingId:string;fed:number;cooldown:number;elapsed:number};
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
const FOOTPRINT=4;
export class FarmWorldExpansion {
 #bounds:FarmBounds; #items:Record<ItemId,number>; #random:()=>number;
 #buildings:Building[]=[]; #animals:Animal[]=[]; #maze:Maze|null=null; #bid=1; #aid=1;
 constructor(bounds:FarmBounds,items:Record<ItemId,number>,random:()=>number){this.#bounds=bounds;this.#items=items;this.#random=random;}
 clear(){this.#buildings=[];this.#animals=[];this.#maze=null;this.#bid=1;this.#aid=1;}
 buildAt(p:Position,type:BuildingType){
  if(p[0]<0||p[1]<0||p[0]+FOOTPRINT>this.#bounds.width||p[1]+FOOTPRINT>this.#bounds.height)return false;
  const overlaps=this.#buildings.some(b=>p[0]<b.position[0]+FOOTPRINT&&p[0]+FOOTPRINT>b.position[0]&&p[1]<b.position[1]+FOOTPRINT&&p[1]+FOOTPRINT>b.position[1]);
  if(overlaps)return false;
  this.#buildings.push({id:"building-"+this.#bid++,type,position:p});return true;
 }
 addAnimalAt(p:Position,type:AnimalId){
  const b=this.#at(p);if(!b||b.type!==rules[type].building)return false;
  const group=this.#group(b),herd=this.#animals.filter(a=>group.some(g=>g.id===a.buildingId));
  if(herd.some(a=>a.type!==type)||herd.length>=group.length*2)return false;
  this.#animals.push({id:"animal-"+this.#aid++,type,buildingId:b.id,fed:0,cooldown:0,elapsed:0});return true;
 }
 feedAt(p:Position){
  const b=this.#at(p);if(!b)return false;const g=this.#group(b);
  const a=this.#animals.find(x=>g.some(y=>y.id===x.buildingId)&&x.fed<=0&&this.#items[rules[x.type].food]>=1);if(!a)return false;
  const food=rules[a.type].food;
  this.#items[food]--;a.fed=60;return true;
 }
 slaughterAt(p:Position,type:AnimalId){
  const b=this.#at(p);if(!b||b.type!==rules[type].building)return false;
  const g=this.#group(b),i=this.#animals.findIndex(a=>a.type===type&&g.some(x=>x.id===a.buildingId));
  if(i<0)return false;const meat=rules[type].meat;if(this.#items[meat]>=this.#buildings.length*10)return false;
  this.#items[meat]++;this.#animals.splice(i,1);return true;
 }
 breedAt(p:Position){
  const b=this.#at(p);if(!b)return false;const g=this.#group(b);
  const herd=this.#animals.filter(a=>g.some(x=>x.id===a.buildingId));
  if(herd.length>=g.length*2||this.#items.wood<1)return false;
  const a=herd.find(x=>x.cooldown<=0&&herd.some(y=>y.id!==x.id&&y.type===x.type&&y.cooldown<=0));
  if(!a)return false;const mate=herd.find(x=>x.id!==a.id&&x.type===a.type&&x.cooldown<=0)!;
  const cd=120/this.#eff(g.length);this.#items.wood--;a.cooldown=cd;mate.cooldown=cd;
  this.#animals.push({id:"animal-"+this.#aid++,type:a.type,buildingId:a.buildingId,fed:0,cooldown:cd,elapsed:0});return true;
 }
 advance(seconds:number){
  for(const a of this.#animals){a.cooldown=Math.max(0,a.cooldown-seconds);if(a.fed<=0)continue;
   const active=Math.min(seconds,a.fed);a.fed=Math.max(0,a.fed-seconds);const product=rules[a.type].product;if(!product)continue;
   const b=this.#buildings.find(x=>x.id===a.buildingId),eff=this.#eff(b?this.#group(b).length:1),interval=30/eff;
   a.elapsed+=active;while(a.elapsed+1e-9>=interval){if(this.#items[product]<this.#buildings.length*10)this.#items[product]++;a.elapsed-=interval;}
  }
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
  this.#items["weird-substance"]-=amount;
  this.#items.gold+=maze.size*maze.size;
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
  buildings:this.#buildings.map(b=>{const g=this.#group(b);return{id:b.id,type:b.type,position:b.position,groupId:g[0].id,size:g.length,capacity:g.length*2,
   population:this.#animals.filter(a=>g.some(x=>x.id===a.buildingId)).length,storageCapacity:g.length*10,
   productionEfficiency:this.#eff(g.length),reproductionEfficiency:this.#eff(g.length)};}),
  animals:this.#animals.map(a=>({id:a.id,type:a.type,buildingId:a.buildingId,fedSeconds:a.fed,reproductionCooldown:a.cooldown})),
  maze:this.#maze?{origin:this.#maze.origin,size:this.#maze.size,treasure:this.#maze.treasure,
   cells:this.#maze.cells.map(c=>({position:[this.#maze!.origin[0]+c.x,this.#maze!.origin[1]+c.y] as Position,open:dirs.filter(d=>!c.walls[d])}))}:null,
 };}
 #at(p:Position){return this.#buildings.find(b=>p[0]>=b.position[0]&&p[0]<b.position[0]+FOOTPRINT&&p[1]>=b.position[1]&&p[1]<b.position[1]+FOOTPRINT);}
 #touches(a:Building,b:Building){
  const verticalOverlap=a.position[1]<b.position[1]+FOOTPRINT&&a.position[1]+FOOTPRINT>b.position[1];
  const horizontalOverlap=a.position[0]<b.position[0]+FOOTPRINT&&a.position[0]+FOOTPRINT>b.position[0];
  return (a.position[0]+FOOTPRINT===b.position[0]||b.position[0]+FOOTPRINT===a.position[0])&&verticalOverlap||
   (a.position[1]+FOOTPRINT===b.position[1]||b.position[1]+FOOTPRINT===a.position[1])&&horizontalOverlap;
 }
 #group(seed:Building){const out=[seed],seen=new Set([seed.id]);for(let i=0;i<out.length;i++)for(const b of this.#buildings)
  if(b.type===seed.type&&!seen.has(b.id)&&this.#touches(out[i],b)){out.push(b);seen.add(b.id);}return out;}
 #eff(n:number){return 1+Math.min(3,Math.max(0,n-1))*.1;}
 #contains(m:Maze,p:Position){return p[0]>=m.origin[0]&&p[1]>=m.origin[1]&&p[0]<m.origin[0]+m.size&&p[1]<m.origin[1]+m.size;}
}
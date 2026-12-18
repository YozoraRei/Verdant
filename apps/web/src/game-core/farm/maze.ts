import type { FarmBounds } from "./farm-bounds.ts";
import type { Direction, Position } from "../drone/drone-state.ts";
import type { ItemId } from "./items.ts";

export type MazeSnapshot = Readonly<{origin:Position;size:number;treasure:Position;cells:readonly Readonly<{position:Position;open:readonly Direction[]}>[]}>;
type Cell={x:number;y:number;walls:Record<Direction,boolean>};
type Maze={origin:Position;size:number;cells:Cell[];treasure:Position;relocations:number};
const dirs:Direction[]=["up","right","down","left"];
const delta:Record<Direction,[number,number]>={up:[0,1],right:[1,0],down:[0,-1],left:[-1,0]};
const opposite:Record<Direction,Direction>={up:"down",right:"left",down:"up",left:"right"};
export class FarmMaze {
 #bounds:FarmBounds; #items:Record<ItemId,number>; #random:()=>number; #maze:Maze|null=null;
 constructor(bounds:FarmBounds,items:Record<ItemId,number>,random:()=>number){this.#bounds=bounds;this.#items=items;this.#random=random;}
 clear(){this.#maze=null;}
 snapshot():MazeSnapshot|null{return this.#maze?{origin:this.#maze.origin,size:this.#maze.size,treasure:this.#maze.treasure,
   cells:this.#maze.cells.map(c=>({position:[this.#maze!.origin[0]+c.x,this.#maze!.origin[1]+c.y] as Position,open:dirs.filter(d=>!c.walls[d])}))}:null;}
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
  #contains(m:Maze,p:Position){return p[0]>=m.origin[0]&&p[1]>=m.origin[1]&&p[0]<m.origin[0]+m.size&&p[1]<m.origin[1]+m.size;}
}

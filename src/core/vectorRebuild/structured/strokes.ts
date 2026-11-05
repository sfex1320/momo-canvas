/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Point, NumericArray, SkeletonGraph, WidthCandidate, WidthCalibration, Crossing, StrokeConflict } from './types';
interface ContinuedStroke {points:Point[];pixels:number[];edgeIds:number[];closed:boolean}
import {sub,unit,dot,dist} from './baseGeometry';

// 中心线邻域内先最小化像素 XOR；平局再比较抗锯齿覆盖率，不用内距中位数定宽。
export function calibrateWidth(points: Point[],ink: NumericArray,w: number,h: number,{maxWidth=24,step=.25}={}): WidthCalibration {
  const segments=[];let length=0;
  for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy);if(l>1e-8){segments.push({a,dx,dy,l,start:length});length+=l;}}
  if(!segments.length)return {width:1,method:'pixel-xor',samples:0,xor:0,candidates:[],localWidths:[],variation:0,paintMode:'filled'};
  const pad=maxWidth/2+1,x0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[0]))-pad)),x1=Math.min(w,Math.ceil(Math.max(...points.map(p=>p[0]))+pad)),y0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1]))-pad)),y1=Math.min(h,Math.ceil(Math.max(...points.map(p=>p[1]))+pad));
  // 仅 pad 邻域的像素会成为样本；按膨胀线段包围盒索引，不再为每个像素遍历整条长骨架。
  // 桶内沿原线段顺序登记，保留严格 d<nearest 的同距取舍与端点外侧语义。
  const cell=Math.max(4,pad),grid=segments.length>=16?new Map<number,Map<number,typeof segments>>():null;
  if(grid)for(const s of segments){
    const margin=1e-7*Math.max(1,...s.a.map(Math.abs),Math.abs(s.dx),Math.abs(s.dy)),radius=pad+margin;
    for(let y=Math.floor(Math.max(y0,Math.min(s.a[1],s.a[1]+s.dy)-radius)/cell);y<=Math.floor(Math.min(y1,Math.max(s.a[1],s.a[1]+s.dy)+radius)/cell);y++)for(let x=Math.floor(Math.max(x0,Math.min(s.a[0],s.a[0]+s.dx)-radius)/cell);x<=Math.floor(Math.min(x1,Math.max(s.a[0],s.a[0]+s.dx)+radius)/cell);x++){
      let row=grid.get(y);if(!row){row=new Map();grid.set(y,row);}let bucket=row.get(x);if(!bucket){bucket=[];row.set(x,bucket);}bucket.push(s);
    }
  }
  const bins: {distance:number;black:number}[][]=Array.from({length:Math.max(1,Math.ceil(length/6))},()=>[]),samples=[];
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++) {
    const nearby=grid?grid.get(Math.floor((y+.5)/cell))?.get(Math.floor((x+.5)/cell)):segments;if(!nearby)continue;
    let nearest=Infinity,along=0,endOutside=false;
    for(const s of nearby){const raw=((x+.5-s.a[0])*s.dx+(y+.5-s.a[1])*s.dy)/(s.l*s.l),t=Math.max(0,Math.min(1,raw)),d=Math.hypot(x+.5-s.a[0]-t*s.dx,y+.5-s.a[1]-t*s.dy);if(d<nearest){nearest=d;along=s.start+t*s.l;endOutside=raw<0&&s===segments[0]||raw>1&&s===segments[segments.length-1]!;}}
    if(nearest>pad||endOutside)continue;
    const sample={distance:nearest,black:ink[y*w+x]?1:0};samples.push(sample);bins[Math.min(bins.length-1,Math.floor(along/length*bins.length))].push(sample);
  }
  function solve(list: {distance:number;black:number}[]) {
    const candidates=[];let best: WidthCandidate|undefined;
    for(let width=.5;width<=maxWidth+1e-6;width+=step){let xor=0,loss=0;
      for(const s of list){xor+=Number((s.distance<=width/2)!==!!s.black);const coverage=Math.max(0,Math.min(1,width/2+.5-s.distance));loss+=(coverage-s.black)**2;}
      const c={width:Number(width.toFixed(3)),xor,coverageLoss:loss};candidates.push(c);
      if(!best||xor<best.xor||xor===best.xor&&loss<best.coverageLoss)best=c;
    }
    return {...best!,candidates};
  }
  const best=solve(samples),localWidths=bins.filter(b=>b.length&&b.some(s=>s.black)).map(b=>solve(b).width),sorted=[...localWidths].sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)]||best.width;
  const variation=sorted.length?(sorted[sorted.length-1]!-sorted[0])/(median||1):0;
  return {...best,method:'pixel-xor',samples:samples.length,localWidths,variation,paintMode:variation>.35?'filled':'stroke'};
}

// 小度数交点精确枚举匹配；奇数度允许一条未配对，代价为反向切线偏差。
export function pairTangents(directions: Point[]) {
  const d=directions.map(unit);
  function solve(ids: number[],skip: boolean): {pairs:number[][];unpaired:number[];cost:number} {
    if(!ids.length)return {pairs:[],unpaired:[],cost:0};
    const [a,...rest]=ids;let best: {pairs:number[][];unpaired:number[];cost:number}|null=null;
    if(skip){const r=solve(rest,false);best={...r,unpaired:[a,...r.unpaired]};}
    for(let i=0;i<rest.length;i++) {
      const b=rest[i],r=solve(rest.filter(x=>x!==b),skip),cost=r.cost+1+dot(d[a],d[b]);
      if(!best||cost<best.cost-1e-10)best={pairs:[[a,b],...r.pairs],unpaired:r.unpaired,cost};
    }return best!;
  }
  if(d.length>10)throw Error('骨架交点度数超过支持上限 10');
  const r=solve(d.map((_,i)=>i),d.length%2===1);r.pairs.sort((a,b)=>a[0]-b[0]);return r;
}
export function continueStrokes(graph: SkeletonGraph,{continuityEvidence=null}: {continuityEvidence?: ((c:Crossing,strokes:ContinuedStroke[])=>{upperStroke:number;note:string}|null)|null}={}) {
  const incidents=new Map<number,{e:number;end:"from"|"to"}[]>(),links=new Map<string,{e:number;end:"from"|"to"}>(),crossings: Crossing[]=[];
  const key=(e: number,end: string)=>`${e}:${end}`;
  graph.paths.forEach((p,e)=>{for(const end of ['from','to'] as const)if(p[end]!==null&&p[end]!==undefined){if(!incidents.has(p[end]))incidents.set(p[end],[]);incidents.get(p[end])!.push({e,end});}});
  for(const [node,list] of incidents) {
    if(list.length<3)continue;
    const directions=list.map(({e,end})=>{const p=graph.paths[e].points,q=end==='from'?p:[...p].reverse();let j=1;while(j<q.length-1&&dist(q[0],q[j])<4)j++;return sub(q[j],q[0]);});
    const matching=pairTangents(directions);
    for(const [a,b] of matching.pairs){const x=list[a],y=list[b];links.set(key(x.e,x.end),y);links.set(key(y.e,y.end),x);}
    crossings.push({strokeIds:[],upperStroke:0,basis:"",evidence:null,node,position:graph.nodes.find(n=>n.id===node)!.position,edgeIds:list.map(p=>p.e),pairs:matching.pairs.map(([a,b])=>[list[a].e,list[b].e]),unpaired:matching.unpaired.map(i=>list[i].e),tangentCost:matching.cost});
  }
  const seen=new Set<number>(),strokes: ContinuedStroke[]=[];
  function walk(start: number,end: "from"|"to") {
    let e=start,enter: "from"|"to"=end;const points: Point[]=[],pixels: number[]=[],edgeIds: number[]=[];let closed=false;
    while(!seen.has(e)) {
      seen.add(e);const p=graph.paths[e],forward=enter==='from',seq=forward?p.points:[...p.points].reverse();
      points.push(...seq.slice(points.length?1:0));pixels.push(...(forward?p.pixels||[]:[...(p.pixels||[])].reverse()));edgeIds.push(e);
      const next=links.get(key(e,forward?'to':'from'))!;if(!next)break;
      e=next.e;enter=next.end;if(e===start){closed=true;break;}
    }
    if(points.length>1)strokes.push({points,pixels,edgeIds,closed:closed||graph.paths[start].closed});
  }
  graph.paths.forEach((_p,e)=>{if(!seen.has(e)&&!links.has(key(e,'from')))walk(e,'from');else if(!seen.has(e)&&!links.has(key(e,'to')))walk(e,'to');});
  graph.paths.forEach((_p,e)=>{if(!seen.has(e))walk(e,'from');});
  for(const c of crossings) {
    c.strokeIds=strokes.map((s,i)=>s.edgeIds.some(e=>c.edgeIds.includes(e))?i:-1).filter(i=>i>=0);
    const evidence=continuityEvidence?.(c,strokes);
    c.upperStroke=evidence?.upperStroke??c.strokeIds[c.strokeIds.length-1]!??null;
    c.basis=evidence?'像素连续性':'推断：后一根在上';c.evidence=evidence||null;
  }
  return {strokes,crossings};
}

export function strokePaintOrder(n: number,crossings: Crossing[]) {
  const children=Array.from({length:n},()=>new Set<number>()),rejected: StrokeConflict[]=[];
  const reaches=(a: number,b: number,seen=new Set<number>()): boolean=>a===b||!seen.has(a)&&(seen.add(a),[...children[a]].some(c=>reaches(c,b,seen)));
  for(const c of [...crossings].sort((a,b)=>Number(b.basis==='像素连续性')-Number(a.basis==='像素连续性'))) {
    for(const lower of c.strokeIds.filter(i=>i!==c.upperStroke)) {
      if(reaches(c.upperStroke,lower)){rejected.push({lower,upper:c.upperStroke,node:c.node,reason:'交叉层序成环，保留较强/较早证据'});continue;}
      children[lower].add(c.upperStroke);
    }
  }
  const order=[],left=new Set(Array.from({length:n},(_,i)=>i));
  while(left.size){const i=[...left].find(i=>![...left].some(j=>children[j].has(i)));if(i===undefined)throw Error('鞋带层序环未消解');order.push(i);left.delete(i);}
  return {order,rejected};
}

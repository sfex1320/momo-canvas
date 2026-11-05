/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Point, Anchor, Segment, FitOptions, FitPath, Primitive } from './types';
import {add,sub,mul,dot,cross,unit,dist,resample,signedArea,pointSegment,cubicAt,deviation,checkG1,flattenSegment} from './baseGeometry';
import {cubicCandidateBounds} from './candidateBounds';

// 正值在材料内侧。孔洞由调用方给出 materialSide，不将多边形内侧误当材料内侧。
export function signedPolylineDistance(points: Point[],closed=true,materialSide=Math.sign(signedArea(points))||1): (p: Point)=>number {
  const cell=4,grid=new Map<number,Map<number,number[]>>(),segments: {a:Point;b:Point;d:Point;l:number}[]=[];
  for(let i=0;i<points.length-(closed?0:1);i++) {
    const a=points[i],b=points[(i+1)%points.length],d=sub(b,a),l=dot(d,d);if(l<1e-16)continue;
    const id=segments.length;segments.push({a,b,d,l});
    for(let y=Math.floor(Math.min(a[1],b[1])/cell);y<=Math.floor(Math.max(a[1],b[1])/cell);y++)for(let x=Math.floor(Math.min(a[0],b[0])/cell);x<=Math.floor(Math.max(a[0],b[0])/cell);x++){
      let row=grid.get(y);if(!row){row=new Map();grid.set(y,row);}if(!row.has(x))row.set(x,[]);row.get(x)!.push(id);
    }
  }
  // 查询仍逐圈、逐行访问相同线段；编号戳替代每次查询分配 Set，计数与 seen.size 等价。
  const visited=new Uint32Array(segments.length);let epoch=0;
  // 单元内的前三圈候选与查询坐标无关；按原访问次序只建一次，避免热路径反复查九宫格和去重。
  type CellCandidates={rings:number[][];seen:Set<number>};
  const cells=new Map<number,Map<number,CellCandidates>>();let cellCount=0;
  return p=>{
    if(++epoch===0xffffffff){visited.fill(0);epoch=1;}
    let best=Infinity,side=1,seenCount=0;const x=Math.floor(p[0]/cell),y=Math.floor(p[1]/cell);
    let row=cells.get(y),memo=row?.get(x);
    if(!memo&&cellCount<8192){if(!row){row=new Map();cells.set(y,row);}memo={rings:[],seen:new Set()};row.set(x,memo);cellCount++;}
    for(let r=0;r<10000;r++) {
      if(memo&&r<3){
        if(!memo.rings[r]){
          const ids:number[]=[];
          for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx+=(r&&Math.abs(dy)!==r?Math.max(1,2*r):1))for(const id of grid.get(y+dy)?.get(x+dx)||[])if(!memo.seen.has(id)){memo.seen.add(id);ids.push(id);}
          memo.rings[r]=ids;
        }
        for(const id of memo.rings[r]){
          visited[id]=epoch;seenCount++;const s=segments[id],t=Math.max(0,Math.min(1,((p[0]-s.a[0])*s.d[0]+(p[1]-s.a[1])*s.d[1])/s.l));
          const dx=p[0]-(s.a[0]+s.d[0]*t),dy=p[1]-(s.a[1]+s.d[1]*t),d=dx*dx+dy*dy,sign=Math.sign(s.d[0]*dy-s.d[1]*dx)*materialSide;
          if(d<best-1e-12||Math.abs(d-best)<=1e-12&&side===0&&sign!==0){best=d;side=sign;}
        }
      }else{
      for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx+=(r&&Math.abs(dy)!==r?Math.max(1,2*r):1)) {
        for(const id of grid.get(y+dy)?.get(x+dx)||[])if(visited[id]!==epoch) {
          // 同一公式、同一遍历与平局规则，避免最近距离热路径反复分配小数组。
          visited[id]=epoch;seenCount++;const s=segments[id],t=Math.max(0,Math.min(1,((p[0]-s.a[0])*s.d[0]+(p[1]-s.a[1])*s.d[1])/s.l));
          const dx=p[0]-(s.a[0]+s.d[0]*t),dy=p[1]-(s.a[1]+s.d[1]*t),d=dx*dx+dy*dy;
          const sign=Math.sign(s.d[0]*dy-s.d[1]*dx)*materialSide;
          // 顶点的切线延长线上，一条邻边叉积为0；等距时用另一条邻边判侧，不能把非零距离抹成0。
          if(d<best-1e-12||Math.abs(d-best)<=1e-12&&side===0&&sign!==0){best=d;side=sign;}
        }
      }
      }
      const bound=Math.min(p[0]-(x-r)*cell,(x+r+1)*cell-p[0],p[1]-(y-r)*cell,(y+r+1)*cell-p[1]);
      if(best<=bound*bound||seenCount===segments.length)return Math.sqrt(best)*side;
    }
    throw Error('有符号距离搜索超限');
  };
}
export function sidedFeasible(distances: number[],role: string,tolerance: number,limit=.3) {
  const face=role==='face';
  return distances.every(d=>d>=(face?-limit:-tolerance)-1e-9&&d<=(face?tolerance:limit)+1e-9);
}
function sidedMeasure(segments: Segment[],distance: (p:Point)=>number,step=.2) {
  let inward=0,outward=0;for(const s of segments)for(const p of flattenSegment(s,step)){const d=distance(p);inward=Math.max(inward,d);outward=Math.max(outward,-d);}
  return {inward,outward,samplingStep:step,limit:.3};
}

// 有限候选结点上的最短路：首先最少段数，其次最小累计误差；不使用最长前缀贪心。
export function minimumSegments<T extends {error?:number}>(n: number, candidate: (i:number,j:number)=>T|null,window=n): {edges:T[];count:number;cost:number} {
  const count=Array(n).fill(Infinity),cost=Array(n).fill(Infinity),prev: {i:number;e:T}[]=Array(n);count[0]=0;cost[0]=0;
  for(let j=1;j<n;j++) for(let i=Math.max(0,j-window);i<j;i++) {
    if(count[i]+1>count[j])continue;
    const e=candidate(i,j);if(!e)continue;
    const c=cost[i]+(e.error||0);
    if(count[i]+1<count[j]||c<cost[j]){count[j]=count[i]+1;cost[j]=c;prev[j]={i,e};}
  }
  if(!prev[n-1])throw Error('候选结点之间不存在容差内路径');
  const edges=[];for(let j=n-1;j>0;){const p=prev[j];edges.push(p.e);j=p.i;}
  return {edges:edges.reverse(),count:count[n-1],cost:cost[n-1]};
}
function smooth(points: Point[],closed: boolean,weight=.15,sigma=0,additive=false) {
  const p=resample(points,closed,.8),at=(i: number)=>p[closed?(i+p.length)%p.length:Math.max(0,Math.min(p.length-1,i))];
  if(sigma>0){
    const source=additive?p.map((q,i)=>!closed&&(i===0||i===p.length-1)?q:add(mul(q,1-2*weight),mul(add(at(i-1),at(i+1)),weight))):p;
    const sample=(i:number)=>source[closed?((i%source.length)+source.length)%source.length:Math.max(0,Math.min(source.length-1,i))];
    const radius=Math.ceil(sigma*3/.8),weights=Array.from({length:radius*2+1},(_,j)=>Math.exp(-.5*((j-radius)*.8/sigma)**2)),sum=weights.reduce((a,b)=>a+b,0);
    return source.map((q,i)=>!closed&&(i===0||i===source.length-1)?q:weights.reduce((a,w,j)=>add(a,mul(sample(i+j-radius),w/sum)),[0,0]));
  }
  return p.map((q,i)=>!closed&&(i===0||i===p.length-1)?q:add(mul(q,1-2*weight),mul(add(at(i-1),at(i+1)),weight)));
}
export function smoothingParameters(smoothing=50) {
  return {cornerTurn:55+.4*(smoothing-50),cornerWindowPx:4.8+.032*(smoothing-50),smoothingWeight:.03+.0004*(smoothing-50)};
}
function cornersOf(p: Point[],closed: boolean,smoothing=50,overrides:FitOptions={}) {
  const params={...smoothingParameters(smoothing),...(overrides.cornerTurn!==undefined?{cornerTurn:overrides.cornerTurn}:{}),...(overrides.cornerWindowPx!==undefined?{cornerWindowPx:overrides.cornerWindowPx}:{})};
  const n=p.length,k=Math.max(1,Math.round(params.cornerWindowPx/.8)),s=Math.max(1,Math.round(k/2)),orientation=Math.sign(signedArea(p))||1,at=(i: number)=>p[((i%n)+n)%n],candidates=[];
  for(let i=closed?0:k;i<(closed?n:n-k);i++) {
    const u=sub(p[i],at(i-k)),v=sub(at(i+k),p[i]),u2=sub(p[i],at(i-s)),v2=sub(at(i+s),p[i]);
    const t=Math.atan2(cross(u,v),dot(u,v)),t2=Math.atan2(cross(u2,v2),dot(u2,v2));
    // 两侧各约 4.8px，短尺度约 2.4px，排除低幅锯齿与宽圆弧。
    if(Math.abs(t)*180/Math.PI>=params.cornerTurn&&Math.abs(t2)>=Math.abs(t)*.65)
      candidates.push({i,score:Math.abs(t),angle:180-t*orientation*180/Math.PI});
  }
  candidates.sort((a,b)=>b.score-a.score);const keep: {i:number;score:number;angle:number}[]=[];
  for(const c of candidates)if(!keep.some(d=>{const x=Math.abs(d.i-c.i);return Math.min(x,closed?n-x:Infinity)<k;}))keep.push(c);
  return keep.sort((a,b)=>a.i-b.i);
}
const clamp=(x: number,a: number,b: number)=>Math.max(a,Math.min(b,x));
function fitCubic(p: Point[],t0: Point,t1: Point,samples:{edgeLengths:Float64Array;coordinates:Float64Array;parameters:Float64Array},offset:number,last:number,maxError:number): Segment & {error:number;loss:number} {
  const {edgeLengths,coordinates,parameters:u}=samples,start=p[offset],end=p[last],count=last-offset+1;let length=0;u[0]=0;
  // 只缓存逐边 hypot，不用前缀和相减；每个候选仍从零按原次序累加，逐位保持弦长参数。
  for(let i=1;i<count;i++){length+=edgeLengths[offset+i-1];u[i]=length;}for(let i=0;i<count;i++)u[i]/=length||1;
  let c!: Segment;
  for(let iter=0;iter<4;iter++) {
    let aa=0,ab=0,bb=0,ax=0,bx=0;
    for(let i=1;i<count-1;i++) {
      const t=u[i],v=1-t,b0=v*v*v,b1=3*v*v*t,b2=3*v*t*t,b3=t*t*t;
      // 保留运算括号和累加次序，二维临时向量改为标量，避免 DP 每条候选边反复分配。
      const a0=t0[0]*b1,a1=t0[1]*b1,bx0=t1[0]*-b2,bx1=t1[1]*-b2;
      const index=(offset+i)*2,q0=coordinates[index]-(start[0]*(b0+b1)+end[0]*(b2+b3)),q1=coordinates[index+1]-(start[1]*(b0+b1)+end[1]*(b2+b3));
      aa+=a0*a0+a1*a1;ab+=a0*bx0+a1*bx1;bb+=bx0*bx0+bx1*bx1;ax+=a0*q0+a1*q1;bx+=bx0*q0+bx1*q1;
    }
    const det=aa*bb-ab*ab;let a=(ax*bb-bx*ab)/(det||1),b=(bx*aa-ax*ab)/(det||1);
    if(a<length*1e-5||b<length*1e-5||a>length*2||b>length*2)a=b=dist(start,end)/3;
    c={type:'curve',p0:start,c1:add(start,mul(t0,a)),c2:sub(end,mul(t1,b)),p1:end};
    if(iter===3)break;
    // Newton 重参数化，不把弦长时间参数误差当成几何距离。
    for(let i=1;i<count-1;i++) {
      const t=u[i],v=1-t,a=v*v*v,b=3*v*v*t,cc=3*v*t*t,e=t*t*t;
      const q0=(c.p0[0]*a+c.c1![0]*b)+(c.c2![0]*cc+c.p1[0]*e),q1=(c.p0[1]*a+c.c1![1]*b)+(c.c2![1]*cc+c.p1[1]*e);
      const d0=((c.c1![0]-c.p0[0])*(3*v*v)+(c.c2![0]-c.c1![0])*(6*v*t))+(c.p1[0]-c.c2![0])*(3*t*t);
      const d1=((c.c1![1]-c.p0[1])*(3*v*v)+(c.c2![1]-c.c1![1])*(6*v*t))+(c.p1[1]-c.c2![1])*(3*t*t);
      const dd0=((c.c2![0]-c.c1![0]*2)+c.p0[0])*(6*v)+((c.p1[0]-c.c2![0]*2)+c.c1![0])*(6*t);
      const dd1=((c.c2![1]-c.c1![1]*2)+c.p0[1])*(6*v)+((c.p1[1]-c.c2![1]*2)+c.c1![1])*(6*t);
      const index=(offset+i)*2,r0=q0-coordinates[index],r1=q1-coordinates[index+1],den=(d0*d0+d1*d1)+(r0*dd0+r1*dd1);
      u[i]=clamp(t-(r0*d0+r1*d1)/(den||1),u[i-1],u[i+1]);
    }
  }
  // 此函数的两处调用只接纳 error<=maxError；已超门的候选无需继续算未使用的损失。
  let max=0,sum=0;for(let i=0;i<count;i++){const q=cubicAt(c,u[i]),index=(offset+i)*2,e=Math.hypot(coordinates[index]-q[0],coordinates[index+1]-q[1]);max=Math.max(max,e);sum+=e*e;if(max>maxError)break;}
  return {...c,error:max,loss:sum/(count||1)};
}
function ellipse(p: Point[],tolerance: number) {
  if(p.length<16)return null;
  // 旋转椭圆：以轮廓均值和二阶矩给方向，再由极值估计轴长。
  const mean=mul(p.reduce(add,[0,0]),1/p.length);let xx=0,yy=0,xy=0;
  for(const q of p){const [x,y]=sub(q,mean);xx+=x*x;yy+=y*y;xy+=x*y;}
  const theta=.5*Math.atan2(2*xy,xx-yy),cs=Math.cos(theta),sn=Math.sin(theta);
  const local=p.map(q=>{const [x,y]=sub(q,mean);return [x*cs+y*sn,-x*sn+y*cs];});
  const xs=local.map(q=>q[0]),ys=local.map(q=>q[1]),xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys),rx=(xmax-xmin)/2,ry=(ymax-ymin)/2;
  if(Math.min(rx,ry)<2)return null;
  const offset=[(xmin+xmax)/2,(ymin+ymax)/2],center=add(mean,[offset[0]*cs-offset[1]*sn,offset[0]*sn+offset[1]*cs]);
  const residual=Math.max(...local.map(q=>Math.abs(Math.hypot((q[0]-offset[0])/rx,(q[1]-offset[1])/ry)-1)*Math.min(rx,ry)));
  if(residual>Math.min(.35,tolerance*.4))return null;
  const world=([x,y]: Point)=>add(center,[x*cs-y*sn,x*sn+y*cs]),segs: Segment[]=[],k=.5522847498307936,sgn=Math.sign(signedArea(p))||1;
  for(let i=0;i<4;i++) {
    const a=sgn*i*Math.PI/2,b=sgn*(i+1)*Math.PI/2;
    const v=(t: number): Point=>[rx*Math.cos(t),ry*Math.sin(t)],tan=(t: number): Point=>[-rx*Math.sin(t)*sgn,ry*Math.cos(t)*sgn];
    segs.push({type:'curve',p0:world(v(a)),c1:world(add(v(a),mul(tan(a),k))),c2:world(sub(v(b),mul(tan(b),k))),p1:world(v(b)),geometry:Math.abs(rx-ry)<.3?'circular-arc':'elliptical-arc'});
  }
  // 三次近似也必须过测量门，不能仅凭代数残差认定几何原语。
  const error=deviation(p,segs,true,.3);if(error.max>tolerance*.75)return null;
  return {segs,primitive:{type:Math.abs(rx-ry)<.3?'circle':'ellipse',center,rx,ry,rotation:theta*180/Math.PI,residual}};
}
function circleArc(p: Point[],tolerance: number) {
  if(p.length<8)return null;
  const mean=mul(p.reduce(add,[0,0]),1/p.length);let xx=0,yy=0,xy=0,bx=0,by=0;
  for(const q of p){const [x,y]=sub(q,mean),r=x*x+y*y;xx+=x*x;yy+=y*y;xy+=x*y;bx+=x*r/2;by+=y*r/2;}
  const det=xx*yy-xy*xy;if(Math.abs(det)<1e-8)return null;
  const center=add(mean,[(bx*yy-by*xy)/det,(by*xx-bx*xy)/det]),radius=p.reduce((s,q)=>s+dist(q,center),0)/p.length;
  const residual=Math.max(...p.map(q=>Math.abs(dist(q,center)-radius)));if(radius<2||radius>10000||residual>Math.min(.3,tolerance*.3))return null;
  let sweep=0;for(let i=1;i<p.length;i++){const a=sub(p[i-1],center),b=sub(p[i],center);sweep+=Math.atan2(cross(a,b),dot(a,b));}
  if(Math.abs(sweep)<Math.PI/18||Math.abs(sweep)>Math.PI*1.98)return null;
  const start=Math.atan2(p[0][1]-center[1],p[0][0]-center[0]),count=Math.ceil(Math.abs(sweep)/(Math.PI/2)),step=sweep/count,segs: Segment[]=[],pos=(a: number)=>add(center,[radius*Math.cos(a),radius*Math.sin(a)]),tan=(a: number)=>[-Math.sin(a),Math.cos(a)];
  for(let i=0;i<count;i++){const a=start+i*step,b=a+step,k=4/3*Math.tan(step/4)*radius;segs.push({type:'curve',p0:pos(a),c1:add(pos(a),mul(tan(a),k)),c2:sub(pos(b),mul(tan(b),k)),p1:pos(b),geometry:'circular-arc'});}
  if(deviation(p,segs,false,.3).max>tolerance*.75)return null;
  return {segs,primitive:{type:'circular-arc',center,radius,sweep:sweep*180/Math.PI,residual}};
}
function assemble(input: Point[],closed: boolean,segments: Segment[],corners: {position:Point;angle:number}[],primitive: Primitive|null,options: FitOptions & {tolerance:number}): FitPath {
  const anchors: Anchor[]=[];
  for(let i=0;i<segments.length+(closed?0:1);i++) {
    const next=segments[i],prev=segments[(i-1+segments.length)%segments.length],position=next?.p0||prev.p1;
    const corner=corners.find(c=>dist(c.position,position)<.01),endpoint=!closed&&(i===0||i===segments.length);
    anchors.push({position,type:corner?'corner':endpoint?'endpoint':'smooth',angle:corner?.angle??null,handleIn:endpoint&&i===0||prev.type==='line'?null:prev.c2!,handleOut:!next||next.type==='line'?null:next.c1!});
  }
  for(let i=0;i<segments.length;i++){segments[i].from=i;segments[i].to=(i+1)%anchors.length;segments[i].geometry??=segments[i].type==='line'?'straight':'cubic-bezier';}
  const path: FitPath={g1:{maxSin:0},closed,anchors,segments,primitive:primitive||null,sourcePointCount:input.length,deviation:deviation(input,segments,closed,.25),optimizer:{method:'固定切线、有限候选锚点的动态规划最少段数；同段数选较小误差',candidateStep:2.4,tolerance:options.tolerance,smoothing:'0.8px 弧长重采样，三点 0.15/0.7/0.15',cornerWindowPx:4.8,cornerTurn:55}};
  path.optimizer.sidePolicy=options.sidePolicy||null;
  if(options.sidePolicy){path.optimizer.smoothing='0.8px 弧长重采样，三点 0.03/0.94/0.03';path.optimizer.fitBias=options.bias??.14;path.optimizer.signedCheckStep=.125;path.optimizer.limitedSide=.3;path.optimizer.feasibilityMargin=.03;}
  if(options.signedDistance)path.sidedDeviation=sidedMeasure(segments,options.signedDistance,.125);
  if(options.smoothing!==undefined){const params=smoothingParameters(options.smoothing);path.optimizer.cornerTurn=params.cornerTurn;path.optimizer.cornerWindowPx=params.cornerWindowPx;path.optimizer.smoothing=`0.8px 弧长重采样，三点权重 ${params.smoothingWeight}`;}
  if(options.outerLimit!==undefined&&options.outerLimit!==.27)path.optimizer.limitedSide=options.outerLimit+.03;
  path.g1=checkG1(path);return path;
}
export function fitPath(input: Point[],closed=true,{tolerance=1,...opts}: FitOptions={}): FitPath {
  if(input.length<2)throw Error('路径至少需要两个点');
  if(closed&&opts.contourBudget!==undefined)return fitContourHierarchy(input,{...opts,tolerance});
  const options={...opts,tolerance};let p=smooth(input,closed,opts.smoothing===undefined?(opts.sidePolicy ? .03 : .15):smoothingParameters(opts.smoothing).smoothingWeight,opts.smoothingSigma,opts.additiveSmoothing);
  if(opts.sidePolicy&&closed){const original=p,side=opts.materialSide??(Math.sign(signedArea(input))||1),magnitude=opts.bias??.14,bias=opts.sidePolicy==='face' ? magnitude : -magnitude;
    p=original.map((q,i)=>{const t=unit(sub(original[(i+2)%original.length],original[(i-2+original.length)%original.length]));return add(q,mul([-t[1],t[0]],bias*side));});
  }
  const distance=opts.sidePolicy?(opts.signedDistance??signedPolylineDistance(input,closed,opts.materialSide)):null;
  options.signedDistance=distance;
  if(distance&&opts.smoothingSigma){
    // 平滑不穿过尖角或细小孔洞的预算边界；沿原采样点到平滑点收回，不移动原轮廓。
    const raw=resample(input,closed,.8),face=opts.sidePolicy==='face',low=-Math.min(opts.symmetricLimit??Infinity,face?opts.outerLimit??.27:tolerance)+.04,high=Math.min(opts.symmetricLimit??Infinity,face?tolerance:opts.outerLimit??.27)-.04;
    p=p.map((q,i)=>{const d=distance(q);if(d>=low&&d<=high)return q;const a=raw[i];let lo=0,hi=1;for(let j=0;j<10;j++){const t=(lo+hi)/2,v=add(a,mul(sub(q,a),t)),e=distance(v);if(e>=low&&e<=high)lo=t;else hi=t;}return add(a,mul(sub(q,a),lo));});
  }
  const corners=cornersOf(p,closed,opts.smoothing,opts),cornerMap=new Map(corners.map(c=>[c.i,c]));
  const endpoints=new WeakMap<Point,number>(),endDistance=(point:Point)=>{let value=endpoints.get(point);if(value===undefined){value=distance!(point);endpoints.set(point,value);}return value;};
  const sampleDistance=(s:Segment,i:number,n:number)=>i===0?endDistance(s.p0):i===n?endDistance(s.p1):distance!(cubicAt(s,i/n));
  const feasible=(segments: Segment[])=>{
    if(!distance)return true;
    // 与 flattenSegment 相同的采样公式和次序，逐点检查，失败时不再分配其余采样点。
    const face=opts.sidePolicy==='face',limit=opts.outerLimit??.27,low=-Math.min(opts.symmetricLimit??Infinity,face?limit:tolerance)-1e-9,high=Math.min(opts.symmetricLimit??Infinity,face?tolerance:limit)+1e-9;
    for(const s of segments){
      if(s.type==='line'){for(const p of [s.p0,s.p1]){const d=endDistance(p);if(!(d>=low&&d<=high))return false;}}
      else {
        const l=dist(s.p0,s.c1!)+dist(s.c1!,s.c2!)+dist(s.c2!,s.p1),n=Math.max(4,Math.ceil(l/.125));
        // 先检查同一细采样格上的分散位置；只提早拒绝原本也会失败的候选。
        const checked=new Set<number>();
        for(const j of [0,8,4,2,6,1,3,5,7]){const i=Math.floor(n*j/8);if(checked.has(i))continue;checked.add(i);const d=sampleDistance(s,i,n);if(!(d>=low&&d<=high))return false;}
        for(let i=0;i<=n;i++){if(checked.has(i))continue;const d=sampleDistance(s,i,n);if(!(d>=low&&d<=high))return false;}
      }
    }
    return true;
  };
  if(!closed&&p.every(q=>pointSegment(q,p[0],p[p.length-1]!)<=tolerance*.65))return assemble(input,false,[{type:'line',p0:p[0],p1:p[p.length-1]!}],[],{type:'line'},options);
  const oval=closed&&!opts.strategy?ellipse(p,tolerance):null;
  if(oval&&feasible(oval.segs))return assemble(input,true,oval.segs,[],oval.primitive,options);
  const arc=!closed&&!opts.strategy?circleArc(p,tolerance):null;
  if(arc&&feasible(arc.segs))return assemble(input,false,arc.segs,[],arc.primitive,options);
  let cuts=corners.map(c=>c.i);
  if(closed&&cuts.length<2)cuts=[...new Set([...cuts,0,Math.floor(p.length/2)])].sort((a,b)=>a-b);
  if(!closed)cuts=[0,...cuts,p.length-1];
  const segments: Segment[]=[],actualCorners=corners.map(c=>({...c,position:p[c.i]})),at=(i: number)=>p[(i+p.length)%p.length];
  const tangent=(i: number)=>unit(sub(at(i+3),at(i-3)));
  for(let n=0;n<cuts.length-(closed?0:1);n++) {
    const a=cuts[n],b=cuts[(n+1)%cuts.length],points: Point[]=[];let i=a;
    do{points.push(p[i]);if(i===b&&points.length>1)break;i=(i+1)%p.length;}while(points.length<=p.length);
    if(points.length<2)continue;
    const edgeLengths=Float64Array.from({length:points.length-1},(_,i)=>dist(points[i],points[i+1]));
    // 连续双精度坐标复用原值，候选以区间访问；避免最内层反复解引用二维数组和复制切片。
    const coordinates=Float64Array.from({length:points.length*2},(_,i)=>points[i>>1][i%2]);
    // 每条候选使用的参数区间都会完整重写；复用缓冲不让上条候选的 Newton 参数参与本条拟合。
    const samples={edgeLengths,coordinates,parameters:new Float64Array(points.length)};
    let candidates=[];for(let j=0;j<points.length-1;j+=3)candidates.push(j);candidates.push(points.length-1);
    const startHard=cornerMap.has(a)||!closed&&a===0,endHard=cornerMap.has(b)||!closed&&b===p.length-1;
    const direction=(k: number)=>k===0&&startHard?unit(sub(points[Math.min(3,points.length-1)],points[0])):k===points.length-1&&endHard?unit(sub(points[points.length-1]!,points[Math.max(0,points.length-4)])):tangent((a+k)%p.length);
    if(opts.strategy==='adaptive'){
      // 固定原尺寸结点图；每个结点最多回看32个采样点，避免长轮廓全候选立方代价。
      // 平滑大区段先试整段；其余求同一固定图中的最少段数。放宽容差只增加可行边。
      const whole=fitCubic(points,direction(0),direction(points.length-1),samples,0,points.length-1,Infinity);
      if(whole.error<=tolerance*.8&&feasible([whole])){const {error,loss,...s}=whole;segments.push({...s,fitMax:error});continue;}
      const directions=points.map((_,i)=>direction(i));
      const window=(opts.outerLimit??.27)>.4?128:tolerance>.4?64:32;
      const dp=minimumSegments<Segment>(points.length,(lo,hi)=>{
        // 简化档另给固定64点跨段边；只多试一种跨度，避免32点窗口把低点数锁死。
        if(hi-lo>32&&hi-lo!==64&&hi-lo!==128)return null;
        if(hi-lo===1){const line:Segment={type:'line',p0:points[lo],p1:points[hi],error:0};if(feasible([line]))return line;}
        const c=fitCubic(points,directions[lo],directions[hi],samples,lo,hi,tolerance*.8);
        return c.error<=tolerance*.8&&feasible([c])?c:null;
      },window);
      segments.push(...dp.edges.map(({error,loss,...s})=>({...s,fitMax:error})));continue;
    }
    // 若最短候选跨度尚不满足误差，局部补密候选再运行同一个 DP；不放行超差边。
    const dense=[];for(let j=1;j<candidates.length;j++){const x=candidates[j-1],y=candidates[j],c=fitCubic(points,direction(x),direction(y),samples,x,y,tolerance*.8);if(c.error>tolerance*.8||!feasible([c]))for(let k=x+1;k<y;k++)dense.push(k);}
    candidates=[...new Set([...candidates,...dense])].sort((a,b)=>a-b);
    const tangents=candidates.map(direction);
    const mayFit=cubicCandidateBounds(points,candidates,tangents,tolerance*.8);
    const dp=minimumSegments<Segment>(candidates.length,(u,v)=>{
      const pa=candidates[u],pb=candidates[v],p0=points[pa],p1=points[pb],chord=unit(sub(p1,p0));
      const aligned=(u===0&&startHard||Math.abs(cross(chord,tangents[u]))<1e-6)&&(v===candidates.length-1&&endHard||Math.abs(cross(chord,tangents[v]))<1e-6);
      const line: Segment={type:'line',p0,p1,error:0};
      if((aligned||pb-pa===1)&&points.slice(pa,pb+1).every(q=>pointSegment(q,p0,p1)<=tolerance*.65)&&feasible([line]))return line;
      if(!mayFit(u,v))return null;
      const c=fitCubic(points,tangents[u],tangents[v],samples,pa,pb,tolerance*.8);
      // 预留平滑和插值误差。最终 plan 另测原始轮廓双向误差，不隐藏超差。
      if(c.error>tolerance*.8||!feasible([c]))return null;
      return c;
    });
    segments.push(...dp.edges.map(({error,loss,...s})=>({...s,fitMax:error})));
  }
  const result=assemble(input,closed,segments,actualCorners,null,options);
  if(opts.strategy)result.optimizer.method='原尺寸固定结点图最少段数：整段试拟合，32点有界DP；放宽容差只增加可行边';
  if(opts.strategy&&tolerance>.4)result.optimizer.method='原尺寸固定结点图最少段数：32点有界DP及64点跨段；放宽容差只增加可行边';
  return result;
}

/** 固定分裂树保留嵌套锚点集合；曲线共享切线，有限回缩手柄保证单侧门。 */
function fitContourHierarchy(original:Point[],options:FitOptions & {tolerance:number}):FitPath {
  const distance=options.signedDistance??signedPolylineDistance(original,true,options.materialSide),budget=options.contourBudget!,limit=options.outerLimit??.27;
  const face=options.sidePolicy==='face',low=-(face?limit:options.tolerance),high=face?options.tolerance:limit;
  const side=options.materialSide??(Math.sign(signedArea(original))||1),bias=(options.bias??0)*(face?1:-1);
  const input=original.map((p,i)=>{const t=unit(sub(original[(i+2)%original.length],original[(i-2+original.length)%original.length]));return add(p,mul([-t[1],t[0]],bias*side));});
  const allowed=(segment:Segment,margin=0)=>{
    const list=segment.type==='line'?resample([segment.p0,segment.p1],false,.125):flattenSegment(segment,.125);
    return list.every(p=>{const d=distance(p);return d>=low+margin-1e-9&&d<=high-margin+1e-9;});
  };
  let opposite=1;for(let i=2;i<input.length;i++)if(dist(input[0],input[i])>dist(input[0],input[opposite]))opposite=i;
  const keep=new Set([0,opposite]),chains=[[0,opposite],[opposite,input.length]];
  const at=(i:number)=>input[i%input.length];
  for(const chain of chains){const stack=[chain];while(stack.length){const [a,b]=stack.pop()!;let max=-1,index=-1;
    for(let i=a+1;i<b;i++){const d=pointSegment(at(i),at(a),at(b));if(d>max){max=d;index=i;}}
    if(index>=0&&(max>budget||!allowed({type:'line',p0:at(a),p1:at(b)},.015))){keep.add(index%input.length);stack.push([a,index],[index,b]);}
  }}
  const indices=[...keep].sort((a,b)=>a-b),n=indices.length;
  const smoothPoints=smooth(input,true,0,options.smoothingSigma),arc=[0];for(let i=1;i<input.length;i++)arc.push(arc[i-1]+dist(input[i-1],input[i]));
  const tangentAt=(index:number)=>{
    const nearest=Math.min(smoothPoints.length-1,Math.round(arc[index]/.8));
    return unit(sub(smoothPoints[(nearest+3)%smoothPoints.length],smoothPoints[(nearest-3+smoothPoints.length)%smoothPoints.length]));
  };
  const tangents=indices.map(tangentAt),vertices=indices.map(i=>input[i]),rounding=options.curveRounding??.02,handles=vertices.map((q,i)=>Math.min(dist(q,vertices[(i+n-1)%n]),dist(q,vertices[(i+1)%n]))*rounding);
  const incoming=[...handles],outgoing=[...handles];
  for(let i=0;i<n;i++){
    const j=(i+1)%n,a=indices[i],b=j?indices[j]:input.length,chain:Point[]=[];for(let k=a;k<=b;k++)chain.push(at(k));
    // 与可见轮廓共用固定切线三次最小二乘拟合；外缘用手柄信赖域保护原Alpha。
    const points=smooth(chain,false,0,options.smoothingSigma),samples={edgeLengths:Float64Array.from({length:points.length-1},(_,k)=>dist(points[k],points[k+1])),coordinates:Float64Array.from({length:points.length*2},(_,k)=>points[k>>1][k%2]),parameters:new Float64Array(points.length)};
    const fitted=fitCubic(points,tangents[i],tangents[j],samples,0,points.length-1,Infinity);
    outgoing[i]=Math.min(outgoing[i],dist(fitted.p0,fitted.c1!));incoming[j]=Math.min(incoming[j],dist(fitted.p1,fitted.c2!));
  }
  let segments:Segment[]=[];
  for(let pass=0;pass<12;pass++){
    segments=vertices.map((p0,i)=>{const j=(i+1)%n;return {type:'curve',p0,p1:vertices[j],c1:add(p0,mul(tangents[i],outgoing[i])),c2:sub(vertices[j],mul(tangents[j],incoming[j]))};});
    let valid=true;for(let i=0;i<n;i++)if(!allowed(segments[i])){valid=false;outgoing[i]*=.4;incoming[(i+1)%n]*=.4;}
    if(valid)break;
  }
  const result=assemble(original,true,segments,[],null,{...options,signedDistance:distance});
  result.optimizer.method='原轮廓固定分裂树的嵌套锚点；共用三次最小二乘拟合、共享切线与单侧逐段实测';
  result.optimizer.candidateStep=budget;result.optimizer.limitedSide=limit;result.optimizer.feasibilityMargin=0;
  result.optimizer.smoothing=`弧长高斯预平滑σ=${options.smoothingSigma??0}px；嵌套轮廓结点`;
  return result;
}

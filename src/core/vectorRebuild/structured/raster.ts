/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { Point, NumericArray, Purified, Region, Components, GraphPath, GraphNode, SkeletonGraph } from './types';
import { signedArea } from './baseGeometry';
const clamp=(v: number,a=0,b=1)=>Math.min(b,Math.max(a,v));
const sq=(a: ArrayLike<number>,b: ArrayLike<number>)=>{let sum=0;for(let i=0;i<a.length;i++)sum+=(a[i]-b[i])**2;return sum;};
// 源像素的8位通道反复使用同一伽马值；浮点预测色仍走完全相同的公式。
const gamma=(v:number)=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;},gamma8=Float64Array.from({length:256},(_,i)=>gamma(i));
const linearChannel=(v:number)=>Number.isInteger(v)&&v>=0&&v<256?gamma8[v]:gamma(v);
export function rgbToLab(rgb: number[]): number[]{
  const r=linearChannel(rgb[0]),g=linearChannel(rgb[1]),b=linearChannel(rgb[2]);
  const f=(t: number)=>t>.008856?Math.cbrt(t):7.787*t+16/116;
  const x=f((.4124564*r+.3575761*g+.1804375*b)/.95047),y=f(.2126729*r+.7151522*g+.072175*b),z=f((.0193339*r+.119192*g+.9503041*b)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}
/** 多像素台阶相对两侧斜率显著增大才算硬边；均匀连续渐变不会因跨度变大而被截断。 */
export const GRADIENT_EDGE_LIMITS={radius:4,delta:10,slopeRatio:1.5,coreRadius:5} as const;
export function gradientEdgeBarriers(labs:Float32Array,visible:ArrayLike<number>,w:number,h:number):Uint8Array {
 const flags=new Uint8Array(w*h),T=GRADIENT_EDGE_LIMITS;
 for(let q=0;q<w*h;q++)if(visible[q]>=0)for(let axis=0;axis<2;axis++){
  const stride=axis?w:1,pos=axis?Math.floor(q/w):q%w,length=axis?h:w;if(pos>=length-1)continue;
  const a=q-Math.min(T.radius,pos)*stride,aa=q-Math.min(T.radius*2,pos)*stride,b=q+Math.min(T.radius+1,length-pos-1)*stride,bb=q+Math.min(T.radius*2+1,length-pos-1)*stride;let cross=0,left=0,right=0;
  // 透明外轮廓已由标签隔离；只把两侧均有源像素的内部分界计作硬边。
  if(visible[a]<0||visible[b]<0||visible[aa]<0||visible[bb]<0)continue;
  for(let c=0;c<3;c++){cross+=(labs[a*3+c]-labs[b*3+c])**2;left+=(labs[a*3+c]-labs[aa*3+c])**2;right+=(labs[b*3+c]-labs[bb*3+c])**2;}
  // 图像边缘的两侧跨度不等；按真实像素跨度比较斜率，均匀斜坡在边缘也不能误报。
  const across=(b-a)/stride,l=Math.max(1,(a-aa)/stride),r=Math.max(1,(bb-b)/stride);
  if(cross>T.delta**2&&cross/(across*across)>T.slopeRatio**2*Math.max(left/(l*l),right/(r*r)))flags[q]|=1<<axis;
 }
 return flags;
}
/** 硬边带扩张后取内区；两次滑动计数保持O(N)，不让抗锯齿断口连通建筑与背景。 */
export function gradientCoreBarriers(flags:Uint8Array,w:number,h:number):Uint8Array {
 const edge=Uint8Array.from(flags,(v,q)=>v||q%w&&flags[q-1]&1||q>=w&&flags[q-w]&2?1:0),horizontal=new Uint8Array(w*h),result=new Uint8Array(w*h),r=GRADIENT_EDGE_LIMITS.coreRadius;
 for(let y=0;y<h;y++){let count=0;for(let x=0;x<=Math.min(r,w-1);x++)count+=edge[y*w+x];for(let x=0;x<w;x++){horizontal[y*w+x]=count?1:0;if(x-r>=0)count-=edge[y*w+x-r];if(x+r+1<w)count+=edge[y*w+x+r+1];}}
 for(let x=0;x<w;x++){let count=0;for(let y=0;y<=Math.min(r,h-1);y++)count+=horizontal[y*w+x];for(let y=0;y<h;y++){result[y*w+x]=count?1:0;if(y-r>=0)count-=horizontal[(y-r)*w+x];if(y+r+1<h)count+=horizontal[(y+r+1)*w+x];}}
 return result;
}
function kmeans(hist: Map<number,{n:number;rgb:number[];lab:number[]}>,k: number){
  const rows=[...hist.values()],means=[rows.reduce((a,b)=>b.n>a.n?b:a).lab.slice()];
  while(means.length<k){let best=rows[0],score=-1;for(const r of rows){let nearest=Infinity;for(const m of means)nearest=Math.min(nearest,sq(m,r.lab));const s=nearest*Math.sqrt(r.n);if(s>score){score=s;best=r;}}means.push(best.lab.slice());}
  let assignments: number[]=[];
  for(let iter=0;iter<30;iter++){
    const sums=means.map(()=>[0,0,0,0]);assignments=rows.map(r=>{let id=0,distance=Infinity;for(let i=0;i<means.length;i++){const d=sq(means[i],r.lab);if(d<distance){distance=d;id=i;}}for(let j=0;j<3;j++)sums[id][j]+=r.lab[j]*r.n;sums[id][3]+=r.n;return id;});
    let shift=0;for(let i=0;i<k;i++)if(sums[i][3]){const m=sums[i].slice(0,3).map(v=>v/sums[i][3]);shift+=sq(m,means[i]);means[i]=m;}if(shift<.001)break;
  }
  let error=0,n=0;for(let i=0;i<rows.length;i++){error+=sq(rows[i].lab,means[assignments[i]])*rows[i].n;n+=rows[i].n;}
  // 取簇内最密集的原始颜色，防止平均值被边缘污染成灰黑/灰白。
  const colors=means.map((m,id)=>{const group=rows.filter((_r,i)=>assignments[i]===id);return (group.length?group.reduce((a,b)=>b.n/(1+sq(b.lab,m)*.02)>a.n/(1+sq(a.lab,m)*.02)?b:a):rows.reduce((a,b)=>sq(b.lab,m)<sq(a.lab,m)?b:a)).rgb;});
  return {colors,error:error/n};
}
export function purify(rgba: NumericArray,w: number,h: number,options: {flatDelta?:number;colorCount?:number}={}): Purified{
  const hist=new Map<number,{n:number;rgb:number[];lab:number[]}>(),labs=new Float32Array(w*h*3),rgb=new Uint8Array(w*h*3),stable=new Uint8Array(w*h);
  let transparent=false;
  // 同一8位源RGB共享Lab；浮点输入保留逐像素原公式，缓存仅存在于本次主色计算。
  const byteSource=rgba instanceof Uint8Array||rgba instanceof Uint8ClampedArray,sourceLabs=new Map<number,number[]>();
  for(let i=0;i<w*h;i++){
    if(rgba[i*4+3]<255)transparent=true;
    const r=rgba[i*4],g=rgba[i*4+1],b=rgba[i*4+2],key=r*65536+g*256+b;rgb[i*3]=r;rgb[i*3+1]=g;rgb[i*3+2]=b;
    let lab=byteSource?sourceLabs.get(key):undefined;
    if(!lab){lab=rgbToLab([r,g,b]);if(byteSource){if(sourceLabs.size>=32768)sourceLabs.clear();sourceLabs.set(key,lab);}}
    labs.set(lab,i*3);
  }
  let stableCount=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;if(rgba[i*4+3]<128)continue;let max=0;for(const d of [-1,1,-w,w]){let sum=0;for(let c=0;c<3;c++)sum+=(labs[i*3+c]-labs[(i+d)*3+c])**2;max=Math.max(max,sum);}
    if(max>(options.flatDelta??3)**2)continue;stable[i]=1;stableCount++;
    const key=(rgb[i*3]>>2)*65536+(rgb[i*3+1]>>2)*256+(rgb[i*3+2]>>2);let row=hist.get(key);if(!row){const color=[rgb[i*3],rgb[i*3+1],rgb[i*3+2]];row={n:0,rgb:color,lab:rgbToLab(color)};hist.set(key,row);}row.n++;
  }
  if(hist.size<3){for(let i=0;i<w*h;i++){if(rgba[i*4+3]<128)continue;const key=rgb[i*3]*65536+rgb[i*3+1]*256+rgb[i*3+2];let row=hist.get(key);if(!row){const c=[rgb[i*3],rgb[i*3+1],rgb[i*3+2]];row={n:0,rgb:c,lab:rgbToLab(c)};hist.set(key,row);}row.n++;}}
  if(!hist.size)throw Error('原图没有 Alpha≥128 的可见前景，无法拟合矢量部件');
  if(options.colorCount!==undefined&&(!Number.isInteger(options.colorCount)||options.colorCount<2||options.colorCount>32))throw Error('颜色数必须为2–32的整数');
  const candidates=[];for(let k=options.colorCount??Math.min(3,hist.size);k<=(options.colorCount??Math.min(6,hist.size));k++)candidates.push({k,...kmeans(hist,k)});
  if(!candidates.length)throw Error('主色样本不足');
  let chosen=candidates[0];for(let i=1;i<candidates.length;i++){
    const prev=candidates[i-1],now=candidates[i];if(prev.error<4||(prev.error-now.error)/Math.max(prev.error,1)<.25)break;
    const ls=now.colors.map(rgbToLab),min=Math.min(...ls.flatMap((a,j)=>ls.slice(j+1).map(b=>Math.sqrt(sq(a,b)))));if(min<14)break;chosen=now;
  }
  const colors=chosen.colors.sort((a,b)=>rgbToLab(b)[0]-rgbToLab(a)[0]),paletteLabs=colors.map(rgbToLab),labels=new Int16Array(w*h),coverages=colors.map(()=>new Float32Array(w*h)),counts=colors.map(()=>0);let mixedPixels=0;
  // RGB 重复值共享最近主色，保留首个同距离候选；只缓存8位源像素，浮点输入沿用逐点计算。
  const nearest=new Int16Array(w*h),minimum=new Float64Array(w*h),memo=new Map<number,{id:number;distance:number}>();
  for(let i=0;i<w*h;i++){
    const key=rgb[i*3]*65536+rgb[i*3+1]*256+rgb[i*3+2];let next=byteSource?memo.get(key):undefined;
    if(!next){let id=0,distance=Infinity;const lab=labs.subarray(i*3,i*3+3);for(let c=0;c<paletteLabs.length;c++){const d=sq(paletteLabs[c],lab);if(d<distance){id=c;distance=d;}}
      next={id,distance};if(byteSource){if(memo.size>=32768)memo.clear();memo.set(key,next);}}
    nearest[i]=next.id;minimum[i]=next.distance;
  }
  // 两个主色之间的方向与长度固定，不在每个边缘像素重复分配数组。
  const pairs=colors.flatMap((a,i)=>colors.slice(i+1).map((b,j)=>({a:i,b:i+j+1,d:b.map((v,k)=>v-a[k])}))).map(p=>({...p,length:p.d.reduce((n,v)=>n+v*v,0)||1}));
  for(let i=0;i<w*h;i++){
    if(rgba[i*4+3]<128){labels[i]=-1;coverages[nearest[i]][i]=rgba[i*4+3]/255;continue;}
    let id=nearest[i],pair:{a:number;b:number;t:number}|null=null,best=Infinity;
    if(minimum[i]>3**2){
      let neighbors=0;const x=i%w,y=Math.floor(i/w);for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h)neighbors|=1<<nearest[(y+dy)*w+x+dx];
      if(neighbors&(neighbors-1)){
        const c=[rgb[i*3],rgb[i*3+1],rgb[i*3+2]];
        for(const {a,b,d,length} of pairs){if(!(neighbors&(1<<a))||!(neighbors&(1<<b)))continue;
          let projection=0;for(let j=0;j<3;j++)projection+=(c[j]-colors[a][j])*d[j];const t=clamp(projection/length);let err=0;for(let j=0;j<3;j++)err+=(colors[a][j]+d[j]*t-c[j])**2;
          if(t>.015&&t<.985&&err<best){best=err;pair={a,b,t};}
        }
      }
    }
    if(pair&&best<45**2){const {a,b,t}=pair;coverages[a][i]=1-t;coverages[b][i]=t;id=t>.5?b:a;mixedPixels++;}
    else coverages[id][i]=1;
    for(const coverage of coverages)coverage[i]*=rgba[i*4+3]/255;
    labels[i]=id;counts[id]++;
  }
  const palette=colors.map((rgb,i)=>({id:`主色-${i+1}`,rgb,lab:paletteLabs[i],hex:'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join(''),pixels:counts[i],share:counts[i]/(w*h)}));
  return {transparent,labels,coverages,palette,diagnostics:{stablePixels:stableCount,mixedPixels,candidates:candidates.map(c=>({k:c.k,labMse:c.error})),selected:chosen.k,selection:'稳定内区Lab加权KMeans；误差<4或增色收益<25%停止；主色间ΔE>=14；不使用边缘灰增色',alphaPolicy:'原始RGB；Alpha>=128归属前景，覆盖率参与边缘拟合；低于阈值不生成独立路径'}};
}
export function components(labels: NumericArray,w: number,h: number,ignoreColor?: number): Components{
  const ids=new Int32Array(w*h).fill(-1),regions=[],queue=new Int32Array(w*h);
  for(let i=0;i<labels.length;i++)if(ids[i]<0&&labels[i]>=0&&labels[i]!==ignoreColor){
    const id: number=regions.length,color=labels[i],pixels=[];let head=0,tail=0;queue[tail++]=i;ids[i]=id;let x0=w,y0=h,x1=0,y1=0;
    while(head<tail){const p=queue[head++],x=p%w,y=Math.floor(p/w);pixels.push(p);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      // 左、右、上、下的入队顺序保持不变；避免为每个像素分配邻接数组。
      if(x>0&&ids[p-1]<0&&labels[p-1]===color){ids[p-1]=id;queue[tail++]=p-1;}
      if(x<w-1&&ids[p+1]<0&&labels[p+1]===color){ids[p+1]=id;queue[tail++]=p+1;}
      if(y>0&&ids[p-w]<0&&labels[p-w]===color){ids[p-w]=id;queue[tail++]=p-w;}
      if(y<h-1&&ids[p+w]<0&&labels[p+w]===color){ids[p+w]=id;queue[tail++]=p+w;}}
    regions.push({index:id,color,pixels,area:pixels.length,bbox:[x0,y0,x1+1,y1+1],firstPixel:i});
  }return {ids,regions};
}
export function removeNoise(labels: Int16Array,w: number,h: number,minArea=3){
  const cc=components(labels,w,h);let regions=0,pixels=0;
  for(const r of cc.regions)if(r.area<minArea){const counts=new Map<number,number>();for(const p of r.pixels){const x=p%w,y=Math.floor(p/w);for(const q of [x>0?p-1:-1,x<w-1?p+1:-1,y>0?p-w:-1,y<h-1?p+w:-1])if(q>=0&&labels[q]>=0&&labels[q]!==r.color)counts.set(labels[q],(counts.get(labels[q])!||0)+1);}if(!counts.size)continue;const color=[...counts].sort((a,b)=>b[1]-a[1])[0][0];for(const p of r.pixels)labels[p]=color;regions++;pixels+=r.area;}
  return {regions,pixels,minArea};
}
export function extractContours(region: Region,ids: Int32Array,labels: NumericArray,coverages: (Float32Array|null)[],w: number,h: number): Point[][]{
  const [x0,y0,x1,y1]=region.bbox,edges: {a:string;b:string;pa:Point;pb:Point}[]=[],adj=new Map<string,number[]>();
  const val=(x: number,y: number)=>{if(x<0||y<0||x>=w||y>=h)return 0;const i=y*w+x;if(ids[i]===region.index)return Math.max(.500001,coverages?.[region.color]?.[i]??1);if(labels[i]===region.color)return 0;return Math.min(.499999,coverages?.[region.color]?.[i]??0);};
  const point=(x: number,y: number,e: number,vs: number[])=>{const pairs=[[0,1],[1,2],[3,2],[0,3]],positions=[[x+.5,y+.5],[x+1.5,y+.5],[x+1.5,y+1.5],[x+.5,y+1.5]],[a,b]=pairs[e];const t=clamp((.5-vs[a])/(vs[b]-vs[a]||1));return [positions[a][0]+t*(positions[b][0]-positions[a][0]),positions[a][1]+t*(positions[b][1]-positions[a][1])];};
  const key=(x: number,y: number,e: number)=>e===0?`h${x},${y}`:e===1?`v${x+1},${y}`:e===2?`h${x},${y+1}`:`v${x},${y}`;
  const table: Record<number,number[][]>={1:[[3,0]],2:[[0,1]],3:[[3,1]],4:[[1,2]],5:[[3,0],[1,2]],6:[[0,2]],7:[[3,2]],8:[[2,3]],9:[[0,2]],10:[[0,1],[2,3]],11:[[1,2]],12:[[1,3]],13:[[0,1]],14:[[3,0]]};
  for(let y=y0-1;y<y1;y++){
    let left=val(x0-1,y),belowLeft=val(x0-1,y+1);
    for(let x=x0-1;x<x1;x++){
      const right=val(x+1,y),belowRight=val(x+1,y+1),code=(left>=.5?1:0)+(right>=.5?2:0)+(belowRight>=.5?4:0)+(belowLeft>=.5?8:0),pairs=table[code];
      if(pairs){const vs=[left,right,belowRight,belowLeft];
        for(const [a,b] of pairs){const id=edges.length,edge={a:key(x,y,a),b:key(x,y,b),pa:point(x,y,a,vs),pb:point(x,y,b,vs)};edges.push(edge);for(const k of [edge.a,edge.b]){if(!adj.has(k))adj.set(k,[]);adj.get(k)!.push(id);}}
      }
      left=right;belowLeft=belowRight;
    }
  }
  const seen=new Set<number>(),loops: Point[][]=[];
  for(let i=0;i<edges.length;i++)if(!seen.has(i)){
    const loop=[],start=edges[i].a;let id: number|undefined=i,k=start,guard=0;
    while(!seen.has(id!)&&guard++<=edges.length){seen.add(id!);const e=edges[id!],forward=e.a===k;loop.push(forward?e.pa:e.pb);k=forward?e.b:e.a;if(k===start)break;id=(adj.get(k)!||[]).find(j=>!seen.has(j));if(id===undefined)throw Error('亚像素轮廓不闭合');}
    if(loop.length>=3)loops.push(loop.map(p=>[clamp(p[0],0,w),clamp(p[1],0,h)]));
  }
  return loops.sort((a,b)=>Math.abs(signedArea(b))-Math.abs(signedArea(a)));
}
// Felzenszwalb/Huttenlocher一维下包络；两次扫描给出精确欧氏距离。
function edt1(f: Float64Array,d:Float64Array,v:Int32Array,z:Float64Array){const n=f.length;let k=0;v[0]=0;z[0]=-Infinity;z[1]=Infinity;
  for(let q=1;q<n;q++){let s;do{s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);if(s<=z[k])k--;else break;}while(k>=0);k++;v[k]=q;z[k]=s;z[k+1]=Infinity;}
  k=0;for(let q=0;q<n;q++){while(z[k+1]<q)k++;d[q]=(q-v[k])**2+f[v[k]];}return d;}
export function distanceTransform(mask: NumericArray,w: number,h: number,padBackground=true){
  // 原型相同的两遍下包络与扫描顺序；复用输入行列缓冲，避免每个像素的 from 回调。
  const length=Math.max(w,h)+2,result=new Float64Array(length),sites=new Int32Array(length),breaks=new Float64Array(length+1);
  if(!padBackground){
    const tmp=new Float64Array(w*h),d=new Float32Array(w*h),row=new Float64Array(w),column=new Float64Array(h);
    for(let y=0;y<h;y++){for(let x=0;x<w;x++)row[x]=mask[y*w+x]?1e12:0;tmp.set(edt1(row,result,sites,breaks).subarray(0,w),y*w);}
    for(let x=0;x<w;x++){for(let y=0;y<h;y++)column[y]=tmp[y*w+x];const r=edt1(column,result,sites,breaks);for(let y=0;y<h;y++)d[y*w+x]=Math.sqrt(r[y]);}
    return d;
  }
  const pw=w+2,ph=h+2,tmp=new Float64Array(pw*ph),d=new Float32Array(w*h);
  const row=new Float64Array(pw),column=new Float64Array(ph);
  for(let y=0;y<ph;y++){for(let x=0;x<pw;x++)row[x]=x&&y&&x<=w&&y<=h&&mask[(y-1)*w+x-1]?1e12:0;tmp.set(edt1(row,result,sites,breaks).subarray(0,pw),y*pw);}
  for(let x=1;x<=w;x++){for(let y=0;y<ph;y++)column[y]=tmp[y*pw+x];const r=edt1(column,result,sites,breaks);for(let y=1;y<=h;y++)d[(y-1)*w+x-1]=Math.sqrt(r[y]);}return d;
}
export function skeletonize(mask: NumericArray,w: number,h: number){
  const m=Uint8Array.from(mask),remove=new Int32Array(w*h);
  // 两个子迭代仍完整扫描原网格，统一删除；仅复用删除缓冲并消除逐像素邻接数组。
  let changed=true;while(changed){changed=false;for(let phase=0;phase<2;phase++){
    let count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(!m[i])continue;
      const n=y>0?m[i-w]:0,ne=y>0&&x<w-1?m[i-w+1]:0,e=x<w-1?m[i+1]:0,se=y<h-1&&x<w-1?m[i+w+1]:0;
      const s=y<h-1?m[i+w]:0,sw=y<h-1&&x>0?m[i+w-1]:0,west=x>0?m[i-1]:0,nw=y>0&&x>0?m[i-w-1]:0;
      const b=n+ne+e+se+s+sw+west+nw,a=Number(!n&&!!ne)+Number(!ne&&!!e)+Number(!e&&!!se)+Number(!se&&!!s)+Number(!s&&!!sw)+Number(!sw&&!!west)+Number(!west&&!!nw)+Number(!nw&&!!n);
      if(b<2||b>6||a!==1)continue;
      if(phase===0?n*e*s===0&&e*s*west===0:n*e*west===0&&n*s*west===0)remove[count++]=i;
    }for(let j=0;j<count;j++)m[remove[j]]=0;if(count)changed=true;
  }}return m;
}
export function skeletonGraph(skeleton: Uint8Array,w: number,h: number): SkeletonGraph{
  const points=[];for(let i=0;i<skeleton.length;i++)if(skeleton[i])points.push(i);
  const neighbors=(p: number)=>{const x=p%w,y=Math.floor(p/w),list=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy||x+dx<0||y+dy<0||x+dx>=w||y+dy>=h)continue;const q=p+dy*w+dx;if(!skeleton[q])continue;if(dx&&dy&&(skeleton[p+dx]||skeleton[p+dy*w]))continue;list.push(q);}return list;};
  const adjacency=new Map(points.map(p=>[p,neighbors(p)])),nodeOf=new Map<number,number>(),nodes: GraphNode[]=[];
  for(const p of points)if(adjacency.get(p)!.length!==2&&!nodeOf.has(p)){
    const cluster=[p],id=nodes.length;nodeOf.set(p,id);if(adjacency.get(p)!.length>2)for(let j=0;j<cluster.length;j++)for(const q of adjacency.get(cluster[j])!)if(adjacency.get(q)!.length>2&&!nodeOf.has(q)){nodeOf.set(q,id);cluster.push(q);}
    const position=cluster.reduce((a,q)=>[a[0]+q%w+.5,a[1]+Math.floor(q/w)+.5],[0,0]).map(v=>v/cluster.length);nodes.push({id,position,pixels:cluster,type:adjacency.get(p)!.length<=1?'endpoint':'junction'});
  }
  const used=new Set<string>(),paths: GraphPath[]=[],edgeKey=(a: number,b: number)=>Math.min(a,b)+','+Math.max(a,b),pos=(p: number): Point=>[p%w+.5,Math.floor(p/w)+.5];
  const walk=(a: number,b: number,node: number|null)=>{const chain=[node===null?pos(a):nodes[node].position],pixels=[a];let prev=a,p=b,end: number|null=null,closed=false;used.add(edgeKey(a,b));
    for(let i=0;i<=points.length;i++){
      pixels.push(p);if(nodeOf.has(p)){end=nodeOf.get(p)!;chain.push(nodes[end].position);break;}chain.push(pos(p));const q=adjacency.get(p)!.find(q=>q!==prev&&!used.has(edgeKey(p,q)));if(q===undefined){if(p===a)closed=true;break;}used.add(edgeKey(p,q));prev=p;p=q;if(p===a&&node===null){closed=true;break;}
    }if(chain.length>1)paths.push({points:chain,pixels,from:node,to:end,closed});};
  for(const node of nodes)for(const p of node.pixels)for(const q of adjacency.get(p)!)if(nodeOf.get(q)! !==node.id&&!used.has(edgeKey(p,q)))walk(p,q,node.id);
  for(const p of points)for(const q of adjacency.get(p)!)if(!used.has(edgeKey(p,q)))walk(p,q,null);
  return {nodes,endpoints:nodes.filter(n=>n.type==='endpoint'),junctions:nodes.filter(n=>n.type==='junction'),paths};
}

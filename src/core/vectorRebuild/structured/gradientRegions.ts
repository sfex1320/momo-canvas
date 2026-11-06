/** P12：按局部边缘分区，不把 K-means 色带当作几何边缘。所有扫描与有界采样均为 O(N)。 */
import type { GradientFill, Purified } from './types';
import { rgbToLab } from './raster';
export const GRADIENT_THRESHOLDS={edgeDelta:5,denoiseDelta:9,minArea:64,minShare:.01,maxResidual:3.2,minSpan:10,maxSamples:2048,maxRegions:24,matchDelta:4.5,peelRounds:3,irlsRounds:5,stopCount:9,minInlierShare:.45,minCurveSpan:10,robustCutoff:6,radialSteps:5,morphNeighbors:6,ownershipDelta:9,smallFragmentArea:64,componentShare:.8,predictionBins:4096} as const;
const sq=(a:number[],b:number[])=>a.reduce((n,v,i)=>n+(v-b[i])**2,0);
const hex=(rgb:number[])=>'#'+rgb.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
export function labToRgb([l,a,b]:number[]):number[]{
 const fy=(l+16)/116,fx=fy+a/500,fz=fy-b/200,f=(v:number)=>v**3>.008856?v**3:(v-16/116)/7.787;
 const x=.95047*f(fx),y=f(fy),z=1.08883*f(fz),gamma=(v:number)=>255*(v<=.0031308?12.92*v:1.055*Math.max(0,v)**(1/2.4)-.055);
 return [gamma(3.2404542*x-1.5371385*y-.4985314*z),gamma(-.969266*x+1.8760108*y+.041556*z),gamma(.0556434*x-.2040259*y+1.0572252*z)];
}
/** 小矩阵高斯消元；坐标归一化，退化区域直接不拟合。 */
function regress(rows:number[][],colors:number[][]):number[][]|null {
 const n=rows[0].length,m=Array.from({length:n},()=>new Array(n+3).fill(0));
 for(let i=0;i<rows.length;i++)for(let a=0;a<n;a++){for(let b=0;b<n;b++)m[a][b]+=rows[i][a]*rows[i][b];for(let c=0;c<3;c++)m[a][n+c]+=rows[i][a]*colors[i][c];}
 for(let k=0;k<n;k++){let p=k;for(let i=k+1;i<n;i++)if(Math.abs(m[i][k])>Math.abs(m[p][k]))p=i;if(Math.abs(m[p][k])<1e-9)return null;[m[k],m[p]]=[m[p],m[k]];const d=m[k][k];for(let j=k;j<n+3;j++)m[k][j]/=d;for(let i=0;i<n;i++)if(i!==k){const f=m[i][k];for(let j=k;j<n+3;j++)m[i][j]-=f*m[k][j];}}
 return m.map(r=>r.slice(n));
}
function fit(samples:number[],labs:Float32Array,w:number,h:number):GradientFill|undefined {
 const xy=samples.map(i=>[(i%w+.5)/w,(Math.floor(i/w)+.5)/h]),colors=samples.map(i=>Array.from(labs.subarray(i*3,i*3+3)));
 const rows=xy.map(([x,y])=>[1,x,y]),linear=regress(rows,colors);if(!linear)return;
 const error=(r:number[][],c:number[][])=>Math.sqrt(r.reduce((n,row,i)=>n+sq(row.reduce((v,t,j)=>v.map((x,k)=>x+t*c[j][k]),[0,0,0]),colors[i]),0)/r.length);
 const stops=(predict:(t:number)=>number[])=>Array.from({length:9},(_,i)=>({offset:i/8,color:hex(labToRgb(predict(i/8)))}));
 // Lab 向量变化最大的轴给出线性投影方向；两条梯度须近似共线。
 const axis=[0,1,2].reduce((a,b)=>linear[1][a]**2+linear[2][a]**2>linear[1][b]**2+linear[2][b]**2?a:b),gx=linear[1][axis]/w,gy=linear[2][axis]/h,length=Math.hypot(gx,gy);
 if(length){
  const ux=gx/length,uy=gy/length,ts=xy.map(([x,y])=>x*w*ux+y*h*uy),lo=Math.min(...ts),hi=Math.max(...ts),x1=ux*lo,y1=uy*lo,x2=ux*hi,y2=uy*hi;
  const projected=regress(ts.map(t=>[1,(t-lo)/(hi-lo||1)]),colors);
  if(projected&&error(ts.map(t=>[1,(t-lo)/(hi-lo||1)]),projected)<=GRADIENT_THRESHOLDS.maxResidual&&Math.hypot(...projected[1])>=GRADIENT_THRESHOLDS.minSpan)return {type:'linear',x1,y1,x2,y2,stops:stops(t=>projected[0].map((v,c)=>v+t*projected[1][c]))};
 }
 // 径向中心由二次场估计并在固定候选邻域优化；每轮仅处理最多 2048 样本。
 const quad=regress(xy.map(([x,y])=>[1,x,y,x*x+y*y]),colors),centers=[[.5,.5]];
 if(quad)for(let c=0;c<3;c++)if(Math.abs(quad[3][c])>.01)centers.push([-quad[1][c]/(2*quad[3][c]),-quad[2][c]/(2*quad[3][c])]);
 let best:{x:number;y:number;r:number;co:number[][];error:number}|undefined;
 const trial=(x:number,y:number)=>{if(x< -1||y< -1||x>2||y>2)return;const distances=xy.map(([a,b])=>Math.hypot((a-x)*w,(b-y)*h)),r=Math.max(...distances),rows=distances.map(d=>[1,d/r]),co=regress(rows,colors);if(!co)return;const e=error(rows,co);if(!best||e<best.error)best={x,y,r,co,error:e};};
 for(const [x,y] of centers)trial(x,y);
 for(let step=.2;step>.001;step/=2){const b=best;if(!b)break;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)trial(b.x+dx*step,b.y+dy*step);}
 const b=best;if(b&&b.error<=GRADIENT_THRESHOLDS.maxResidual&&Math.hypot(...b.co[1])>=GRADIENT_THRESHOLDS.minSpan)return {type:'radial',cx:b.x*w,cy:b.y*h,r:b.r,stops:stops(t=>b.co[0].map((v,c)=>v+t*b.co[1][c]))};
}
type Curve={gradient:GradientFill;support:number;error:number};
/** RGB 帽函数回归直接对应 SVG 色标插值；IRLS 排除同一连通区里的底纹和花草。 */
function fitCurve(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,ts:number[],make:(lo:number,hi:number)=>GradientFill,zeroStart=false):Curve|undefined {
 const T=GRADIENT_THRESHOLDS,k=T.stopCount,lo=zeroStart?0:Math.min(...ts),hi=Math.max(...ts);if(hi-lo<1)return;
 const positions=ts.map(t=>(t-lo)/(hi-lo)*(k-1)),rgb=samples.map(i=>[rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),colors=samples.map(i=>Array.from(labs.subarray(i*3,i*3+3)));
 // 分箱中值仅用来初始化；真正色标由分箱内稳健加权均值的正规方程求出。
 let co=Array.from({length:k},(_,b)=>[0,1,2].map(c=>{const values=rgb.filter((_,i)=>Math.abs(positions[i]-b)<=.65).map(v=>v[c]).sort((a,b)=>a-b);return values.length?values[values.length>>1]:NaN;}));
 for(let b=0;b<k;b++)if(!Number.isFinite(co[b][0])){const nearest=positions.reduce((a,v,i)=>Math.abs(v-b)<Math.abs(positions[a]-b)?i:a,0);co[b]=rgb[nearest].slice();}
 const predict=(i:number)=>{const t=positions[i],a=Math.min(k-2,Math.floor(t)),f=t-a;return co[a].map((v,c)=>v*(1-f)+co[a+1][c]*f);};
 for(let round=0;round<T.irlsRounds;round++){
  const residual=positions.map((_,i)=>Math.sqrt(sq(rgbToLab(predict(i)),colors[i]))),sorted=residual.slice().sort((a,b)=>a-b),cutoff=Math.max(T.robustCutoff,sorted[sorted.length>>1]*3),rows:number[][]=[],weighted:number[][]=[];
  for(let i=0;i<positions.length;i++){const u=residual[i]/cutoff,weight=u<1?(1-u*u):0;if(!weight)continue;const t=positions[i],a=Math.min(k-2,Math.floor(t)),row=new Array(k).fill(0);row[a]=(1-(t-a))*weight;row[a+1]=(t-a)*weight;rows.push(row);weighted.push(rgb[i].map(v=>v*weight));}
  const next=rows.length>=k?regress(rows,weighted):null;if(!next)break;co=next;
 }
 const gradient=make(lo,hi);gradient.stops=co.map((v,i)=>({offset:i/(k-1),color:hex(v)}));
 // 使用舍入后的真实色标判断内点，避免拟合与 SVG 颜色空间不一致。
 co=gradient.stops.map(s=>[1,3,5].map(i=>parseInt(s.color.slice(i,i+2),16)));
 let support=0,error=0;for(let i=0;i<samples.length;i++){const e=sq(rgbToLab(predict(i)),colors[i]);if(e<=T.matchDelta**2){support++;error+=e;}}
 const span=Math.max(...co.map(a=>Math.sqrt(sq(rgbToLab(a),rgbToLab(co[0])))));
 error=Math.sqrt(error/Math.max(1,support));if(span<T.minCurveSpan||support<samples.length*T.minInlierShare||error>T.maxResidual)return;
 return {gradient,support,error};
}
export function robustFit(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,w:number,h:number):GradientFill|undefined {
 const xy=samples.map(i=>[i%w+.5,Math.floor(i/w)+.5]),colors=samples.map(i=>Array.from(labs.subarray(i*3,i*3+3))),plane=regress(xy.map(([x,y])=>[1,x/w,y/h]),colors),axes=[[1,0],[0,1]];
 if(plane){const c=[0,1,2].reduce((a,b)=>Math.hypot(plane[1][a],plane[2][a])>Math.hypot(plane[1][b],plane[2][b])?a:b),gx=plane[1][c]/w,gy=plane[2][c]/h,n=Math.hypot(gx,gy);if(n)axes.push([gx/n,gy/n]);}
 let best:Curve|undefined;
 const consider=(c:Curve|undefined)=>{if(c&&(!best||c.support>best.support||c.support===best.support&&c.error<best.error))best=c;};
 for(const [ux,uy] of axes)consider(fitCurve(samples,rgba,labs,xy.map(([x,y])=>x*ux+y*uy),(lo,hi)=>({type:'linear',x1:ux*lo,y1:uy*lo,x2:ux*hi,y2:uy*hi,stops:[]})));
 // 径向仍用有界中心搜索；先由二次色场提供中心，再按同一多段色标模型优化。
 const quad=regress(xy.map(([x,y])=>[1,x/w,y/h,(x/w)**2+(y/h)**2]),colors),centers=[[.5,.5]];
 if(quad)for(let c=0;c<3;c++)if(Math.abs(quad[3][c])>.01)centers.push([-quad[1][c]/(2*quad[3][c]),-quad[2][c]/(2*quad[3][c])]);
 let radial:Curve|undefined;
 const trial=(x:number,y:number)=>{if(x< -1||y< -1||x>2||y>2)return;const distances=xy.map(([a,b])=>Math.hypot(a-x*w,b-y*h)),c=fitCurve(samples,rgba,labs,distances,(_lo,hi)=>({type:'radial',cx:x*w,cy:y*h,r:hi,stops:[]}),true);
  if(c&&(!radial||c.support>radial.support||c.support===radial.support&&c.error<radial.error))radial=c;};
 for(const [x,y] of centers)trial(x,y);
 for(let step=.2,round=0;round<GRADIENT_THRESHOLDS.radialSteps;round++,step/=2){const g=radial?.gradient;if(!g||g.type!=='radial')break;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)trial(g.cx/w+dx*step,g.cy/h+dy*step);}
 consider(radial);return best?.gradient;
}
const predictionTables=new WeakMap<GradientFill,Float32Array>();
/** RGB 插值色场的 Lab 表只算一次；表内线性插值，避免逐像素解析 hex 和幂运算。 */
function curveError(g:GradientFill,labs:Float32Array,i:number,w:number):number {
 const bins=GRADIENT_THRESHOLDS.predictionBins;let table=predictionTables.get(g);
 if(!table){table=new Float32Array((bins+1)*3);const colors=g.stops.map(s=>[1,3,5].map(j=>parseInt(s.color.slice(j,j+2),16)));
  for(let j=0;j<=bins;j++){const t=j/bins*(colors.length-1),a=Math.min(colors.length-2,Math.floor(t)),f=t-a;table.set(rgbToLab(colors[a].map((v,c)=>v*(1-f)+colors[a+1][c]*f)),j*3);}predictionTables.set(g,table);
 }
 const x=i%w+.5,y=Math.floor(i/w)+.5,t=Math.max(0,Math.min(1,g.type==='linear'?((x-g.x1)*(g.x2-g.x1)+(y-g.y1)*(g.y2-g.y1))/((g.x2-g.x1)**2+(g.y2-g.y1)**2):Math.hypot(x-g.cx,y-g.cy)/g.r))*bins,a=Math.min(bins-1,Math.floor(t)),f=t-a;
 let error=0;for(let c=0;c<3;c++)error+=(table[a*3+c]*(1-f)+table[(a+1)*3+c]*f-labs[i*3+c])**2;return error;
}
export function detectGradientRegions(p:Purified,rgba:Uint8ClampedArray,w:number,h:number):void {
 const original=p.labels.slice(),originalCount=p.palette.length,opaqueSource=!rgba.some((v,i)=>i%4===3&&v!==255);
 const N=w*h,labs=new Float32Array(N*3),smooth=new Float32Array(N*3),ids=new Int32Array(N).fill(-1),queue=new Int32Array(N),threshold=GRADIENT_THRESHOLDS;
 // 先做保边的十字轻去噪；跨硬边的样本不参与平均。
 for(let i=0;i<N;i++)labs.set(rgbToLab([rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),i*3);
 for(let i=0;i<N;i++){
  const x=i%w,y=Math.floor(i/w),sum=[labs[i*3],labs[i*3+1],labs[i*3+2]];let count=1;
  for(const q of [x?i-1:-1,x<w-1?i+1:-1,y?i-w:-1,y<h-1?i+w:-1])if(q>=0&&p.labels[q]>=0){let d=0;for(let c=0;c<3;c++)d+=(labs[i*3+c]-labs[q*3+c])**2;if(d<=threshold.denoiseDelta**2){for(let c=0;c<3;c++)sum[c]+=labs[q*3+c];count++;}}
  for(let c=0;c<3;c++)smooth[i*3+c]=sum[c]/count;
 }
 const mask=new Uint8Array(N),scratch=new Int32Array(N);
 let region=0,gradients=0;
 for(let i=0;i<N;i++)if(ids[i]<0&&p.labels[i]>=0){
  let head=0,tail=1;queue[0]=i;ids[i]=region;
  while(head<tail){const a=queue[head++],x=a%w,y=Math.floor(a/w);for(const b of [x?a-1:-1,x<w-1?a+1:-1,y?a-w:-1,y<h-1?a+w:-1])if(b>=0&&ids[b]<0&&p.labels[b]>=0){let d=0;for(let c=0;c<3;c++)d+=(smooth[a*3+c]-smooth[b*3+c])**2;if(d<=threshold.edgeDelta**2){ids[b]=region;queue[tail++]=b;}}}
  region++;if(tail<Math.max(threshold.minArea,N*threshold.minShare)||gradients>=threshold.maxRegions)continue;
  const minArea=Math.max(threshold.minArea,N*threshold.minShare);
  for(let round=0;round<threshold.peelRounds&&gradients<threshold.maxRegions;round++){
   const remaining:number[]=[],colors=new Set<number>();
   for(let j=0;j<tail;j++)if(!p.palette[p.labels[queue[j]]].gradient){remaining.push(queue[j]);colors.add(p.labels[queue[j]]);}
   if(remaining.length<minArea)break;
   const samples:number[]=[],stride=Math.max(1,Math.ceil(remaining.length/threshold.maxSamples));for(let j=0;j<remaining.length;j+=stride)samples.push(remaining[j]);
   const inherited=p.palette.findIndex(c=>c.gradient&&samples.every(q=>curveError(c.gradient!,labs,q,w)<=threshold.maxResidual**2));
   // 先在面积最大的主色内拟合，避免低色差连通的花草把色标末端拉到另一主色。
   const counts=new Map<number,number>();for(const q of remaining)counts.set(p.labels[q],(counts.get(p.labels[q])??0)+1);
   const dominant=[...counts].sort((a,b)=>b[1]-a[1])[0][0],core=remaining.filter(q=>p.labels[q]===dominant),coreSamples:number[]=[],coreStep=Math.max(1,Math.ceil(core.length/threshold.maxSamples));for(let j=0;j<core.length;j+=coreStep)coreSamples.push(core[j]);
   const dominantFit=core.length>=minArea?(fit(coreSamples,labs,w,h)??robustFit(coreSamples,rgba,labs,w,h)):undefined;
   const whole=fit(samples,labs,w,h),robust=whole?undefined:robustFit(samples,rgba,labs,w,h);
   const candidates=[dominantFit,robust].filter((g):g is GradientFill=>!!g),support=(g:GradientFill)=>samples.reduce((n,q)=>n+(curveError(g,labs,q,w)<=threshold.matchDelta**2?1:0),0);
   const gradient=(inherited>=0?p.palette[inherited].gradient:undefined)??whole??candidates.sort((a,b)=>support(b)-support(a))[0];if(!gradient)break;if(opaqueSource)gradient.opaqueSource=true;
   for(const q of remaining)mask[q]=curveError(gradient,labs,q,w)<=threshold.ownershipDelta**2?1:0;
   // 一次保边多数清理：只填同一区域的低残差小孔；硬边文字、透明孔洞永不补入。
   for(const q of remaining){const x=q%w,y=Math.floor(q/w);let neighbors=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h&&mask[q+dx+dy*w]===1)neighbors++;
    if(mask[q]&&neighbors<2)scratch[q]=0;else scratch[q]=mask[q]||neighbors>=threshold.morphNeighbors&&curveError(gradient,smooth,q,w)<=threshold.ownershipDelta**2?1:0;
   }
   for(const q of remaining)mask[q]=scratch[q];
   let largest=0,start=-1;
   const flood=(seed:number,from:number,to:number)=>{let head=0,count=1;scratch[0]=seed;mask[seed]=to;while(head<count){const a=scratch[head++],x=a%w,y=Math.floor(a/w);for(const b of [x?a-1:-1,x<w-1?a+1:-1,y?a-w:-1,y<h-1?a+w:-1])if(b>=0&&mask[b]===from){mask[b]=to;scratch[count++]=b;}}return count;};
   for(const q of remaining)if(mask[q]===1){const count=flood(q,1,2);if(count>largest){largest=count;start=q;}}
   if(largest<minArea){for(const q of remaining)mask[q]=0;break;}
   // 小残余块仍须满足低色差与邻接条件，保留硬边文字。
   for(const q of remaining)if(mask[q]===0)mask[q]=4;
   for(const q of remaining)if(mask[q]===4){const n=flood(q,4,5);let adjacent=false,mean=0;for(let j=0;j<n;j++){const a=scratch[j];mean+=curveError(gradient,labs,a,w);for(const b of [a%w?a-1:-1,a%w<w-1?a+1:-1,a>=w?a-w:-1,a<N-w?a+w:-1])if(b>=0&&mask[b]===2)adjacent=true;}
    if(n<threshold.smallFragmentArea&&adjacent&&mean/n<=threshold.ownershipDelta**2)for(let j=0;j<n;j++)mask[scratch[j]]=2;
   }
   const count=flood(start,2,3),sum=[0,0,0],id=inherited>=0?inherited:p.palette.length,coverage=inherited>=0?p.coverages[id]:new Float32Array(N);
   for(let j=0;j<count;j++){const q=scratch[j],old=p.labels[q];p.palette[old].pixels--;p.labels[q]=id;coverage[q]=rgba[q*4+3]/255;for(let c=0;c<3;c++)sum[c]+=rgba[q*4+c];}
   if(inherited>=0){p.palette[id].pixels+=count;}else {const rgb=sum.map(v=>Math.round(v/count));p.palette.push({id:`渐变-${++gradients}`,rgb,hex:hex(rgb),lab:rgbToLab(rgb),pixels:count,share:count/N,gradient});p.coverages.push(coverage);}
   for(const q of remaining)mask[q]=0;
  }
 }
 // 以原主色连通块为原子选择归属，不把原色路径切成残余岛。
 mask.fill(0);
 for(let seed=0;seed<N;seed++)if(original[seed]>=0&&!mask[seed]){let head=0,tail=1;queue[0]=seed;mask[seed]=1;const votes=new Map<number,number>();
  while(head<tail){const a=queue[head++],c=p.labels[a];if(c>=originalCount)votes.set(c,(votes.get(c)??0)+1);const x=a%w,y=Math.floor(a/w);for(const b of [x?a-1:-1,x<w-1?a+1:-1,y?a-w:-1,y<h-1?a+w:-1])if(b>=0&&!mask[b]&&ids[b]===ids[seed]&&original[b]===original[seed]){mask[b]=1;queue[tail++]=b;}}
  const best=[...votes].sort((a,b)=>b[1]-a[1])[0];let target=original[seed];
  if(best&&best[1]/tail>=threshold.componentShare){let error=0;for(let j=0;j<tail;j++)error+=curveError(p.palette[best[0]].gradient!,labs,queue[j],w);if(error/tail<=threshold.ownershipDelta**2)target=best[0];}
  // 面积不足以独立拟合的封闭小岛，改用每个源像素核验已有渐变；不能用量化代表色猜测。
  // 这里只统一色场归属；孔洞是否可省仍由叠放层的真实覆盖判定，透明孔与异色区域不补入。
  if(!best&&tail<Math.max(threshold.minArea,N*threshold.minShare)){
   const inherited=p.palette.findIndex((c,i)=>i>=originalCount&&c.gradient&&queue.subarray(0,tail).every(q=>curveError(c.gradient!,labs,q,w)<=threshold.maxResidual**2));
   if(inherited>=0)target=inherited;
  }
  for(let j=0;j<tail;j++){const q=queue[j];p.labels[q]=target;if(target>=originalCount){for(const c of p.coverages)c[q]=0;p.coverages[target][q]=rgba[q*4+3]/255;}else for(let c=originalCount;c<p.coverages.length;c++)p.coverages[c][q]=0;}
 }
 p.palette.forEach(c=>c.pixels=0);for(const c of p.labels)if(c>=0)p.palette[c].pixels++;
 // 丢弃被渐变完全替代的量化色带，避免回评把残留均值色当成墨迹。
 const kept=p.palette.map((c,i)=>({c,i})).filter(({c})=>c.pixels>0),remap=new Int16Array(p.palette.length).fill(-1);
 kept.forEach(({c,i},j)=>{remap[i]=j;c.share=c.pixels/N;});
 for(let i=0;i<N;i++)if(p.labels[i]>=0)p.labels[i]=remap[p.labels[i]];
 p.palette=kept.map(({c})=>c);p.coverages=kept.map(({i})=>p.coverages[i]);
}

/** 人工框选使用相同拟合，但必须由整组样本支持；高残差不采用局部剥离结果。 */
export function fitGradientRegion(pixels:number[],rgba:Uint8ClampedArray,w:number,h:number):GradientFill|undefined {
 const samples:number[]=[],step=Math.max(1,Math.ceil(pixels.length/GRADIENT_THRESHOLDS.maxSamples)),labs=new Float32Array(w*h*3);
 for(let j=0;j<pixels.length;j+=step){const i=pixels[j];samples.push(i);labs.set(rgbToLab([rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),i*3);}
 if(samples.length<9)return;const gradient=fit(samples,labs,w,h)??robustFit(samples,rgba,labs,w,h);if(!gradient)return;
 const error=samples.reduce((n,i)=>n+curveError(gradient,labs,i,w),0)/samples.length;
 if(error>GRADIENT_THRESHOLDS.maxResidual**2)return;if(!rgba.some((v,i)=>i%4===3&&v!==255))gradient.opaqueSource=true;return gradient;
}

/** P12：按局部边缘分区，不把 K-means 色带当作几何边缘。所有扫描与有界采样均为 O(N)。 */
import type { GradientFill, Purified } from './types';
import { rgbToLab, gradientEdgeBarriers, gradientCoreBarriers, GRADIENT_EDGE_LIMITS } from './raster';
import { gradientOffset, gradientStopRgb, gradientRgb, gradientNarrowBands, limitGradientCurvature, NARROW_BAND_LIMITS } from './gradientPaint';
export const GRADIENT_THRESHOLDS={edgeDelta:5,denoiseDelta:9,minArea:64,minShare:.01,maxResidual:3.2,minSpan:10,maxSamples:2048,maxRegions:24,matchDelta:4.5,peelRounds:3,irlsRounds:5,stopCount:9,maxStopCount:13,stopBins:64,stopBias:1,minStopGap:1/64,stopPriorWeight:.0001,minStopSamples:4,refineMinGain:.05,minInlierShare:.45,minCurveSpan:10,robustCutoff:6,radialSteps:5,morphNeighbors:6,ownershipDelta:9,smallFragmentArea:64,componentShare:.8,predictionBins:4096} as const;
/** 全片软边色场独立验收；不能用局部剥离的内点误差代表整片质量。 */
export const CONTINUOUS_GRADIENT_LIMITS={maxResidual:8,matchDelta:18,minSupport:.97,minSpan:24,maxBandErrorRatio:.9,minBandGain:.4,robustCutoff:24,searchSamples:512,searchRounds:6,farCenters:[2,4,8,16],minFitAlpha:250,fitAlphaSlack:2,segmentMinError:4,segmentMinGain:.3,adaptiveSegments:[5,7],seamDelta:2,seamSamples:65,seamOverlap:1.1,fragmentRadius:8,foregroundSupport:.9,foregroundSpan:80,foregroundMaxResidual:16,foregroundMatchDelta:32,foregroundMinShare:.0001,coreShare:.5,coreMinEdges:.005,coreEdgeDelta:6,coreDistanceWeight:.2,coreOutlierDelta:8,coreOutlierShare:.03,coreEdgeShare:.7} as const;
const sq=(a:number[],b:number[])=>{let n=0;for(let i=0;i<a.length;i++)n+=(a[i]-b[i])**2;return n;};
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
type Curve={gradient:GradientFill;support:number;error:number;loss:number};
// 同一批样本的 RGB/Lab 不随搜索中心改变；弱引用不延长原图和样本的生命周期。
const curveSamples=new WeakMap<number[],{rgba:Uint8ClampedArray;labs:Float32Array;rgb:number[][];colors:number[][]}>();
/** 只读取中位数，不必为每个搜索候选把全部残差排序；选择值与原升序数组中项相同。 */
function medianValue(values:number[]):number {
 const a=values.slice(),middle=a.length>>1;let lo=0,hi=a.length-1;
 while(lo<hi){const pivot=a[(lo+hi)>>1];let i=lo,j=hi;while(i<=j){while(a[i]<pivot)i++;while(a[j]>pivot)j--;if(i<=j){[a[i],a[j]]=[a[j],a[i]];i++;j--;}}
  if(middle<=j)hi=j;else if(middle>=i)lo=i;else break;
 }return a[middle];
}
const initialStopHistogram=new Uint32Array(GRADIENT_THRESHOLDS.stopCount*3*256),initialStopCounts=new Uint32Array(GRADIENT_THRESHOLDS.stopCount);
/** RGB 帽函数回归直接对应 SVG 色标插值；IRLS 排除同一连通区里的底纹和花草。 */
function fitCurve(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,ts:number[],make:(lo:number,hi:number)=>GradientFill,zeroStart=false,adaptive=false,continuous=false,foreground=false,searchOnly=false):Curve|undefined {
 const T=GRADIENT_THRESHOLDS,lo=zeroStart?0:Math.min(...ts),hi=Math.max(...ts);if(hi-lo<1)return;
 let data=curveSamples.get(samples);if(!data||data.rgba!==rgba||data.labs!==labs){data={rgba,labs,rgb:samples.map(i=>[rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),colors:samples.map(i=>Array.from(labs.subarray(i*3,i*3+3)))};curveSamples.set(samples,data);}
 const positions=ts.map(t=>(t-lo)/(hi-lo)),{rgb,colors}=data;
 const offsets:number[]=Array.from({length:T.stopCount},(_,i)=>i/(T.stopCount-1));
 // 分箱中值仅用来初始化；真正色标由分箱内稳健加权均值的正规方程求出。
 initialStopHistogram.fill(0);initialStopCounts.fill(0);
 for(let i=0;i<positions.length;i++)for(let b=0;b<offsets.length;b++)if(Math.abs(positions[i]-offsets[b])<=.65/(T.stopCount-1)){initialStopCounts[b]++;for(let c=0;c<3;c++)initialStopHistogram[(b*3+c)*256+rgb[i][c]]++;}
 let co=offsets.map((_,b)=>[0,1,2].map(c=>{const count=initialStopCounts[b];if(!count)return NaN;let total=0;for(let v=0;v<256;v++){total+=initialStopHistogram[(b*3+c)*256+v];if(total>(count>>1))return v;}return NaN;}));
 for(let b=0;b<co.length;b++)if(!Number.isFinite(co[b][0])){const nearest=positions.reduce((a,v,i)=>Math.abs(v-offsets[b])<Math.abs(positions[a]-offsets[b])?i:a,0);co[b]=rgb[nearest].slice();}
 const interval=(t:number)=>Math.max(0,offsets.findIndex((v,i)=>i>0&&v>=t)-1);let intervals:number[]=[],fractions:number[]=[];
 const predictAt=(t:number)=>{const a=interval(t),f=(t-offsets[a])/(offsets[a+1]-offsets[a]);return [co[a][0]*(1-f)+co[a+1][0]*f,co[a][1]*(1-f)+co[a+1][1]*f,co[a][2]*(1-f)+co[a+1][2]*f];},predict=(i:number)=>{const a=intervals[i],f=fractions[i];return co[a].map((v,c)=>v*(1-f)+co[a+1][c]*f);};
 for(;;){
  intervals=positions.map(interval);fractions=positions.map((t,i)=>(t-offsets[intervals[i]])/(offsets[intervals[i]+1]-offsets[intervals[i]]));
  for(let round=0;round<T.irlsRounds;round++){
   const residual=positions.map((_,i)=>Math.sqrt(sq(rgbToLab(predict(i)),colors[i]))),cutoff=Math.max(continuous?CONTINUOUS_GRADIENT_LIMITS.robustCutoff:T.robustCutoff,medianValue(residual)*3),k=offsets.length;
   // 分区仍使用旧 9 色标拟合；自适应只精修已确定的色场，不让色标自由度切碎原边界。
   if(!adaptive){const rows:number[][]=[],weighted:number[][]=[];
    for(let i=0;i<positions.length;i++){const u=residual[i]/cutoff,weight=u<1?1-u*u:0;if(!weight)continue;const a=intervals[i],f=fractions[i],row=new Array(k).fill(0);row[a]=(1-f)*weight;row[a+1]=f*weight;rows.push(row);weighted.push(rgb[i].map(v=>v*weight));}
    const next=rows.length>=k?regress(rows,weighted):null;if(!next)break;co=next;continue;
   }
   // 帽函数只有相邻两项非零，正规方程为三对角；不构造 N×K 的稠密矩阵。
   const diagonal=offsets.map(()=>T.stopPriorWeight as number),upper=new Array(k-1).fill(0),rhs=co.map(c=>c.map(v=>v*T.stopPriorWeight));
   for(let i=0;i<positions.length;i++){const u=residual[i]/cutoff,weight=u<1?(1-u*u)**2:0;if(!weight)continue;const a=intervals[i],f=fractions[i];diagonal[a]+=(1-f)**2*weight;diagonal[a+1]+=f*f*weight;upper[a]+=(1-f)*f*weight;for(let c=0;c<3;c++){rhs[a][c]+=rgb[i][c]*(1-f)*weight;rhs[a+1][c]+=rgb[i][c]*f*weight;}}
   for(let a=1;a<k;a++){const f=upper[a-1]/diagonal[a-1];diagonal[a]-=f*upper[a-1];for(let c=0;c<3;c++)rhs[a][c]-=f*rhs[a-1][c];}
   const next=co.map(c=>c.slice());for(let a=k-1;a>=0;a--)for(let c=0;c<3;c++)next[a][c]=(rhs[a][c]-(a<k-1?upper[a]*next[a+1][c]:0))/diagonal[a];co=next;
  }
  if(!adaptive||offsets.length>=T.maxStopCount)break;
  // 只有分箱的系统性偏差才增加色标；中值抵抗花草、硬边和孤立噪点。
  const bins=Array.from({length:T.stopBins},()=>[] as number[]);positions.forEach((t,i)=>bins[Math.min(T.stopBins-1,Math.floor(t*T.stopBins))].push(i));
  let split:{t:number;rgb:number[];score:number}|undefined;
  for(const ids of bins)if(ids.length>=T.minStopSamples){const t=ids.reduce((n,i)=>n+positions[i],0)/ids.length;if(offsets.some(v=>Math.abs(v-t)<T.minStopGap))continue;
   const color=[0,1,2].map(c=>{const values=ids.map(i=>rgb[i][c]).sort((a,b)=>a-b);return values[values.length>>1];}),bias=Math.sqrt(sq(rgbToLab(color),rgbToLab(predictAt(t)))),score=bias*Math.sqrt(ids.length);
   if(bias>T.stopBias&&bias<T.robustCutoff*2&&(!split||score>split.score))split={t,rgb:color,score};}
  if(!split)break;const at=offsets.findIndex(v=>v>split!.t);offsets.splice(at,0,split.t);co.splice(at,0,split.rgb);
 }
 const gradient=make(lo,hi);gradient.stops=co.map((v,i)=>({offset:offsets[i],color:hex(v)}));
 // 使用舍入后的真实色标判断内点，避免拟合与 SVG 颜色空间不一致。
 co=gradient.stops.map(s=>[1,3,5].map(i=>parseInt(s.color.slice(i,i+2),16)));
 let support=0,error=0,loss=0,wholeError=0;for(let i=0;i<samples.length;i++){const prediction=predict(i),e=sq(rgbToLab(prediction),colors[i]);wholeError+=e;loss+=continuous?prediction.reduce((n,v,c)=>n+Math.abs(v-rgb[i][c]),0)/3:Math.min(e,T.robustCutoff**2);if(e<=(continuous?(foreground?CONTINUOUS_GRADIENT_LIMITS.foregroundMatchDelta:CONTINUOUS_GRADIENT_LIMITS.matchDelta):T.matchDelta)**2){support++;error+=e;}}
 const span=Math.max(...co.map(a=>Math.sqrt(sq(rgbToLab(a),rgbToLab(co[0])))));
 error=Math.sqrt((continuous?wholeError:error)/Math.max(1,continuous?samples.length:support));if(!searchOnly&&(span<(continuous?(foreground?CONTINUOUS_GRADIENT_LIMITS.foregroundSpan:CONTINUOUS_GRADIENT_LIMITS.minSpan):T.minCurveSpan)||support<samples.length*(continuous?(foreground?CONTINUOUS_GRADIENT_LIMITS.foregroundSupport:CONTINUOUS_GRADIENT_LIMITS.minSupport):T.minInlierShare)||error>(continuous?(foreground?CONTINUOUS_GRADIENT_LIMITS.foregroundMaxResidual:CONTINUOUS_GRADIENT_LIMITS.maxResidual):T.maxResidual)))return;
 return {gradient,support,error,loss:loss/samples.length};
}
export function robustFit(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,w:number,h:number,refine=true):GradientFill|undefined {
 curveSamples.delete(samples);
 const xy=samples.map(i=>[i%w+.5,Math.floor(i/w)+.5]),colors=samples.map(i=>Array.from(labs.subarray(i*3,i*3+3))),plane=regress(xy.map(([x,y])=>[1,x/w,y/h]),colors),axes=[[1,0],[0,1]];
 if(plane){const c=[0,1,2].reduce((a,b)=>Math.hypot(plane[1][a],plane[2][a])>Math.hypot(plane[1][b],plane[2][b])?a:b),gx=plane[1][c]/w,gy=plane[2][c]/h,n=Math.hypot(gx,gy);if(n)axes.push([gx/n,gy/n]);}
 let best:Curve|undefined;
 // 比较所有样本的截断残差；单纯最大化内点数会把更差的径向场排到线性场之前。
 const better=(a:Curve,b:Curve)=>refine?a.loss<b.loss:a.support>b.support||a.support===b.support&&a.error<b.error;
 const consider=(c:Curve|undefined)=>{if(c&&(!best||better(c,best)))best=c;};
 for(const [ux,uy] of axes){const ts=xy.map(([x,y])=>x*ux+y*uy),make=(lo:number,hi:number):GradientFill=>({type:'linear',x1:ux*lo,y1:uy*lo,x2:ux*hi,y2:uy*hi,stops:[]});consider(fitCurve(samples,rgba,labs,ts,make));if(refine)consider(fitCurve(samples,rgba,labs,ts,make,false,true));}
 // 径向仍用有界中心搜索；先由二次色场提供中心，再按同一多段色标模型优化。
 const quad=regress(xy.map(([x,y])=>[1,x/w,y/h,(x/w)**2+(y/h)**2]),colors),centers=[[.5,.5]];
 if(quad)for(let c=0;c<3;c++)if(Math.abs(quad[3][c])>.01)centers.push([-quad[1][c]/(2*quad[3][c]),-quad[2][c]/(2*quad[3][c])]);
 let radial:Curve|undefined;
 const trial=(x:number,y:number)=>{if(x< -1||y< -1||x>2||y>2)return;const distances=xy.map(([a,b])=>Math.hypot(a-x*w,b-y*h)),c=fitCurve(samples,rgba,labs,distances,(_lo,hi)=>({type:'radial',cx:x*w,cy:y*h,r:hi,stops:[]}),true);
  if(c&&(!radial||better(c,radial)))radial=c;};
 for(const [x,y] of centers)trial(x,y);
 for(let step=.2,round=0;round<GRADIENT_THRESHOLDS.radialSteps;round++,step/=2){const g=radial?.gradient;if(!g||g.type!=='radial')break;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)trial(g.cx/w+dx*step,g.cy/h+dy*step);}
 consider(radial);
 const g=best?.gradient;if(refine&&g?.type==='radial')consider(fitCurve(samples,rgba,labs,xy.map(([x,y])=>Math.hypot(x-g.cx,y-g.cy)),(_lo,hi)=>({...g,r:hi}),true,true));
 return best?.gradient;
}
type ContinuousField={gradients:GradientFill[];axis:number;start:number;extent:number;foreground?:true;core?:true;maxResidual?:number};
const fieldIndex=(field:ContinuousField,q:number,w:number)=>Math.min(field.gradients.length-1,Math.max(0,Math.floor(((field.axis?Math.floor(q/w)+.5:q%w+.5)-field.start)/field.extent*field.gradients.length)));
function fieldImproves(field:ContinuousField,samples:number[],p:Purified,rgba:Uint8ClampedArray,labs:Float32Array,w:number,mask?:Uint8Array):boolean {
 const T=CONTINUOUS_GRADIENT_LIMITS;let bandError=0,gradientError=0,residual=0,support=0;
 for(const q of samples){const alpha=rgba[q*4+3]/255,g=field.gradients[fieldIndex(field,q,w)],prediction=gradientStopRgb(g,gradientOffset(g,q%w+.5,Math.floor(q/w)+.5)),band=[0,0,0],e=curveError(g,labs,q,w),assigned=mask?mask[q]===1:true;
  for(let c=0;c<p.palette.length;c++)for(let k=0;k<3;k++)band[k]+=p.palette[c].rgb[k]*p.coverages[c][q]/alpha;
  for(let c=0;c<3;c++){bandError+=Math.abs(band[c]-rgba[q*4+c]);gradientError+=Math.abs((assigned?prediction[c]:band[c])-rgba[q*4+c]);}
  if(assigned){support++;residual+=e;}
 }
 return support>=samples.length*(field.core?T.coreShare:field.foreground?T.foregroundSupport:T.minSupport)&&Math.sqrt(residual/support)<=(field.maxResidual??(field.foreground?T.foregroundMaxResidual:T.maxResidual))&&gradientError<=bandError*T.maxBandErrorRatio&&(bandError-gradientError)/(samples.length*3)>=T.minBandGain;
}
/** 共享二次势场的三个径向段；段间势值完全相同，只把标准 SVG 色标插值误差留在显式接缝预算内。 */
function coupledFit(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,w:number,bounds:number[],axis:number,foreground=false):ContinuousField|undefined {
 const T=CONTINUOUS_GRADIENT_LIMITS,[x0,y0,x1,y1]=bounds,extent=axis?y1-y0:x1-x0,cross=axis?x1-x0:y1-y0,points=samples.map(q=>axis?[q%w+.5-x0,Math.floor(q/w)+.5-y0]:[Math.floor(q/w)+.5-y0,q%w+.5-x0]);
 // 画布域只是候选参数化；局部区域没有样本的色段不能参与竞争后再整组回退。
 if([0,1,2].some(j=>points.filter(([,y])=>Math.min(2,Math.max(0,Math.floor(y/extent*3)))===j).length<GRADIENT_THRESHOLDS.minStopSamples))return;
 type Candidate={field:ContinuousField;error:number;cx:number;cy:number;k:number;valid:boolean};let best:Candidate|undefined,strict:Candidate|undefined;
 const trial=(cx:number,cy:number,k:number,ids=samples,xy=points):Candidate|undefined=>{
  if(k<.08||k>1||cx< -1||cx>2||cy< -2||cy>3)return;
  // 每段在两条交界线都与同一个椭圆势场相等；段内为圆场，现有 SVG/Canvas/回评协议无需扩展。
  const bands=Array.from({length:3},(_,j)=>{const a=j*extent/3,b=(j+1)*extent/3,m=(a+b)/2,s=m-(m-cy*extent)/(k*k);return {s,d:(a-cy*extent)**2-k*k*(a-s)**2};});
  const ts=xy.map(([x,y])=>{const {s,d}=bands[Math.min(2,Math.max(0,Math.floor(y/extent*3)))];return Math.sqrt(Math.max(0,k*k*((x-cx*cross)**2+(y-s)**2)+d));}),lo=Math.min(...ts),hi=Math.max(...ts);
  const curve=fitCurve(ids,rgba,labs,ts,()=>({type:'linear',x1:0,y1:0,x2:1,y2:0,stops:[]}),false,true,true,foreground,ids!==samples);if(!curve)return;
  const gradients:GradientFill[]=bands.map(({s,d},j)=>{
   const rlo=Math.hypot(Math.max(0,-cx*cross,cx*cross-cross),Math.max(0,j*extent/3-s,s-(j+1)*extent/3)),rhi=Math.max(...[0,cross].flatMap(x=>[j*extent/3,(j+1)*extent/3].map(y=>Math.hypot(x-cx*cross,y-s))));
   const knots=[rlo,rhi,...curve.gradient.stops.map(v=>Math.sqrt(((lo+v.offset*(hi-lo))**2-d)/(k*k))).filter(r=>r>rlo&&r<rhi)].sort((a,b)=>a-b).filter((r,i,a)=>!i||r-a[i-1]>1e-6);
   const stops=knots.map(r=>({offset:r/rhi,color:hex(gradientStopRgb(curve.gradient,Math.max(0,Math.min(1,(Math.sqrt(Math.max(0,k*k*r*r+d))-lo)/(hi-lo)))))}));if(rlo>0)stops.unshift({offset:0,color:stops[0].color});
   return {type:'radial',cx:x0+(axis?cx*cross:s),cy:y0+(axis?s:cx*cross),r:rhi,stops};
  });
  const field:ContinuousField={gradients,axis,start:axis?y0:x0,extent,...(foreground?{foreground:true}:{})};let error=0,residual=0,support=0;
  for(let i=0;i<ids.length;i++){const q=ids[i],g=gradients[fieldIndex(field,q,w)],rgb=gradientStopRgb(g,gradientOffset(g,q%w+.5,Math.floor(q/w)+.5)),e=sq(rgbToLab(rgb),Array.from(labs.subarray(q*3,q*3+3)));error+=rgb.reduce((n,v,c)=>n+Math.abs(v-rgba[q*4+c]),0)/3;support++;residual+=e;}
  if(ids===samples&&(support<ids.length*(foreground?T.foregroundSupport:1)||Math.sqrt(residual/support)>(foreground?T.foregroundMaxResidual:T.maxResidual)))return;
  for(let j=1;j<3;j++)for(let n=0;n<T.seamSamples;n++){const x=cross*n/(T.seamSamples-1),y=extent*j/3,a=gradientStopRgb(gradients[j-1],gradientOffset(gradients[j-1],x0+(axis?x:y),y0+(axis?y:x))),b=gradientStopRgb(gradients[j],gradientOffset(gradients[j],x0+(axis?x:y),y0+(axis?y:x)));if(a.some((v,c)=>Math.abs(v-b[c])>T.seamDelta))return;}
  return {field,error:error/ids.length,cx,cy,k,valid:curve.error<=T.maxResidual&&curve.support>=ids.length*T.minSupport&&Math.sqrt(residual/support)<=T.maxResidual};
 };
 const step=Math.max(1,Math.ceil(samples.length/T.searchSamples)),ids=samples.filter((_,i)=>i%step===0),xy=points.filter((_,i)=>i%step===0);
 let requireStrict=false;const consider=(c:Candidate|undefined)=>{if(c?.valid&&(!strict||c.error<strict.error))strict=c;if(c&&(!requireStrict||c.valid)&&(!best||c.error<best.error))best=c;};
 for(const cx of [.25,.5,.75,1])for(const cy of [-.5,0,.5,1,1.5,2])for(const k of [.125,.25,.5])consider(trial(cx,cy,k,ids,xy));
 if(strict){best=strict;requireStrict=true;}
 for(let step=.12;step>.007;step/=2){const b=best;if(!b)break;for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dk=-1;dk<=1;dk++)consider(trial(b.cx+dx*step,b.cy+dy*step,b.k*Math.exp(dk*step),ids,xy));}
 const b=best;return b?trial(b.cx,b.cy,b.k)?.field:undefined;
}
/** 横向位移曲线也可分三段；共享一条色标函数，交界处投影严格相同，不产生接缝。 */
function projectedFit(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,w:number,bounds:number[],flowAxis:number,foreground:boolean,segments=3):ContinuousField|undefined {
 const T=CONTINUOUS_GRADIENT_LIMITS,axis=1-flowAxis,start=bounds[axis],extent=bounds[axis+2]-start,flowStart=bounds[flowAxis],height=bounds[flowAxis+2]-flowStart;
 const points=samples.map(q=>{const xy=[q%w+.5,Math.floor(q/w)+.5];return [xy[axis]-start,xy[flowAxis]-flowStart];}),step=Math.max(1,Math.ceil(samples.length/T.searchSamples)),ids=samples.filter((_,i)=>i%step===0),xy=points.filter((_,i)=>i%step===0);
 if(Array.from({length:segments},(_,j)=>points.filter(([x])=>Math.min(segments-1,Math.max(0,Math.floor(x/extent*segments)))===j).length).some(n=>n<GRADIENT_THRESHOLDS.minStopSamples))return;
 const trial=(a:number[],source=samples,positions=points)=>{
  if(a.some(v=>Math.abs(v)>2))return;const offsets=[0,...a.map(v=>v*height)],ts=positions.map(([x,y])=>{const j=Math.min(segments-1,Math.max(0,Math.floor(x/extent*segments))),t=x/extent*segments-j;return y+offsets[j]*(1-t)+offsets[j+1]*t;}),lo=Math.min(...ts),hi=Math.max(...ts);
  const curve=fitCurve(source,rgba,labs,ts,()=>({type:'linear',x1:0,y1:0,x2:1,y2:0,stops:[]}),false,true,true,foreground,source!==samples);if(!curve)return;
  const gradients:GradientFill[]=Array.from({length:segments},(_,j)=>{const slope=(offsets[j+1]-offsets[j])/(extent/segments),b=offsets[j]-flowStart-slope*(start+j*extent/segments),gx=flowAxis?slope:1,gy=flowAxis?1:slope,n=gx*gx+gy*gy;return {type:'linear',x1:gx*(lo-b)/n,y1:gy*(lo-b)/n,x2:gx*(hi-b)/n,y2:gy*(hi-b)/n,stops:curve.gradient.stops};});
  return {field:{gradients,axis,start,extent,...(foreground?{foreground:true as const}:{})},error:curve.loss,a,valid:curve.error<=T.maxResidual&&curve.support>=source.length*T.minSupport};
 };
 let best:ReturnType<typeof trial>,strict:ReturnType<typeof trial>,requireStrict=false;const consider=(c:ReturnType<typeof trial>)=>{if(c?.valid&&(!strict||c.error<strict.error))strict=c;if(c&&(!requireStrict||c.valid)&&(!best||c.error<best.error))best=c;};
 if(segments===3)for(const a of [-.5,-.25,0,.25,.5])for(const b of [-.5,-.25,0,.25,.5])for(const c of [-.5,-.25,0,.25,.5])consider(trial([a,b,c],ids,xy));
 else {
  // 先用覆盖纵向色域最完整的一列估计共享颜色函数，再按颜色对齐各横向结点。
  const bins=Array.from({length:segments},()=>[] as number[]);points.forEach(([x],i)=>bins[Math.min(segments-1,Math.max(0,Math.floor(x/extent*segments)))].push(i));
  const ref=bins.reduce((a,b)=>{const range=(v:number[])=>v.length?Math.max(...v.map(i=>points[i][1]))-Math.min(...v.map(i=>points[i][1])):0;return range(b)>range(a)?b:a;});
  const ys=ref.map(i=>points[i][1]),lo=Math.min(...ys),hi=Math.max(...ys),profile=ref.length>=16?fitCurve(ref.map(i=>samples[i]),rgba,labs,ys,()=>({type:'linear',x1:0,y1:lo,x2:0,y2:hi,stops:[]}),false,true,true,false,true):undefined;
  if(profile){const offsets=Array.from({length:segments+1},(_,j)=>{const near=points.map((_,i)=>i).filter(i=>Math.abs(points[i][0]/extent-j/segments)<.75/segments);let shift=0,error=Infinity;
   const attempt=(value:number)=>{const e=near.reduce((n,i)=>{const rgb=gradientStopRgb(profile.gradient,Math.max(0,Math.min(1,(points[i][1]+value*height-lo)/(hi-lo))));return n+rgb.reduce((m,v,c)=>m+Math.abs(v-rgba[samples[i]*4+c]),0);},0);if(e<error){error=e;shift=value;}};
   for(let v=-1.5;v<=1.5;v+=.05)attempt(v);for(let step=.025;step>.003;step/=2){const s=shift;attempt(s-step);attempt(s+step);}return shift;});
   consider(trial(offsets.slice(1).map(v=>v-offsets[0]),ids,xy));
  }
  consider(trial(new Array(segments).fill(0),ids,xy));
 }
 if(strict){best=strict;requireStrict=true;}
 for(let step=.125;step>.007;step/=2)for(let repeat=0;repeat<(segments>3?3:1);repeat++)for(let n=0;n<segments;n++){const b=best;if(!b)break;for(const sign of [-1,1]){const a=b.a.slice();a[n]+=step*sign;consider(trial(a,ids,xy));}}
 const b=best;return b?trial(b.a)?.field:undefined;
}
/** 先跨主色色带拟合完整软边区，再与原色带的实际 RGB 误差比较。 */
function continuousFit(samples:number[],rgba:Uint8ClampedArray,labs:Float32Array,w:number,p:Purified,bounds:number[],foreground=false):ContinuousField|undefined {
 if(samples.length<GRADIENT_THRESHOLDS.minArea)return;curveSamples.delete(samples);
 const T=CONTINUOUS_GRADIENT_LIMITS,[x0,y0,x1,y1]=bounds,rw=x1-x0,rh=y1-y0,xy=samples.map(i=>[i%w+.5,Math.floor(i/w)+.5]),colors=samples.map(i=>Array.from(labs.subarray(i*3,i*3+3)));
 // 实测色域不足时不启动几何搜索，避免为小块建筑纹理反复试拟合大色场。
 const span=Math.hypot(...[0,1,2].map(c=>Math.max(...colors.map(v=>v[c]))-Math.min(...colors.map(v=>v[c]))));if(span<(foreground?T.foregroundSpan:T.minSpan))return;
 const mean=[0,1,2].map(c=>colors.reduce((n,v)=>n+v[c],0)/colors.length);if(colors.reduce((n,v)=>n+sq(v,mean),0)/colors.length<GRADIENT_THRESHOLDS.minSpan**2/16)return;
 const plane=regress(xy.map(([x,y])=>[1,(x-x0)/rw,(y-y0)/rh]),colors),axes=[[1,0],[0,1]];
 if(plane){const c=[0,1,2].reduce((a,b)=>Math.hypot(plane[1][a],plane[2][a])>Math.hypot(plane[1][b],plane[2][b])?a:b),gx=plane[1][c]/rw,gy=plane[2][c]/rh,n=Math.hypot(gx,gy);if(n)axes.push([gx/n,gy/n]);}
 let best:Curve|undefined;
 const consider=(c:Curve|undefined)=>{if(c&&(!best||c.loss<best.loss))best=c;};
 for(const [ux,uy] of axes)consider(fitCurve(samples,rgba,labs,xy.map(([x,y])=>x*ux+y*uy),(lo,hi)=>({type:'linear',x1:ux*lo,y1:uy*lo,x2:ux*hi,y2:uy*hi,stops:[]}),false,true,true,foreground));
 // 只在有界样本上搜中心；最终用全组样本重新拟合并验收，不把空半径浪费成色标。
 const step=Math.max(1,Math.ceil(samples.length/T.searchSamples)),search=samples.filter((_,i)=>i%step===0),points=search.map(i=>[i%w+.5,Math.floor(i/w)+.5]);
 let radial:{x:number;y:number;curve:Curve}|undefined;
 const trial=(x:number,y:number)=>{if(Math.abs(x)>1e7||Math.abs(y)>1e7)return;
  // 搜索阶段按相对误差保留种子；不能在粗网格就用最终绝对门槛截断整个优化。
  const ts=points.map(([a,b])=>Math.hypot(a-x,b-y)),curve=fitCurve(search,rgba,labs,ts,()=>({type:'radial',cx:x,cy:y,r:Math.max(...ts),stops:[]}),false,true,true,foreground,true);
  if(curve&&(!radial||curve.loss<radial.curve.loss))radial={x,y,curve};
 };
 // 均匀近中心与远中心；长宽比由真实像素坐标决定，不添加非标准渐变协议。
 for(const [ux,uy] of axes.slice(0,2))for(const distance of T.farCenters)for(const side of [-1,1])for(const cross of [.25,.5,.75])trial(x0+rw*.5+ux*side*distance*rw+(1-ux)*(cross-.5)*rw,y0+rh*.5+uy*side*distance*rh+(1-uy)*(cross-.5)*rh);
 for(let round=0,scale=.5;round<T.searchRounds;round++,scale/=2){const r=radial;if(!r)break;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)trial(r.x+dx*rw*scale,r.y+dy*rh*scale*Math.max(1,Math.abs((r.y-y0)/rh)*.25));}
 if(radial){const {x,y}=radial,ts=xy.map(([a,b])=>Math.hypot(a-x,b-y)),lo=Math.min(...ts),hi=Math.max(...ts),c=fitCurve(samples,rgba,labs,ts,()=>({type:'radial',cx:x,cy:y,r:hi,stops:[]}),false,true,true,foreground);
  if(c){if(lo>0)c.gradient.stops=[{offset:0,color:c.gradient.stops[0].color},...c.gradient.stops.map(s=>({...s,offset:(lo+s.offset*(hi-lo))/hi}))];consider(c);}
 }
 let field:ContinuousField|undefined=best?{gradients:[best.gradient],axis:1,start:y0,extent:rh,...(foreground?{foreground:true}:{})}:undefined;
 if(!best||best.loss>T.segmentMinError){const axis=plane&&Math.hypot(...plane[1])>Math.hypot(...plane[2])?0:1;
  const error=(f:ContinuousField)=>samples.reduce((n,q)=>{const g=f.gradients[fieldIndex(f,q,w)],rgb=gradientStopRgb(g,gradientOffset(g,q%w+.5,Math.floor(q/w)+.5));return n+rgb.reduce((n,v,c)=>n+Math.abs(v-rgba[q*4+c]),0)/3;},0)/samples.length;
   const domains=[bounds],h=rgba.length/(w*4);if(bounds.some((v,i)=>v!==[0,0,w,h][i]))domains.push([0,0,w,h]);
   for(const domain of domains)for(const candidate of [coupledFit(samples,rgba,labs,w,domain,axis,foreground),projectedFit(samples,rgba,labs,w,domain,axis,foreground)])if(candidate&&(!field||error(field)-error(candidate)>=(field.gradients.length>1?GRADIENT_THRESHOLDS.refineMinGain:T.segmentMinGain)))field=candidate;
  if(!field)for(const flow of [axis,1-axis]){for(const count of T.adaptiveSegments){const candidate=projectedFit(samples,rgba,labs,w,bounds,flow,foreground,count);if(candidate&&fieldImproves(candidate,samples,p,rgba,labs,w)){field=candidate;break;}}if(field)break;}
 }
 return field&&fieldImproves(field,samples,p,rgba,labs,w)?field:undefined;
}
/** 只在整区拟合失败后，从闭合硬边以外的最大内区估计背景；其他内区即使颜色相同也不归入背景。 */
function coreField(p:Purified,rgba:Uint8ClampedArray,labs:Float32Array,w:number,h:number,ids:Int32Array,queue:Int32Array,tail:number,blocked:Uint8Array,cores:Int32Array,owners:Int32Array,mask:Uint8Array,scratch:Int32Array,minFitAlpha:number):ContinuousField|undefined {
 const T=CONTINUOUS_GRADIENT_LIMITS,region=ids[queue[0]];let largest=0,dominant=-1,core=0;
 for(let j=0;j<tail;j++){const q=queue[j];cores[q]=blocked[q]?-1:-2;owners[q]=-1;}
 for(let j=0;j<tail;j++)if(cores[queue[j]]===-2){let head=0,count=1;scratch[0]=queue[j];cores[queue[j]]=core;
  while(head<count){const a=scratch[head++],x=a%w,y=Math.floor(a/w);for(const b of [x?a-1:-1,x<w-1?a+1:-1,y?a-w:-1,y<h-1?a+w:-1])if(b>=0&&ids[b]===region&&cores[b]===-2){cores[b]=core;scratch[count++]=b;}}
  if(count>largest){largest=count;dominant=core;}core++;
 }
 if(largest<Math.max(GRADIENT_THRESHOLDS.minArea,tail*T.coreShare))return;
 const samples:number[]=[],stride=Math.max(1,Math.ceil(largest/GRADIENT_THRESHOLDS.maxSamples)),bounds=[w,h,0,0];let seen=0;
 for(let j=0;j<tail;j++){const q=queue[j];if(cores[q]!==dominant)continue;const x=q%w,y=Math.floor(q/w);bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x+1);bounds[3]=Math.max(bounds[3],y+1);if(seen++%stride===0&&rgba[q*4+3]>=minFitAlpha)samples.push(q);}
 if(samples.length<GRADIENT_THRESHOLDS.minArea)return;const candidate=continuousFit(samples,rgba,labs,w,p,bounds)??continuousFit(samples,rgba,labs,w,p,bounds,true);if(!candidate)return;
 let field:ContinuousField={...candidate,maxResidual:candidate.foreground?T.foregroundMaxResidual:T.maxResidual,foreground:true,core:true};const radius=GRADIENT_EDGE_LIMITS.radius+GRADIENT_EDGE_LIMITS.coreRadius+2;let band=0;
 for(let j=0;j<tail;j++){const q=queue[j];if(cores[q]>=0)owners[q]=q;else scratch[band++]=q;}
 const score=(q:number,seed:number)=>{const dx=q%w-seed%w,dy=Math.floor(q/w)-Math.floor(seed/w);if(Math.abs(dx)>radius||Math.abs(dy)>radius)return Infinity;let d=(dx*dx+dy*dy)*T.coreDistanceWeight;for(let c=0;c<3;c++)d+=(labs[q*3+c]-labs[seed*3+c])**2;return d;};
 // 双向传播只在窄边缘带内进行，成本不随建筑内区面积乘以搜索窗口增长。
 for(let round=0;round<radius;round++)for(const direction of [1,-1])for(let k=direction>0?0:band-1;k>=0&&k<band;k+=direction){const q=scratch[k],x=q%w,y=Math.floor(q/w);let best=owners[q],cost=best>=0?score(q,best):Infinity;
  for(const n of [x?q-1:-1,x<w-1?q+1:-1,y?q-w:-1,y<h-1?q+w:-1])if(n>=0&&ids[n]===region&&owners[n]>=0){const s=owners[n],d=score(q,s);if(d<cost){cost=d;best=s;}}
  owners[q]=best;
 }
 for(let j=0;j<tail;j++){const q=queue[j],owner=owners[q];
  if(cores[q]>=0)mask[q]=cores[q]===dominant?1:3;
  else if(owner>=0){let d=0;for(let c=0;c<3;c++)d+=(labs[q*3+c]-labs[owner*3+c])**2;mask[q]=cores[owner]===dominant&&(rgba[q*4+3]<minFitAlpha||d<=T.coreEdgeDelta**2)?1:3;}
  else mask[q]=curveError(field.gradients[fieldIndex(field,q,w)],labs,q,w)<=GRADIENT_THRESHOLDS.matchDelta**2?1:3;
 }
 // 柔化轮廓偶有缺口：只有高残差小区的边界至少70%得到源硬边支持才收回实体，
 // 不按残差直接裁天空，从而不会把横向偏色又切成量化色带。
 for(let j=0;j<tail;j++){const q=queue[j];if(mask[q]===1&&curveError(field.gradients[fieldIndex(field,q,w)],labs,q,w)>T.coreOutlierDelta**2)mask[q]=4;}
 let removed=0;
 for(let j=0;j<tail;j++)if(mask[queue[j]]===4){let head=0,count=1,perimeter=0,hard=0;scratch[0]=queue[j];mask[queue[j]]=5;
  while(head<count){const q=scratch[head++],x=q%w,y=Math.floor(q/w);let boundary=false;for(const n of [x?q-1:-1,x<w-1?q+1:-1,y?q-w:-1,y<h-1?q+w:-1]){
   if(n<0||ids[n]!==region){boundary=true;continue;}if(mask[n]===4){mask[n]=5;scratch[count++]=n;}else if(mask[n]!==5)boundary=true;
  }if(boundary){perimeter++;if(blocked[q])hard++;}}
  const keep=count<=w*h*T.coreOutlierShare&&perimeter>0&&hard/perimeter>=T.coreEdgeShare;for(let k=0;k<count;k++)mask[scratch[k]]=keep?3:1;if(keep)removed+=count;
 }
 if(removed>=GRADIENT_THRESHOLDS.minArea){const refined:number[]=[],area=queue.subarray(0,tail).reduce((n,q)=>n+Number(mask[q]===1),0),step=Math.max(1,Math.ceil(area/GRADIENT_THRESHOLDS.maxSamples)),refinedBounds=[w,h,0,0];let seen=0;
  for(let j=0;j<tail;j++){const q=queue[j];if(mask[q]!==1)continue;const x=q%w,y=Math.floor(q/w);refinedBounds[0]=Math.min(refinedBounds[0],x);refinedBounds[1]=Math.min(refinedBounds[1],y);refinedBounds[2]=Math.max(refinedBounds[2],x+1);refinedBounds[3]=Math.max(refinedBounds[3],y+1);if(seen++%step===0&&rgba[q*4+3]>=minFitAlpha)refined.push(q);}
  const next=continuousFit(refined,rgba,labs,w,p,refinedBounds)??continuousFit(refined,rgba,labs,w,p,refinedBounds,true);if(next)field={...next,maxResidual:next.foreground?T.foregroundMaxResidual:T.maxResidual,foreground:true,core:true};
 }
 return field;
}
const predictionTables=new WeakMap<GradientFill,Float32Array>();
/** RGB 插值色场的 Lab 表只算一次；表内线性插值，避免逐像素解析 hex 和幂运算。 */
function curveError(g:GradientFill,labs:Float32Array,i:number,w:number):number {
 const bins=GRADIENT_THRESHOLDS.predictionBins;let table=predictionTables.get(g);
 if(!table){table=new Float32Array((bins+1)*3);
  for(let j=0;j<=bins;j++)table.set(rgbToLab(gradientStopRgb(g,j/bins)),j*3);predictionTables.set(g,table);
 }
 const t=gradientOffset(g,i%w+.5,Math.floor(i/w)+.5)*bins,a=Math.min(bins-1,Math.floor(t)),f=t-a;
 let error=0;for(let c=0;c<3;c++)error+=(table[a*3+c]*(1-f)+table[(a+1)*3+c]*f-labs[i*3+c])**2;return error;
}
export function detectGradientRegions(p:Purified,rgba:Uint8ClampedArray,w:number,h:number):void {
 const original=p.labels.slice(),originalCount=p.palette.length,opaqueSource=!rgba.some((v,i)=>i%4===3&&v!==255);
 const N=w*h,labs=new Float32Array(N*3),smooth=new Float32Array(N*3),ids=new Int32Array(N).fill(-1),queue=new Int32Array(N),threshold=GRADIENT_THRESHOLDS;
 // 先做保边的十字轻去噪；跨硬边的样本不参与平均。
 const alphaHistogram=new Uint32Array(256);for(let i=0;i<N;i++){labs.set(rgbToLab([rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),i*3);if(rgba[i*4+3]>=128)alphaHistogram[rgba[i*4+3]]++;}
 // 轻透明整片也有可靠内区；按可见像素的众数排除羽化，不要求源图一定接近255。
 let dominantAlpha=128;for(let a=129;a<256;a++)if(alphaHistogram[a]>alphaHistogram[dominantAlpha])dominantAlpha=a;const minFitAlpha=Math.max(128,Math.min(CONTINUOUS_GRADIENT_LIMITS.minFitAlpha,dominantAlpha-CONTINUOUS_GRADIENT_LIMITS.fitAlphaSlack));
 for(let i=0;i<N;i++){
  const x=i%w,y=Math.floor(i/w),sum=[labs[i*3],labs[i*3+1],labs[i*3+2]];let count=1;
  for(const q of [x?i-1:-1,x<w-1?i+1:-1,y?i-w:-1,y<h-1?i+w:-1])if(q>=0&&p.labels[q]>=0){let d=0;for(let c=0;c<3;c++)d+=(labs[i*3+c]-labs[q*3+c])**2;if(d<=threshold.denoiseDelta**2){for(let c=0;c<3;c++)sum[c]+=labs[q*3+c];count++;}}
  for(let c=0;c<3;c++)smooth[i*3+c]=sum[c]/count;
 }
 const mask=new Uint8Array(N),scratch=new Int32Array(N),residual=new Uint8Array(N);
 let region=0,gradients=0,blocked:Uint8Array|undefined,cores:Int32Array|undefined,owners:Int32Array|undefined;const continuous=new Set<GradientFill>(),foreground=new Set<GradientFill>(),minimums=new Map<GradientFill,number>(),fields:ContinuousField[]=[];
 for(let i=0;i<N;i++)if(ids[i]<0&&p.labels[i]>=0){
  let head=0,tail=1;queue[0]=i;ids[i]=region;
  while(head<tail){const a=queue[head++],x=a%w,y=Math.floor(a/w);for(const b of [x?a-1:-1,x<w-1?a+1:-1,y?a-w:-1,y<h-1?a+w:-1])if(b>=0&&ids[b]<0&&p.labels[b]>=0){let d=0;for(let c=0;c<3;c++)d+=(smooth[a*3+c]-smooth[b*3+c])**2;if(d<=threshold.edgeDelta**2){ids[b]=region;queue[tail++]=b;}}}
  const minArea=Math.max(threshold.minArea,N*(residual[i]?CONTINUOUS_GRADIENT_LIMITS.foregroundMinShare:threshold.minShare));
  region++;if(tail<minArea||gradients>=threshold.maxRegions)continue;
  const wholeSamples:number[]=[],wholeStep=Math.max(1,Math.ceil(tail/threshold.maxSamples));for(let j=0;j<tail;j+=wholeStep){const q=queue[j];if(rgba[q*4+3]>=minFitAlpha)wholeSamples.push(q);}
  const bounds=[w,h,0,0];for(let j=0;j<tail;j++){const x=queue[j]%w,y=Math.floor(queue[j]/w);bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x+1);bounds[3]=Math.max(bounds[3],y+1);}
  // 小建筑/纹理沿用局部拟合；复杂势场搜索只服务原门槛以上的主色场。
  const needsField=tail>=Math.max(threshold.minArea,N*threshold.minShare)&&wholeSamples.length>=threshold.minArea&&!fit(wholeSamples,labs,w,h);let field:ContinuousField|undefined;
  if(needsField){blocked??=gradientCoreBarriers(gradientEdgeBarriers(smooth,original,w,h),w,h);const hard=wholeSamples.reduce((n,q)=>n+blocked![q],0)>=wholeSamples.length*CONTINUOUS_GRADIENT_LIMITS.coreMinEdges;
   if(hard){cores??=new Int32Array(N);owners??=new Int32Array(N);field=coreField(p,rgba,labs,w,h,ids,queue,tail,blocked,cores,owners,mask,scratch,minFitAlpha);}
   else field=continuousFit(wholeSamples,rgba,labs,w,p,bounds);
  }
  if(field?.foreground&&!fieldImproves(field,wholeSamples,p,rgba,labs,w,mask)){for(let j=0;j<tail;j++)mask[queue[j]]=0;field=undefined;}
  const counts=field?.gradients.map(()=>0);if(field)for(let j=0;j<tail;j++){const q=queue[j],k=fieldIndex(field,q,w);if(!field.foreground||mask[q]===1)counts![k]++;}
  if(field&&counts!.every(n=>n>=minArea)&&gradients+field.gradients.length<=threshold.maxRegions){fields.push(field);const first=p.palette.length;
   for(let k=0;k<field.gradients.length;k++){const gradient=field.gradients[k];if(opaqueSource)gradient.opaqueSource=true;continuous.add(gradient);minimums.set(gradient,minArea);if(field.foreground)foreground.add(gradient);p.palette.push({id:`渐变-${++gradients}`,rgb:[0,0,0],hex:'#000000',lab:[0,0,0],pixels:counts![k],share:counts![k]/N,gradient,continuousField:`软边场-${region}`});p.coverages.push(new Float32Array(N));}
   for(let j=0;j<tail;j++){const q=queue[j],id=first+fieldIndex(field,q,w);if(field.foreground&&mask[q]!==1){ids[q]=-1;residual[q]=1;mask[q]=0;continue;}mask[q]=0;p.labels[q]=id;p.coverages[id][q]=rgba[q*4+3]/255;for(let c=0;c<3;c++)p.palette[id].rgb[c]+=rgba[q*4+c]/p.palette[id].pixels;}
   for(let k=first;k<p.palette.length;k++){p.palette[k].hex=hex(p.palette[k].rgb);p.palette[k].lab=rgbToLab(p.palette[k].rgb);}continue;
  }
  if(field?.foreground)for(let j=0;j<tail;j++)mask[queue[j]]=0;
  for(let round=0;round<threshold.peelRounds&&gradients<threshold.maxRegions;round++){
   const remaining:number[]=[],colors=new Set<number>();
   for(let j=0;j<tail;j++)if(!p.palette[p.labels[queue[j]]].gradient){remaining.push(queue[j]);colors.add(p.labels[queue[j]]);}
   if(remaining.length<minArea)break;
   const samples:number[]=[],stride=Math.max(1,Math.ceil(remaining.length/threshold.maxSamples));for(let j=0;j<remaining.length;j+=stride)samples.push(remaining[j]);
   const inherited=p.palette.findIndex(c=>c.gradient&&samples.every(q=>curveError(c.gradient!,labs,q,w)<=threshold.maxResidual**2));
   // 先在面积最大的主色内拟合，避免低色差连通的花草把色标末端拉到另一主色。
   const counts=new Map<number,number>();for(const q of remaining)counts.set(p.labels[q],(counts.get(p.labels[q])??0)+1);
   const dominant=[...counts].sort((a,b)=>b[1]-a[1])[0][0],core=remaining.filter(q=>p.labels[q]===dominant),coreSamples:number[]=[],coreStep=Math.max(1,Math.ceil(core.length/threshold.maxSamples));for(let j=0;j<core.length;j+=coreStep)coreSamples.push(core[j]);
   const smallResidual=!!residual[i]&&tail<N*threshold.minShare;
   const dominantFit=core.length>=minArea?(fit(coreSamples,labs,w,h)??(smallResidual?undefined:robustFit(coreSamples,rgba,labs,w,h,false))):undefined;
   const whole=fit(samples,labs,w,h),robust=whole||smallResidual?undefined:robustFit(samples,rgba,labs,w,h,false);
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
   if(inherited>=0){p.palette[id].pixels+=count;}else {const rgb=sum.map(v=>Math.round(v/count));minimums.set(gradient,minArea);p.palette.push({id:`渐变-${++gradients}`,rgb,hex:hex(rgb),lab:rgbToLab(rgb),pixels:count,share:count/N,gradient});p.coverages.push(coverage);}
   for(const q of remaining)mask[q]=0;
  }
 }
 // 以原主色连通块为原子选择归属，不把原色路径切成残余岛。
 mask.fill(0);
 for(let seed=0;seed<N;seed++)if(original[seed]>=0&&!mask[seed]){let head=0,tail=1;queue[0]=seed;mask[seed]=1;const votes=new Map<number,number>();
  while(head<tail){const a=queue[head++],c=p.labels[a];if(c>=originalCount)votes.set(c,(votes.get(c)??0)+1);const x=a%w,y=Math.floor(a/w);for(const b of [x?a-1:-1,x<w-1?a+1:-1,y?a-w:-1,y<h-1?a+w:-1])if(b>=0&&!mask[b]&&ids[b]===ids[seed]&&original[b]===original[seed]){mask[b]=1;queue[tail++]=b;}}
  if([...votes].some(([id])=>foreground.has(p.palette[id].gradient!))||[...votes].reduce((n,[id,count])=>n+(continuous.has(p.palette[id].gradient!)?count:0),0)===tail)continue;
  const best=[...votes].sort((a,b)=>b[1]-a[1])[0];let target=original[seed];
  if(best&&best[1]/tail>=threshold.componentShare){let error=0;for(let j=0;j<tail;j++)error+=curveError(p.palette[best[0]].gradient!,labs,queue[j],w);if(continuous.has(p.palette[best[0]].gradient!)||error/tail<=threshold.ownershipDelta**2)target=best[0];}
  // 面积不足以独立拟合的封闭小岛，改用每个源像素核验已有渐变；不能用量化代表色猜测。
  // 这里只统一色场归属；孔洞是否可省仍由叠放层的真实覆盖判定，透明孔与异色区域不补入。
  if(!best&&tail<Math.max(threshold.minArea,N*threshold.minShare)){
   const inherited=p.palette.findIndex((c,i)=>i>=originalCount&&c.gradient&&queue.subarray(0,tail).every(q=>curveError(c.gradient!,labs,q,w)<=threshold.maxResidual**2));
   if(inherited>=0)target=inherited;
   else if(tail<threshold.smallFragmentArea||queue.subarray(0,tail).every(q=>rgba[q*4+3]<minFitAlpha)){
    // 软边色场外沿的抗锯齿碎点仅在原像素没有硬边、且紧邻同一场时收回；深色墨迹不越界。
    const field=p.palette.findIndex((c,i)=>i>=originalCount&&c.gradient&&continuous.has(c.gradient)&&queue.subarray(0,tail).every(q=>curveError(c.gradient!,labs,q,w)<=CONTINUOUS_GRADIENT_LIMITS.matchDelta**2)&&queue.subarray(0,tail).some(q=>{
     const x=q%w,y=Math.floor(q/w),r=CONTINUOUS_GRADIENT_LIMITS.fragmentRadius;for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){const n=q+dy*w+dx;if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h||p.labels[n]!==i)continue;let d=0;for(let k=0;k<3;k++)d+=(labs[q*3+k]-labs[n*3+k])**2;if(d<=threshold.edgeDelta**2)return true;}return false;
    }));if(field>=0)target=field;
   }
  }
  for(let j=0;j<tail;j++)p.labels[queue[j]]=target;
 }
 p.palette.forEach(c=>c.pixels=0);for(const c of p.labels)if(c>=0)p.palette[c].pixels++;
 // 原子块归属后再核验面积：大候选可能只剩抗锯齿碎片，不能因此保留新渐变色场。
 // 覆盖率延迟到此处搬迁，回退碎片时仍拥有完整的原始混色边界。
 const minAssignedArea=Math.max(threshold.minArea,N*threshold.minShare);
 for(let q=0;q<N;q++){
  let target=p.labels[q];if(target>=originalCount&&p.palette[target].pixels<(minimums.get(p.palette[target].gradient!)??minAssignedArea)){p.palette[target].pixels--;target=p.labels[q]=original[q];p.palette[target].pixels++;}
  if(target>=originalCount){for(const c of p.coverages)c[q]=0;p.coverages[target][q]=rgba[q*4+3]/255;}
  else for(let c=originalCount;c<p.coverages.length;c++)p.coverages[c][q]=0;
 }
 // 丢弃被渐变完全替代的量化色带，避免回评把残留均值色当成墨迹。
 const kept=p.palette.map((c,i)=>({c,i})).filter(({c})=>c.pixels>0),remap=new Int16Array(p.palette.length).fill(-1);
 kept.forEach(({c,i},j)=>{remap[i]=j;c.share=c.pixels/N;});
 for(let i=0;i<N;i++)if(p.labels[i]>=0)p.labels[i]=remap[p.labels[i]];
 p.palette=kept.map(({c})=>c);p.coverages=kept.map(({i})=>p.coverages[i]);
 // 已归属的内区才参与精修；按真实 sRGB 色标回评，改善不足时保留原色场。
 for(let color=0;color<p.palette.length;color++){
  const entry=p.palette[color],gradient=entry.gradient;if(!gradient||continuous.has(gradient))continue;
  const samples:number[]=[],stride=Math.max(1,Math.ceil(entry.pixels/threshold.maxSamples));let seen=0;
  for(let q=0;q<N;q++)if(p.labels[q]===color&&seen++%stride===0)samples.push(q);
  const refined=robustFit(samples,rgba,labs,w,h);if(!refined)continue;
  const error=(g:GradientFill)=>samples.reduce((n,q)=>{const rgb=gradientStopRgb(g,gradientOffset(g,q%w+.5,Math.floor(q/w)+.5));return n+rgb.reduce((s,v,c)=>s+Math.abs(v-rgba[q*4+c]),0);},0)/(samples.length*3);
  if(error(gradient)-error(refined)>threshold.refineMinGain){if(opaqueSource)refined.opaqueSource=true;entry.gradient=refined;}
 }
 // 归属完成后才修色标，避免色标平滑反过来吞掉浅色建筑；多段共享场保留原接缝合同。
 let regularizationCost=0;
 for(const field of fields){if(field.gradients.length!==1)continue;const g=field.gradients[0],color=p.palette.findIndex(c=>c.gradient===g);if(color<0)continue;
  const owned=(x:number,y:number)=>{const px=Math.round(x),py=Math.round(y);return px>=0&&py>=0&&px<w&&py<h&&p.labels[py*w+px]===color;};
  const trigger=gradientNarrowBands(rgba,undefined,w,h,[g],owned);if(!trigger.count)continue;
  const previous=gradientNarrowBands(rgba,undefined,w,h,[g],owned,false);
  const stride=Math.max(1,Math.ceil(p.palette[color].pixels/GRADIENT_THRESHOLDS.maxSamples)),samples:number[]=[];let seen=0;
  for(let q=0;q<N;q++)if(p.labels[q]===color&&seen++%stride===0)samples.push(q);
  let best:{gradient:GradientFill;count:number;peak:number;cost:number}|undefined;
  for(const curvature of [800,700,600]){const candidate=limitGradientCurvature(g,curvature);
   // 原图硬边仍逐像素排除；候选复查不让量化标签的软碎缝截断真实低通窗口。
   const next=gradientNarrowBands(rgba,undefined,w,h,[candidate],owned,false);if(next.count>=previous.count)continue;
   let cost=0;for(const q of samples){const x=q%w+.5,y=Math.floor(q/w)+.5,a=gradientRgb(g,x,y),b=gradientRgb(candidate,x,y),alpha=rgba[q*4+3]/255;
    for(let c=0;c<3;c++)cost+=(Math.abs(b[c]-rgba[q*4+c])-Math.abs(a[c]-rgba[q*4+c]))*alpha;
   }
   // 留0.05给SVG舍入，真实矩阵另守全图MAE增量0.3，不降低原误差门。
   const delta=cost/Math.max(1,samples.length*3)*p.palette[color].pixels/N;if(regularizationCost+delta>.25)continue;
   if(!best||next.count<best.count||next.count===best.count&&next.maxExcess<best.peak)best={gradient:candidate,count:next.count,peak:next.maxExcess,cost:delta};
   if(!next.count&&next.maxExcess<=NARROW_BAND_LIMITS.minExcess)break;
  }
  if(best){regularizationCost+=best.cost;g.stops=best.gradient.stops;predictionTables.delete(g);}
 }
 // 接缝共享色场且不靠 Alpha 留白；只扩原色场内相邻段的覆盖率，硬边/透明孔均不参与。
 for(const field of fields)if(field.gradients.length>1){const indices=field.gradients.map(g=>p.palette.findIndex(c=>c.gradient===g));
  for(let q=0;q<N;q++){const index=indices.indexOf(p.labels[q]);if(index<0)continue;const coordinate=field.axis?Math.floor(q/w)+.5:q%w+.5;
   for(let j=1;j<indices.length;j++)if(indices[j-1]>=0&&indices[j]>=0&&Math.abs(coordinate-field.start-field.extent*j/indices.length)<=CONTINUOUS_GRADIENT_LIMITS.seamOverlap&&(index===j-1||index===j)){p.coverages[indices[j-1]][q]=p.coverages[indices[j]][q]=rgba[q*4+3]/255;}
  }
 }
}

/** 人工框选使用相同拟合，但必须由整组样本支持；高残差不采用局部剥离结果。 */
export function fitGradientRegion(pixels:number[],rgba:Uint8ClampedArray,w:number,h:number):GradientFill|undefined {
 const samples:number[]=[],step=Math.max(1,Math.ceil(pixels.length/GRADIENT_THRESHOLDS.maxSamples)),labs=new Float32Array(w*h*3);
 for(let j=0;j<pixels.length;j+=step){const i=pixels[j];samples.push(i);labs.set(rgbToLab([rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),i*3);}
 if(samples.length<9)return;const gradient=fit(samples,labs,w,h)??robustFit(samples,rgba,labs,w,h);if(!gradient)return;
 const error=samples.reduce((n,i)=>n+curveError(gradient,labs,i,w),0)/samples.length;
 if(error>GRADIENT_THRESHOLDS.maxResidual**2)return;if(!rgba.some((v,i)=>i%4===3&&v!==255))gradient.opaqueSource=true;return gradient;
}

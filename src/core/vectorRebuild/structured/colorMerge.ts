/** 人工颜色校对：只重映射主色标签与覆盖率，原像素保持不变。 */
import type { PaletteColor, Purified, StructureCorrection, Region, StructuredOptions } from './types';
import { components, purify, rgbToLab } from './raster';
import { detectGradientRegions, fitGradientRegion, labToRgb } from './gradientRegions';
import { validateStructureCorrections } from './corrections';
/** 渐变以稳定 ID 引用，允许与纯色具有相同代表 hex。旧 hex 记录仍可回放。 */
export const paletteColorKey=(p:PaletteColor)=>p.gradient?'gradient:'+p.id:p.hex;
export type ColorBox = [number,number,number,number];
/** 四连通块；相交按真实像素判定，避免凹形块的空洞被误选。 */
export function colorMergeRegions(p:Purified,box:ColorBox,w:number,h:number,partial=false):Region[] {
  return components(p.labels,w,h).regions.filter(r=>partial?r.pixels.some(i=>i%w>=box[0]&&i%w<box[2]&&Math.floor(i/w)>=box[1]&&Math.floor(i/w)<box[3]):r.bbox[0]>=box[0]&&r.bbox[1]>=box[1]&&r.bbox[2]<=box[2]&&r.bbox[3]<=box[3]);
}
export function applyColorMerges(purified:Purified,corrections:StructureCorrection[],w:number,h:number,rgba?:Uint8ClampedArray):Purified {
  const merges=corrections.filter((c):c is Extract<StructureCorrection,{kind:'paletteMerge'|'regionMerge'}>=>c.kind==='paletteMerge'||c.kind==='regionMerge');
  if(!merges.length)return purified;
  validateStructureCorrections(merges,w,h);
  const labels=purified.labels.slice(),coverages=purified.coverages.map(c=>c.slice()),palette=purified.palette.map(p=>({...p}));
  const p={...purified,labels,coverages,palette,diagnostics:{...purified.diagnostics}};
  for(const c of merges){
    // 历史颜色条目保留到整条校对链执行完，后续校对可再次引用原始 hex。
    const into=c.into===undefined?-1:palette.findIndex(p=>(paletteColorKey(p).toLowerCase()===c.into!.toLowerCase()||p.hex.toLowerCase()===c.into!.toLowerCase()));
    if(c.into!==undefined&&into<0)throw Error('颜色合并目标不存在，请重新选择色板颜色');
    if(c.kind==='paletteMerge'){
      const from=new Set(c.from.map(v=>v.toLowerCase()));
      for(let color=0;color<palette.length;color++)if(color!==into&&(from.has(paletteColorKey(palette[color]).toLowerCase())||from.has(palette[color].hex.toLowerCase())))for(let i=0;i<labels.length;i++){
        if(labels[i]===color)labels[i]=into;
        coverages[into][i]+=coverages[color][i];coverages[color][i]=0;
      }
    }else{
      const regions=colorMergeRegions(p,c.box,w,h,c.partial),areas=new Map<number,number>();
      for(const r of regions){const area=c.partial?r.pixels.filter(i=>i%w>=c.box[0]&&i%w<c.box[2]&&Math.floor(i/w)>=c.box[1]&&Math.floor(i/w)<c.box[3]).length:r.area;areas.set(r.color,(areas.get(r.color)??0)+area);}
      let target=into>=0?into:[...areas].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0]?.[0];
      if(target===undefined)continue;
      if(c.mode==='gradient'){
        const pixels=regions.flatMap(r=>r.pixels),gradient=rgba?fitGradientRegion(pixels,rgba,w,h):undefined;
        // 新条目避免改变选框外同色像素及后续校对引用的旧色。
        const base=palette[target];target=palette.length;palette.push({...base,id:'框选渐变-'+target,gradient});coverages.push(new Float32Array(w*h));
        if(!gradient)p.diagnostics.mergeWarnings=[...(p.diagnostics.mergeWarnings??[]),'框选渐变拟合残差过大或色域不足，已保持纯色；可缩小选框后重试'];
      }
      for(const r of regions)for(const i of r.pixels){
        labels[i]=target;
        // 整块改色时保留该像素总 Alpha，消除混色边缘中的旧色贡献。
        let alpha=0;for(const coverage of coverages){alpha+=coverage[i];coverage[i]=0;}coverages[target][i]=alpha;
      }
    }
  }
  const counts=palette.map(()=>0);for(const color of labels)if(color>=0)counts[color]++;
  const kept=palette.map((_,i)=>i).filter(i=>counts[i]>0||coverages[i].some(v=>v>0)),map=new Map(kept.map((v,i)=>[v,i]));
  for(let i=0;i<labels.length;i++)if(labels[i]>=0)labels[i]=map.get(labels[i])!;
  return {...p,palette:kept.map(i=>({...palette[i],pixels:counts[i],share:counts[i]/(w*h)})),coverages:kept.map(i=>coverages[i]),diagnostics:{...p.diagnostics,selected:kept.length}};
}
/** CIE76 Lab 单链聚类，包含传递关系；保持色板顺序以便稳定预览。 */
export function similarColorGroups(palette:PaletteColor[],deltaE:number):PaletteColor[][] {
  const parent=palette.map((_,i)=>i),root=(i:number):number=>parent[i]===i?i:(parent[i]=root(parent[i]));
  const limit=Math.max(0,Math.min(40,Number.isFinite(deltaE)?deltaE:0));
  for(let i=0;i<palette.length;i++)for(let j=i+1;j<palette.length;j++)if(Math.hypot(...palette[i].lab.map((v,k)=>v-palette[j].lab[k]))<=limit)parent[root(j)]=root(i);
  const groups=new Map<number,PaletteColor[]>();for(let i=0;i<palette.length;i++){const id=root(i);if(!groups.has(id))groups.set(id,[]);groups.get(id)!.push(palette[i]);}return [...groups.values()];
}

/** 自动增色只看稳定连通内区；连续渐变、灰色与零散抗锯齿不构成新主色。 */
export const AUTO_HUE_THRESHOLDS={maxColors:12,minChroma:14,hueDegrees:16,representedDelta:14,flatDelta:3,maxSpread:6,minComponentArea:12,minArea:64,minShare:.0003,mergeDelta:10} as const;
const labDistance=(a:ArrayLike<number>,b:ArrayLike<number>)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const hueDistance=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.acos(Math.max(-1,Math.min(1,(a[1]*b[1]+a[2]*b[2])/(Math.hypot(a[1],a[2])*Math.hypot(b[1],b[2])||1))))*180/Math.PI;
function preserveAutoHues(p:Purified,rgba:Uint8ClampedArray,w:number,h:number):void {
 const T=AUTO_HUE_THRESHOLDS,N=w*h,labs=new Float32Array(N*3),stable=new Uint8Array(N),queue=new Int32Array(N);
 for(let i=0;i<N;i++)labs.set(rgbToLab([rgba[i*4],rgba[i*4+1],rgba[i*4+2]]),i*3);
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=y*w+x;if(rgba[i*4+3]<128)continue;
  if([-1,1,-w,w].every(d=>rgba[(i+d)*4+3]>=128&&labDistance(labs.subarray(i*3,i*3+3),labs.subarray((i+d)*3,(i+d)*3+3))<=T.flatDelta**2))stable[i]=1;
 }
 const candidates:{rgb:number[];lab:number[];area:number}[]=[];
 for(let seed=0;seed<N;seed++)if(stable[seed]){
  let head=0,tail=1;queue[0]=seed;stable[seed]=0;const sum=[0,0,0],rgb=[0,0,0];let squares=0;
  while(head<tail){const i=queue[head++];for(let c=0;c<3;c++){sum[c]+=labs[i*3+c];rgb[c]+=rgba[i*4+c];squares+=labs[i*3+c]**2;}
   const x=i%w,y=Math.floor(i/w);for(const q of [x?i-1:-1,x<w-1?i+1:-1,y?i-w:-1,y<h-1?i+w:-1])if(q>=0&&stable[q]){stable[q]=0;queue[tail++]=q;}}
  const lab=sum.map(v=>v/tail);if(tail<T.minComponentArea||Math.hypot(lab[1],lab[2])<T.minChroma||squares/tail-lab.reduce((n,v)=>n+v*v,0)>T.maxSpread**2)continue;
  const nearest=p.palette.reduce((a,b)=>labDistance(lab,a.lab)<labDistance(lab,b.lab)?a:b);
  if(labDistance(lab,nearest.lab)<=T.representedDelta**2||p.palette.some(c=>Math.hypot(c.lab[1],c.lab[2])>=T.minChroma&&hueDistance(lab,c.lab)<T.hueDegrees))continue;
  const group=candidates.find(c=>labDistance(c.lab,lab)<=T.mergeDelta**2);
  if(group){for(let c=0;c<3;c++){group.rgb[c]=(group.rgb[c]*group.area+rgb[c])/(group.area+tail);group.lab[c]=(group.lab[c]*group.area+sum[c])/(group.area+tail);}group.area+=tail;}
  else candidates.push({rgb:rgb.map(v=>v/tail),lab,area:tail});
 }
 const added=candidates.filter(c=>c.area>=Math.max(T.minArea,N*T.minShare)).sort((a,b)=>b.area-a.area).slice(0,Math.max(0,T.maxColors-p.palette.length));
 if(!added.length)return;
 const originalCount=p.palette.length;
 for(const c of added){const rgb=c.rgb.map(Math.round),hex='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');p.palette.push({id:'色相-'+p.palette.length,rgb,hex,lab:rgbToLab(rgb),pixels:0,share:0});p.coverages.push(new Float32Array(N));}
 // 以已有连通块投票，避免新增主色把抗锯齿和细叶拆成碎岛；覆盖率沿原边界搬迁。
 const cc=components(p.labels,w,h),targets=cc.regions.map(r=>{
  const mean=[0,0,0];for(const i of r.pixels)for(let c=0;c<3;c++)mean[c]+=labs[i*3+c]/r.area;
  let target=r.color,error=labDistance(mean,p.palette[target].lab);for(let c=originalCount;c<p.palette.length;c++){const d=labDistance(mean,p.palette[c].lab);if(d<error){target=c;error=d;}}return target;
 });
 // 色相由稳定样本决定，明度取实际归属内区的中值，避免亮叶样本把深色枝叶抬亮。
 const lightness=p.palette.map(()=>[] as number[]);
 for(const r of cc.regions)if(targets[r.index]>=originalCount)for(const i of r.pixels){const lab=labs.subarray(i*3,i*3+3),x=i%w,y=Math.floor(i/w);
  if(x>0&&x<w-1&&y>0&&y<h-1&&[-1,1,-w,w].every(d=>p.labels[i+d]===r.color)&&Math.hypot(lab[1],lab[2])>=T.minChroma&&hueDistance(lab,p.palette[targets[r.index]].lab)<T.hueDegrees)lightness[targets[r.index]].push(lab[0]);}
 for(let c=originalCount;c<p.palette.length;c++)if(lightness[c].length>=T.minComponentArea){const values=lightness[c].sort((a,b)=>a-b),color=p.palette[c],rgb=labToRgb([values[values.length>>1],color.lab[1],color.lab[2]]).map(v=>Math.max(0,Math.min(255,Math.round(v))));color.rgb=rgb;color.lab=rgbToLab(rgb);color.hex='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');}
 for(let i=0;i<N;i++)for(let c=0;c<originalCount;c++)if(p.coverages[c][i]>0){
  let region=p.labels[i]===c?cc.ids[i]:-1;
  if(region<0){const x=i%w,y=Math.floor(i/w);let distance=Infinity;
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(dx*dx+dy*dy<distance&&x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h&&p.labels[i+dx+dy*w]===c){region=cc.ids[i+dx+dy*w];distance=dx*dx+dy*dy;}}
  const target=region>=0?targets[region]:c;if(target!==c){p.coverages[target][i]+=p.coverages[c][i];p.coverages[c][i]=0;}
 }
 for(const r of cc.regions)if(targets[r.index]!==r.color)for(const i of r.pixels)p.labels[i]=targets[r.index];
 p.palette.forEach(c=>c.pixels=0);for(const c of p.labels)if(c>=0)p.palette[c].pixels++;
 p.palette.forEach(c=>c.share=c.pixels/N);p.diagnostics.selected=p.palette.length;p.diagnostics.selection+='；稳定连通内区按 LCh 色相补色（灰色及连续色场除外）';
}

/** 面板和生产管线共用同一主色、渐变、人工合并顺序与参数。 */
function repaletteForeground(p:Purified,rgba:Uint8ClampedArray,w:number,h:number,options:StructuredOptions):void {
 // 连续色场不占纯色预算；只有真实剩余硬边达到面积门槛时才重新取色，外沿碎点不触发。
 const N=w*h,gradients=p.palette.map((c,i)=>({c,i})).filter(({c})=>c.gradient),area=p.palette.filter(c=>!c.gradient).reduce((n,c)=>n+c.pixels,0);
 if(!p.palette.some(c=>c.continuousField)||area<Math.max(64,N*.01))return;
 const remaining=rgba.slice();for(let q=0;q<N;q++)if(p.labels[q]>=0&&p.palette[p.labels[q]].gradient)remaining[q*4+3]=0;
 const flat=purify(remaining,w,h,options);if(options.colorCount===undefined)preserveAutoHues(flat,remaining,w,h);
 const kept=flat.palette.map((_,i)=>i).filter(i=>flat.palette[i].pixels>0||flat.coverages[i].some(v=>v>0)),solidIndices=new Map(kept.map((i,k)=>[i,k])),first=kept.length,indices=new Map(gradients.map(({i},k)=>[i,first+k]));
 for(let q=0;q<N;q++)if(indices.has(p.labels[q]))flat.labels[q]=indices.get(p.labels[q])!;else if(flat.labels[q]>=0)flat.labels[q]=solidIndices.get(flat.labels[q])!;
 p.labels=flat.labels;p.coverages=[...kept.map(i=>flat.coverages[i]),...gradients.map(({i})=>p.coverages[i])];p.palette=[...kept.map(i=>flat.palette[i]),...gradients.map(({c})=>c)];
 p.diagnostics={...p.diagnostics,selected:first,selection:p.diagnostics.selection+'；连续渐变不占纯色预算，剩余硬边独立取色'};
}
export function prepareColorPalette(rgba:Uint8ClampedArray,w:number,h:number,options?:StructuredOptions,corrections:StructureCorrection[]=[]):Purified {
 const base=purify(rgba,w,h,options);
 // 缺省旧稿与显式 off+cutout 仍走原分色；固定颜色数不受自动补色影响。
 if(options?.colorCount===undefined&&(options?.gradient==='auto'||options?.layering==='stacked'))preserveAutoHues(base,rgba,w,h);
 if(options?.gradient==='auto'){detectGradientRegions(base,rgba,w,h);repaletteForeground(base,rgba,w,h,options);}
 return applyColorMerges(base,corrections,w,h,rgba);
}

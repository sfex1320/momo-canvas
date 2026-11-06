/** 人工颜色校对：只重映射主色标签与覆盖率，原像素保持不变。 */
import type { PaletteColor, Purified, StructureCorrection, Region, StructuredOptions } from './types';
import { components, purify } from './raster';
import { detectGradientRegions, fitGradientRegion } from './gradientRegions';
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

/** 面板和生产管线共用同一主色、渐变、人工合并顺序与参数。 */
export function prepareColorPalette(rgba:Uint8ClampedArray,w:number,h:number,options?:StructuredOptions,corrections:StructureCorrection[]=[]):Purified {
 const base=purify(rgba,w,h,options);if(options?.gradient==='auto')detectGradientRegions(base,rgba,w,h);
 return applyColorMerges(base,corrections,w,h,rgba);
}

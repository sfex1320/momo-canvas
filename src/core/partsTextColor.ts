type RGB = [number,number,number];
import type {PosterText,PosterOcrCandidate} from './types';
/** 真实总稿灰色数字清除后剩余比例的上限；仅均匀总稿背景允许判定。 */
export const PART_TEXT_ONLY_RESIDUAL_RATIO=.015;
export const PART_TEXT_ONLY_BACKGROUND_DELTA=28,PART_TEXT_ONLY_INK_DELTA=48;
/** 与黑白衬底 OCR、去字合回共用，Worker 只调用纯像素部分。 */
export const partTextHasTransparency=(data:Uint8ClampedArray)=>data.some((v,i)=>i%4===3&&v<255);
export function compositePartTextPixels(original:Uint8ClampedArray,repaired:Uint8ClampedArray,mask:Uint8ClampedArray) {
  const data=original.slice();for(let k=0;k<data.length;k+=4)if(mask[k])data.set(repaired.subarray(k,k+4),k);return data;
}
type Region = {polygon?: Array<[number,number]>; box: [number,number,number,number]};
// 最大通道差：18容纳±6噪声的邻域差12，保留余量而排除明显抗锯齿混色。
const OPAQUE=200,CORE_DELTA=18,QUANTUM=16,MERGE_DELTA=24;
// 两像素外圈贴近局部底色；少于12个或不足前景15%的核心像素，视为细笔画。
const RING=2,MIN_CORE=12,CORE_SHARE=.15;
const distance=(a:RGB,b:RGB)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
const hex=(c:RGB)=>'#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');
function median(values:number[]) {values.sort((a,b)=>a-b);const n=values.length;return Math.round((values[(n-1)>>1]+values[n>>1])/2);}
const medianColor=(pixels:RGB[]):RGB=>[0,1,2].map(c=>median(pixels.map(p=>p[c]))) as RGB;
function contains(x:number,y:number,region:Region) {
  const p=region.polygon;
  if(!p?.length){const [bx,by,w,h]=region.box;return x>=bx&&x<bx+w&&y>=by&&y<by+h;}
  let inside=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++)if((p[i][1]>y)!==(p[j][1]>y)&&x<(p[j][0]-p[i][0])*(y-p[i][1])/(p[j][1]-p[i][1])+p[i][0])inside=!inside;
  return inside;
}
/** 在裁片中只擦已知字色，不能把 OCR 大框中的底板也当文字抹掉。 */
export function partTextOnlyPixels(data:Uint8ClampedArray,w:number,h:number,texts:PosterText[],background:RGB|'transparent'|null,ignored:PosterOcrCandidate[]=[]) {
  if(!texts.length||!background)return {textOnly:false,residualRatio:1};
  const regions=texts.filter(t=>t.confirmedText.trim()).map(t=>({text:t,box:t.sourceBox,polygon:t.sourcePolygon,color:/^#[a-f\d]{6}$/i.test(t.color)?[0,2,4].map(k=>parseInt(t.color.slice(1+k,3+k),16)) as RGB:null}));
  let residual=0,protectedInk=false;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=(y*w+x)*4,p:RGB=[data[k],data[k+1],data[k+2]];
    if(data[k+3]<16||Array.isArray(background)&&distance(p,background)<=PART_TEXT_ONLY_BACKGROUND_DELTA)continue;
    const protectedPixel=ignored.some(row=>contains(x+.5,y+.5,{box:[0,0,0,0],polygon:row.polygon}));
    if(protectedPixel)protectedInk=true;
    const ink=!protectedPixel&&regions.some(r=>{const [bx,by,bw,bh]=r.box,pad=Math.max(2,Math.round(.12*Math.min(bw,bh)));return x>=bx-pad&&x<bx+bw+pad&&y>=by-pad&&y<by+bh+pad&&r.color&&distance(p,r.color)<=PART_TEXT_ONLY_INK_DELTA;});
    if(!ink)residual++;
  }
  const residualRatio=residual/(w*h);return {textOnly:regions.length>0&&!protectedInk&&residualRatio<PART_TEXT_ONLY_RESIDUAL_RATIO,residualRatio};
}
/** 先量化再合并邻近簇，最终色仍取原像素中位数，不把量化色交给文字层。 */
function clusters(pixels:RGB[]) {
  const bins=new Map<string,RGB[]>();
  for(const p of pixels){const key=p.map(v=>Math.floor(v/QUANTUM)).join(',');const bin=bins.get(key);if(bin)bin.push(p);else bins.set(key,[p]);}
  const groups:Array<{center:RGB;pixels:RGB[]}>=[];
  for(const bin of [...bins.values()].sort((a,b)=>b.length-a.length)){
    const center=medianColor(bin),group=groups.find(g=>distance(g.center,center)<=MERGE_DELTA);
    if(group){for(const p of bin)group.pixels.push(p);}else groups.push({center,pixels:bin});
  }
  return groups.map(g=>({color:medianColor(g.pixels),count:g.pixels.length,pixels:g.pixels})).sort((a,b)=>b.count-a.count);
}
type BackgroundPoint={x:number;y:number;color:RGB};
/** 外围平滑背景用平面拟合；避免仅凭外圈拟合曲面而在框内凭空产生极值。 */
function fitTextBackground(points:BackgroundPoint[],cx:number,cy:number,sx:number,sy:number) {
  const basis=(x:number,y:number)=>[1,(x-cx)/sx,(y-cy)/sy];
  const samples=points.map(p=>({...p,b:basis(p.x,p.y),weight:1}));
  let coefficients:number[][]=[];
  for(let pass=0;pass<4;pass++){
    const matrix=Array.from({length:3},()=>Array(6).fill(0));
    for(const p of samples)for(let i=0;i<3;i++){
      for(let j=0;j<3;j++)matrix[i][j]+=p.weight*p.b[i]*p.b[j];
      for(let k=0;k<3;k++)matrix[i][3+k]+=p.weight*p.b[i]*p.color[k];
    }
    for(let i=0;i<3;i++)matrix[i][i]+=1e-6;
    for(let i=0;i<3;i++){
      let pivot=i;for(let j=i+1;j<3;j++)if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i]))pivot=j;
      [matrix[i],matrix[pivot]]=[matrix[pivot],matrix[i]];const scale=matrix[i][i];
      for(let k=i;k<6;k++)matrix[i][k]/=scale;
      for(let j=0;j<3;j++)if(j!==i){const factor=matrix[j][i];for(let k=i;k<6;k++)matrix[j][k]-=factor*matrix[i][k];}
    }
    coefficients=[0,1,2].map(k=>matrix.map(row=>row[3+k]));
    for(const p of samples){const error=distance(p.color,coefficients.map(c=>c.reduce((sum,v,i)=>sum+v*p.b[i],0)) as RGB);p.weight=1/(1+(error/20)**2);}
  }
  return (x:number,y:number):RGB=>{const b=basis(x,y);return coefficients.map(c=>Math.max(0,Math.min(255,c.reduce((sum,v,i)=>sum+v*b[i],0)))) as RGB;};
}
/** 输入区域使用高清件像素坐标；多边形优先，透明像素始终不参与文字取色。 */
export function sampleTextColor(data:Uint8ClampedArray,w:number,h:number,region:Region): {
  color:string;candidates:Array<{color:string;share:number}>;background:string|'transparent'|null;confidence:number;
} {
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||data.length!==w*h*4||
    !region.box.every(Number.isFinite)||region.box[2]<=0||region.box[3]<=0||
    region.polygon&&(region.polygon.length<3||region.polygon.some(p=>p.length!==2||!p.every(Number.isFinite))))throw Error('文字取色像素或区域无效');
  const points=region.polygon??[[region.box[0],region.box[1]],[region.box[0]+region.box[2],region.box[1]+region.box[3]]];
  const left=Math.max(0,Math.floor(Math.min(...points.map(p=>p[0])))-RING),right=Math.min(w,Math.ceil(Math.max(...points.map(p=>p[0])))+RING);
  const top=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1])))-RING),bottom=Math.min(h,Math.ceil(Math.max(...points.map(p=>p[1])))+RING);
  const all:RGB[]=[],core:RGB[]=[],ring:RGB[]=[],exterior:BackgroundPoint[]=[];let ringCount=0,transparentRing=0;
  const pixel=(x:number,y:number):RGB=>{const k=(y*w+x)*4;return [data[k],data[k+1],data[k+2]];};
  const pad=Math.max(3,Math.min(20,Math.round(Math.min(region.box[2],region.box[3])*.08)));
  const cx=(left+right)/2,cy=(top+bottom)/2,sx=Math.max(1,(right-left)/2),sy=Math.max(1,(bottom-top)/2);
  const stride=Math.max(1,Math.floor(Math.sqrt((right-left)*(bottom-top)/60000)));
  const borderStep=Math.max(1,Math.ceil((right-left+bottom-top)/500));
  for(let y=Math.max(0,top-pad);y<Math.min(h,bottom+pad);y+=borderStep)for(let x=Math.max(0,left-pad);x<Math.min(w,right+pad);x+=borderStep){
    if(x>=left&&x<right&&y>=top&&y<bottom||data[(y*w+x)*4+3]<OPAQUE||contains(x+.5,y+.5,region))continue;
    exterior.push({x,y,color:pixel(x,y)});
  }
  const model=exterior.length>=12?fitTextBackground(exterior,cx,cy,sx,sy):null;
  const contrasts=new Map<RGB,number>();
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const k=(y*w+x)*4,inside=contains(x+.5,y+.5,region);
    if(!inside){let near=false;for(let dy=-RING;dy<=RING&&!near;dy++)for(let dx=-RING;dx<=RING;dx++)if(contains(x+dx+.5,y+dy+.5,region)){near=true;break;}
      if(near){ringCount++;if(data[k+3]<OPAQUE)transparentRing++;else ring.push(pixel(x,y));}continue;
    }
    if(data[k+3]<OPAQUE||(x-left)%stride||(y-top)%stride)continue;
    const p=pixel(x,y);all.push(p);if(model)contrasts.set(p,distance(p,model(x,y)));let stable=true;
    for(let dy=-1;dy<=1&&stable;dy++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;
      if(nx<0||nx>=w||ny<0||ny>=h||data[(ny*w+nx)*4+3]<OPAQUE||distance(p,pixel(nx,ny))>CORE_DELTA){stable=false;break;}
    }
    if(stable)core.push(p);
  }
  const transparent=ringCount>0&&transparentRing/ringCount>.5,bg=ring.length?medianColor(ring):null;
  const background=transparent?'transparent':bg?hex(bg):null;
  const foreground=(p:RGB)=>transparent||!bg||(contrasts.get(p)??distance(p,bg))>=CORE_DELTA;
  const allForeground=all.filter(foreground),coreForeground=core.filter(foreground);
  const fallback=coreForeground.length<Math.max(MIN_CORE,allForeground.length*CORE_SHARE);
  const source=fallback?allForeground:coreForeground,total=source.length;
  const ranked=clusters(source).map(c=>{
    const ordered=c.pixels.map(p=>({p,contrast:contrasts.get(p)??(bg?distance(p,bg):255)})).sort((a,b)=>b.contrast-a.contrast);
    // 高反差分位保留小字最实的墨迹，不将抗锯齿中间色当字色。
    const best=ordered.slice(0,Math.max(1,Math.ceil(ordered.length*.2))),contrast=best.reduce((sum,p)=>sum+p.contrast,0)/Math.max(1,best.length);
    // 面积只作对数支持，避免瓶身反光等大片背景压过较少的高反差笔画。
    return {...c,color:transparent||!fallback?c.color:medianColor(best.map(p=>p.p)),score:contrast*contrast*Math.log2(1+c.count)};
  });
  if(!transparent)ranked.sort((a,b)=>b.score-a.score||b.count-a.count);
  const candidates=ranked.slice(0,4).map(c=>({color:hex(c.color),share:c.count/total}));
  const confidence=total?Math.min(fallback?.45:.95,(fallback?.25:.65)+(ranked[0].count/total)*.2):0;
  return {color:candidates[0]?.color??'#181818',candidates,background,confidence};
}

export {fitTextBackground};

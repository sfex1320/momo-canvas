type RGB = [number,number,number];
/** 与黑白衬底 OCR、去字合回共用，Worker 只调用纯像素部分。 */
export const partTextHasTransparency=(data:Uint8ClampedArray)=>data.some((v,i)=>i%4===3&&v<255);
export function compositePartTextPixels(original:Uint8ClampedArray,repaired:Uint8ClampedArray,mask:Uint8ClampedArray) {
  const data=original.slice();for(let k=0;k<data.length;k+=4)if(mask[k])data.set(repaired.subarray(k,k+4),k);return data;
}
type Region = {polygon?: Array<[number,number]>; box: [number,number,number,number]};
// 最大通道差：18容纳±6噪声的邻域差12，保留余量而排除明显抗锯齿混色。
const OPAQUE=200,CORE_DELTA=18,QUANTUM=16,MERGE_DELTA=24,BACKGROUND_DELTA=36;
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
/** 先量化再合并邻近簇，最终色仍取原像素中位数，不把量化色交给文字层。 */
function clusters(pixels:RGB[]) {
  const bins=new Map<string,RGB[]>();
  for(const p of pixels){const key=p.map(v=>Math.floor(v/QUANTUM)).join(',');const bin=bins.get(key);if(bin)bin.push(p);else bins.set(key,[p]);}
  const groups:Array<{center:RGB;pixels:RGB[]}>=[];
  for(const bin of [...bins.values()].sort((a,b)=>b.length-a.length)){
    const center=medianColor(bin),group=groups.find(g=>distance(g.center,center)<=MERGE_DELTA);
    if(group){for(const p of bin)group.pixels.push(p);}else groups.push({center,pixels:bin});
  }
  return groups.map(g=>({color:medianColor(g.pixels),count:g.pixels.length})).sort((a,b)=>b.count-a.count);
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
  const all:RGB[]=[],core:RGB[]=[],ring:RGB[]=[];let ringCount=0,transparentRing=0;
  const pixel=(x:number,y:number):RGB=>{const k=(y*w+x)*4;return [data[k],data[k+1],data[k+2]];};
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const k=(y*w+x)*4,inside=contains(x+.5,y+.5,region);
    if(!inside){let near=false;for(let dy=-RING;dy<=RING&&!near;dy++)for(let dx=-RING;dx<=RING;dx++)if(contains(x+dx+.5,y+dy+.5,region)){near=true;break;}
      if(near){ringCount++;if(data[k+3]<OPAQUE)transparentRing++;else ring.push(pixel(x,y));}continue;
    }
    if(data[k+3]<OPAQUE)continue;
    const p=pixel(x,y);all.push(p);let stable=true;
    for(let dy=-1;dy<=1&&stable;dy++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;
      if(nx<0||nx>=w||ny<0||ny>=h||data[(ny*w+nx)*4+3]<OPAQUE||distance(p,pixel(nx,ny))>CORE_DELTA){stable=false;break;}
    }
    if(stable)core.push(p);
  }
  const transparent=ringCount>0&&transparentRing/ringCount>.5,bg=ring.length?medianColor(ring):null;
  const background=transparent?'transparent':bg?hex(bg):null;
  // 渐变底色用外圈中的局部色簇补充中位色，避免将渐变两端误当作文字。
  const palette=!transparent?clusters(ring).map(c=>c.color):[];
  const foreground=(p:RGB)=>transparent||!bg||distance(p,bg)>BACKGROUND_DELTA&&!palette.some(c=>distance(p,c)<=MERGE_DELTA);
  const allForeground=all.filter(foreground),coreForeground=core.filter(foreground);
  const fallback=coreForeground.length<Math.max(MIN_CORE,allForeground.length*CORE_SHARE);
  const source=fallback?allForeground:coreForeground,ranked=clusters(source),total=source.length;
  const candidates=ranked.slice(0,4).map(c=>({color:hex(c.color),share:c.count/total}));
  const confidence=total?Math.min(fallback?.45:.95,(fallback?.25:.65)+(ranked[0].count/total)*.2):0;
  return {color:candidates[0]?.color??'#181818',candidates,background,confidence};
}

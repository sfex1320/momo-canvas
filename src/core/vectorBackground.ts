/** 直接调整已有 SVG 背景；拟合与 SVG 色场沿用位图背景修复的纯核心。 */
import { backgroundModelToSvg, fitBackground, renderBackground, validateBackgroundModel, type BackgroundKind, type BackgroundModel } from './backgroundFit';
import { sanitizeSvg } from './sanitizeSvg';
import { rgbToLab } from './vectorRebuild/structured/raster';

export type VectorBackgroundPixels = { data: Uint8ClampedArray; width: number; height: number };
export type VectorBackgroundObject = {
  key: string; label: string; color: string; area: number;
  bounds: { x: number; y: number; width: number; height: number }; suggested: boolean;
};
export type VectorBackgroundInspection = {
  svg: string; width: number; height: number; viewBox: [number, number, number, number];
  objects: VectorBackgroundObject[]; suggestedKeys: string[]; warnings: string[];
};
export type VectorBackgroundComparison = {
  pixels: number; changedPixels: number; maxDifference: number; meanDifference: number;
  /** 不透明前景容差 2 级；抗锯齿另允许未覆盖的底色贡献。 */
  tolerance: number;
};
export type VectorBackgroundResult = {
  svg: string; width: number; height: number; model: BackgroundModel;
  summary: string; warning?: string; mergedObjects: number; comparison: VectorBackgroundComparison; backgroundObjectId: string;
};
type Span = { start: number; end: number; openEnd: number };
type Drawing = { svg: string; root: SVGSVGElement; width: number; height: number; viewBox: [number,number,number,number]; leaves: Element[]; spans: Map<Element,Span>; opening: number };
const geometry = new Set(['path','rect','circle','ellipse','polygon','polyline','line','text','image','use']);
const definitions = new Set(['defs','symbol','clipPath','mask','pattern','marker']);
const NS = 'http://www.w3.org/2000/svg';
const serialize = (root: Element) => new XMLSerializer().serializeToString(root);
const hex = (rgb: number[]) => '#' + rgb.map(value => Math.max(0,Math.min(255,Math.round(value))).toString(16).padStart(2,'0')).join('').toUpperCase();
const rgb = (color: string) => [1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
const check = (signal?: AbortSignal) => signal?.throwIfAborted();

function parse(svg: string): Drawing {
  if (typeof DOMParser === 'undefined') throw Error('矢量背景调整需要浏览器 SVG 解析能力');
  if (typeof svg !== 'string' || svg.length > 8 * 1024 * 1024) throw Error('矢量稿为空或超过 8MB，请精简后再调整背景');
  svg = sanitizeSvg(svg);
  const doc = new DOMParser().parseFromString(svg,'image/svg+xml'), root = doc.documentElement as unknown as SVGSVGElement;
  if (doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== NS) throw Error('矢量稿格式无法解析，请先检查 SVG');
  if (doc.querySelector('style') || [...doc.querySelectorAll('*')].some(element => element.hasAttribute('filter') || /(?:filter|mix-blend-mode|isolation)\s*:/i.test(element.getAttribute('style') ?? '')))
    throw Error('此 SVG 含样式表、滤镜或混合效果，不能安全替换背景；请先在矢量软件中展开效果');
  const values = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const length = (name: string) => { const value=root.getAttribute(name); return value && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim()) ? Number(value.replace(/px$/,'')) : undefined; };
  const width = Math.round(length('width') ?? values?.[2] ?? 0), height = Math.round(length('height') ?? values?.[3] ?? 0);
  const viewBox: [number,number,number,number] = values?.length === 4 ? values as [number,number,number,number] : [0,0,width,height];
  if (viewBox.some(v=>!Number.isFinite(v)) || viewBox[2]<=0 || viewBox[3]<=0 || width<1 || height<1) throw Error('矢量稿缺少有效画板尺寸或 viewBox');
  if (width * height > 16_777_216 || Math.max(width,height)>16_384) throw Error('背景调整须按原尺寸核对前景，当前浏览器上限为 1600 万像素、单边 16384；请缩小画板后再试');
  if (Math.abs(width/height/(viewBox[2]/viewBox[3])-1)>.005) throw Error('画板尺寸与 viewBox 比例不一致，无法准确对齐源位图；请先统一画板比例');
  const all = [root as Element,...root.querySelectorAll('*')], spans = new Map<Element,Span>(), stack: Element[] = [];
  const ids=all.map(element=>element.getAttribute('id')).filter((id):id is string=>!!id);
  if(new Set(ids).size!==ids.length)throw Error('矢量稿已有重复的对象标识，请先在矢量软件中修正重复 ID');
  let index=0, opening=0;
  for (const match of svg.matchAll(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    const tag=match[0]; if (/^<\//.test(tag)) { const element=stack.pop(); if(element) spans.get(element)!.end=match.index!+tag.length; }
    else if (/^<[A-Za-z]/.test(tag)) { const element=all[index++]; if(!element)throw Error('矢量稿结构不完整'); const end=match.index!+tag.length; spans.set(element,{start:match.index!,end,openEnd:end}); if(element===root)opening=end; if(!/\/\s*>$/.test(tag))stack.push(element); }
  }
  const leaves = all.filter(element => geometry.has(element.localName) && ![...ancestors(element)].some(parent=>definitions.has(parent.localName)||parent.localName==='text'));
  if (leaves.length>4095) throw Error('当前矢量稿超过 4095 个绘制对象，请先合并不需要独立编辑的对象');
  if (!leaves.length) throw Error('当前矢量稿没有可调整的绘制对象');
  return { svg,root,width,height,viewBox,leaves,spans,opening };
}
function* ancestors(element: Element): Generator<Element> { let parent=element.parentElement; while(parent){yield parent;parent=parent.parentElement;} }
function paint(element: Element, name: string, fallback: string): string {
  for (const current of [element,...ancestors(element)]) {
    const inline=current.getAttribute('style')?.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;!]+)`,'i'))?.[1]?.trim();
    const value=inline ?? current.getAttribute(name); if(value && value!=='inherit')return value;
  }
  return fallback;
}
function plainColor(value: string): string | undefined {
  if (/^#[\da-f]{6}$/i.test(value)) return value.toUpperCase();
  if (/^#[\da-f]{3}$/i.test(value)) return '#'+value.slice(1).split('').map(c=>c+c).join('').toUpperCase();
  if (/^url\(|^none$|^currentColor$/i.test(value))return;
  if(typeof CSS!=='undefined'&&!CSS.supports('color',value))return;
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;ctx.fillStyle='#010203';ctx.fillStyle=value;
  if(typeof ctx.fillStyle==='string'&&/^#[\da-f]{6}$/i.test(ctx.fillStyle))return ctx.fillStyle.toUpperCase();
  return;
}
/** 每个对象独占 12 位编号；只统计不透明且精确命中的内区，抗锯齿混色不计面积。 */
function code(index: number): string { return hex([8+((index>>8)&15)*16,8+((index>>4)&15)*16,8+(index&15)*16]); }
function key(index: number): string { return `object-${index+1}`; }
function select(drawing: Drawing, selectedKeys: string[]): Set<number> {
  if (!Array.isArray(selectedKeys) || !selectedKeys.length) throw Error('请先点选或框选要替换的背景对象');
  const selected=new Set<number>();for(const value of selectedKeys){const index=drawing.leaves.findIndex((_,i)=>key(i)===value);if(index<0)throw Error('背景选择已过期，请重新选择当前矢量稿中的对象');selected.add(index);}
  for(const index of selected){const id=drawing.leaves[index].getAttribute('id');if(id && [...drawing.root.querySelectorAll('*')].some(element=>[...element.attributes].some(attr=>attr.value===`#${id}`||[...attr.value.matchAll(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g)].some(match=>match[1]===id)))) throw Error('所选对象还被其他图形引用，不能直接删除；请先在矢量软件中展开引用');}
  return selected;
}
function subset(drawing: Drawing, selected: Set<number>, keepSelected: boolean, mask=false): string {
  const root=drawing.root.cloneNode(true) as SVGSVGElement;
  const leaves=[root as Element,...root.querySelectorAll('*')].filter(element=>geometry.has(element.localName)&&![...ancestors(element)].some(parent=>definitions.has(parent.localName)||parent.localName==='text'));
  leaves.forEach((element,index)=>{if(selected.has(index)!==keepSelected)element.remove();else if(mask){const fill=paint(element,'fill','#000000'),stroke=paint(element,'stroke','none');(element as SVGElement).style.setProperty('fill',fill==='none'?'none':'#FFFFFF','important');(element as SVGElement).style.setProperty('stroke',stroke==='none'?'none':'#FFFFFF','important');}});
  return serialize(root);
}
async function raster(svg: string, width: number, height: number, signal?: AbortSignal): Promise<Uint8ClampedArray> {
  check(signal);const documentSvg=new DOMParser().parseFromString(svg,'image/svg+xml');documentSvg.documentElement.setAttribute('width',String(width));documentSvg.documentElement.setAttribute('height',String(height));
  const url=URL.createObjectURL(new Blob([serialize(documentSvg.documentElement)],{type:'image/svg+xml'}));
  const image=new Image();image.decoding='async';let abort:(()=>void)|undefined;
  try {const pending=new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('SVG 浏览器栅格化失败，请检查矢量稿'));abort=()=>reject(signal?.reason ?? new DOMException('已取消','AbortError'));signal?.addEventListener('abort',abort,{once:true});});image.src=url;await pending;check(signal);const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('无法建立矢量背景检查画布');ctx.drawImage(image,0,0,width,height);return ctx.getImageData(0,0,width,height).data;}finally{if(abort)signal?.removeEventListener('abort',abort);image.onload=null;image.onerror=null;URL.revokeObjectURL(url);}
}

export async function inspectVectorBackground(svg: string, options: {signal?:AbortSignal} = {}): Promise<VectorBackgroundInspection> {
  const drawing=parse(svg),{width,height,viewBox}=drawing;
  const scale=Math.min(1,512/Math.max(width,height)),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const root=drawing.root.cloneNode(true) as SVGSVGElement;
  const leaves=[root as Element,...root.querySelectorAll('*')].filter(element=>geometry.has(element.localName)&&![...ancestors(element)].some(parent=>definitions.has(parent.localName)||parent.localName==='text'));
  const byCode=new Map<number,number>();
  leaves.forEach((element,index)=>{const fill=paint(element,'fill','#000000'),stroke=paint(element,'stroke','none'),color=code(index);byCode.set(parseInt(color.slice(1),16),index);const style=(element as SVGElement).style;style.setProperty('fill',fill==='none'?'none':color,'important');style.setProperty('stroke',stroke==='none'?'none':color,'important');style.setProperty('fill-opacity','1','important');style.setProperty('stroke-opacity','1','important');style.setProperty('opacity','1','important');});
  for(const element of [root,...root.querySelectorAll('g')])(element as SVGElement).style.setProperty('opacity','1','important');
  const ids=await raster(serialize(root),w,h,options.signal), original=await raster(drawing.svg,w,h,options.signal);
  const stats=leaves.map(()=>({area:0,x0:w,y0:h,x1:0,y1:0,edge:false,sum:[0,0,0]}));
  for(let p=0;p<w*h;p++){const i=p*4;if(ids[i+3]<250)continue;const index=byCode.get(ids[i]*65536+ids[i+1]*256+ids[i+2]);if(index===undefined)continue;const s=stats[index],x=p%w,y=Math.floor(p/w);s.area++;s.x0=Math.min(s.x0,x);s.y0=Math.min(s.y0,y);s.x1=Math.max(s.x1,x+1);s.y1=Math.max(s.y1,y+1);s.edge ||= x<=1||y<=1||x>=w-2||y>=h-2;for(let c=0;c<3;c++)s.sum[c]+=original[i+c];}
  const objects:VectorBackgroundObject[]=stats.map((s,index)=>({key:key(index),label:drawing.leaves[index].getAttribute('id')||`${drawing.leaves[index].localName} ${index+1}`,color:plainColor(paint(drawing.leaves[index],'fill','#000000'))??hex(s.sum.map(v=>v/Math.max(1,s.area))),area:s.area/(w*h)*width*height,bounds:{x:viewBox[0]+(s.area?s.x0:0)/w*viewBox[2],y:viewBox[1]+(s.area?s.y0:0)/h*viewBox[3],width:s.area?(s.x1-s.x0)/w*viewBox[2]:0,height:s.area?(s.y1-s.y0)/h*viewBox[3]:0},suggested:false}));
  const opaque=(element:Element)=>[element,...ancestors(element)].every(current=>Number(paint(current,'opacity','1'))>=.999)&&Number(paint(element,'fill-opacity','1'))>=.999;
  const candidates=objects.map((object,index)=>({object,index,lab:rgbToLab(rgb(object.color))})).filter(row=>stats[row.index].edge&&stats[row.index].area/(w*h)>=.001&&opaque(drawing.leaves[row.index]));
  const seed=[...candidates].sort((a,b)=>b.object.area-a.object.area)[0],suggested=new Set<number>();
  if(seed){suggested.add(seed.index);let progress=true;while(progress){progress=false;for(const row of candidates)if(!suggested.has(row.index)&&candidates.some(other=>suggested.has(other.index)&&Math.hypot(...row.lab.map((v,c)=>v-other.lab[c]))<=18)){suggested.add(row.index);progress=true;}}}
  objects.forEach((object,index)=>object.suggested=suggested.has(index));
  return {svg:drawing.svg,width,height,viewBox,objects,suggestedKeys:objects.filter(o=>o.suggested).map(o=>o.key),warnings:['自动建议按贴边、面积和颜色相近筛选；请确认未选中前景。替换将铺满当前画板。']};
}

export async function fitVectorBackground(svg: string, options: {selectedKeys:string[];kind?:BackgroundKind|'auto';source?:VectorBackgroundPixels;signal?:AbortSignal}): Promise<{model:BackgroundModel;warning?:string}> {
  const drawing=parse(svg),selected=select(drawing,options.selectedKeys);check(options.signal);
  if(!options.source&&options.kind==='solid'){
    const info=await inspectVectorBackground(svg,options),objects=info.objects.filter((_,index)=>selected.has(index)),total=objects.reduce((sum,o)=>sum+o.area,0);
    if(!total)throw Error('所选背景没有可见面积，请重新选择');
    const color=hex([0,1,2].map(channel=>objects.reduce((sum,o)=>sum+rgb(o.color)[channel]*o.area,0)/total));
    return {model:{kind:'solid',space:'linear-srgb',stops:[{position:0,color}]},warning:'没有对应源位图，纯色取所选对象填色的可见面积加权平均。'};
  }
  const source=options.source ?? {data:await raster(drawing.svg,drawing.width,drawing.height,options.signal),width:drawing.width,height:drawing.height};
  if(!(source.data instanceof Uint8ClampedArray)||!Number.isSafeInteger(source.width)||!Number.isSafeInteger(source.height)||source.width<1||source.height<1||source.width*source.height>16_777_216||Math.max(source.width,source.height)>16_384||source.data.length!==source.width*source.height*4)throw Error('对应源位图的像素或尺寸不完整，或超过 1600 万像素、单边 16384');
  if(Math.abs(source.width/source.height/(drawing.width/drawing.height)-1)>.01)throw Error('源位图与矢量画板比例不同，无法对齐拟合；请选择对应的原始位图');
  const background=await raster(subset(drawing,selected,true,true),source.width,source.height,options.signal),foreground=await raster(subset(drawing,selected,false,true),source.width,source.height,options.signal),weights=new Float32Array(source.width*source.height);
  for(let p=0;p<weights.length;p++)weights[p]=background[p*4+3]/255*(1-foreground[p*4+3]/255)*source.data[p*4+3]/255;
  check(options.signal);const {model}=fitBackground(source.data,source.width,source.height,{kind:options.kind??'auto',weights});check(options.signal);
  return {model,...(!options.source?{warning:'没有对应源位图，渐变仅根据现有矢量背景拟合，请检查预览。'}:{})};
}

function approximate(model: BackgroundModel): {model:BackgroundModel;warning?:string} {
  validateBackgroundModel(model);if(model.kind!=='smooth')return {model};
  const width=96,height=96,pixels=renderBackground(model,width,height,{dither:false});
  const choices=(['linear','radial'] as const).map(kind=>fitBackground(pixels,width,height,{kind}).model);
  const error=(candidate:BackgroundModel)=>{const rendered=renderBackground(candidate,width,height,{dither:false});let sum=0;for(let i=0;i<pixels.length;i+=4)for(let c=0;c<3;c++)sum+=(pixels[i+c]-rendered[i+c])**2;return sum;};
  const nearest=choices.sort((a,b)=>error(a)-error(b))[0];
  return {model:nearest,warning:`柔光曲面无法等价为单个 SVG 渐变，已使用最接近的${nearest.kind==='linear'?'线性':'径向'}渐变近似；请检查预览。`};
}
export async function replaceVectorBackground(svg: string, options: {selectedKeys:string[];model:BackgroundModel;signal?:AbortSignal}): Promise<VectorBackgroundResult> {
  const drawing=parse(svg),selected=select(drawing,options.selectedKeys),converted=approximate(options.model),model=converted.model;check(options.signal);
  const usedIds=new Set([drawing.root,...drawing.root.querySelectorAll('[id]')].map(element=>element.id));
  const unique=(base:string)=>{let value=base,suffix=1;while(usedIds.has(value))value=`${base}-${suffix++}`;usedIds.add(value);return value;};
  const id=unique('momo-background'),backgroundObjectId=unique('momo-background-object');
  const definition=model.kind==='solid'?'':`<defs>${backgroundModelToSvg(model,id)}</defs>`;
  const [x,y,width,height]=drawing.viewBox;
  const replacement=`${definition}<rect id="${backgroundObjectId}" x="${x}" y="${y}" width="${width}" height="${height}" fill="${model.kind==='solid'?model.stops[0].color:`url(#${id})`}"/>`;
  const ranges=[...selected].map(index=>drawing.spans.get(drawing.leaves[index])!).sort((a,b)=>b.start-a.start);
  let output=drawing.svg;for(const span of ranges)output=output.slice(0,span.start)+output.slice(span.end);
  output=sanitizeSvg(output.slice(0,drawing.opening)+replacement+output.slice(drawing.opening));
  const before=await raster(drawing.svg,drawing.width,drawing.height,options.signal),after=await raster(output,drawing.width,drawing.height,options.signal),foreground=await raster(subset(drawing,selected,false,true),drawing.width,drawing.height,options.signal);
  const comparison:VectorBackgroundComparison={pixels:0,changedPixels:0,maxDifference:0,meanDifference:0,tolerance:2};let sum=0;
  for(let i=0;i<before.length;i+=4){const alpha=foreground[i+3];if(!alpha)continue;comparison.pixels++;let difference=0;for(let c=0;c<4;c++){const delta=Math.abs(before[i+c]-after[i+c]);difference=Math.max(difference,delta);sum+=delta;}comparison.maxDifference=Math.max(comparison.maxDifference,difference);if(difference>comparison.tolerance+255-alpha)comparison.changedPixels++;}
  comparison.meanDifference=sum/Math.max(1,comparison.pixels*4);
  const warnings=[converted.warning,comparison.changedPixels?`前景覆盖范围内有 ${comparison.changedPixels} 个像素超过抗锯齿容差，原背景可能遮住了前景；请检查，必要时撤销或恢复原候选。`:undefined].filter(Boolean);
  return {svg:output,width:drawing.width,height:drawing.height,model,summary:`背景：${model.kind==='solid'?`纯色 ${model.stops[0].color.toUpperCase()}`:`${model.kind==='linear'?'线性':'径向'}渐变 ${model.stops.length} 段`} · 合并 ${selected.size} 个对象`,...(warnings.length?{warning:warnings.join('\n')} : {}),mergedObjects:selected.size,comparison,backgroundObjectId};
}

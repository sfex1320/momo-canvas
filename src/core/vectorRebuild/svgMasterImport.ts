/** 本地 SVG 子集薄适配：预检只认词法/参数数目，几何只由已安装的 SVGLoader 生成。 */
import { Color, SRGBColorSpace, type Curve, type Vector2 } from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import type { VectorProjectiveRedrawObject, VectorRedrawCurve, VectorRedrawPoint } from "../types";
import { sha256Hex } from "./hash";
import { hashMasterGeometry, MASTER_GEOMETRY_DOMAIN, newUnknownSurface } from "./referenceRedrawEditor";
export const SVG_MASTER_ADAPTER_VERSION = `svgloader-three-0.185.1/momo-v1;geometry=${MASTER_GEOMETRY_DOMAIN}`;
const MAX_BYTES=1048576,MAX_ELEMENTS=512,MAX_TOKENS=100000,MAX_SEGMENTS=8192;
const NUM="[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const numberRE=new RegExp(NUM,'g'),scalarRE=new RegExp(`^(${NUM})(px)?$`);
const geom=new Set(["path","rect","line","polyline","polygon"]);
const presentation=new Set(["fill","stroke","fill-rule","fill-opacity","stroke-opacity","opacity","stroke-width","stroke-linecap","stroke-linejoin","stroke-miterlimit"]);
const specific:Record<string,string[]>={svg:["xmlns","viewBox","width","height","version"],g:[],path:["d"],rect:["x","y","width","height","rx","ry"],line:["x1","y1","x2","y2"],polyline:["points"],polygon:["points"],title:[],desc:[]};
function numeric(value:string,unit=false):number{
  const m=(unit?scalarRE:new RegExp(`^(${NUM})$`)).exec(value.trim());
  if(!m||!Number.isFinite(Number(m[1]))||Math.abs(Number(m[1]))>1e7)throw Error("SVG数值/单位无效或超限，只支持无单位/px");return Number(m[1]);
}
function numbers(value:string):number[]{
  const tokens=value.match(numberRE)??[];
  if(!tokens.length||tokens.length>MAX_TOKENS||/^\s*,|,\s*$|,\s*,/.test(value)||value.replace(numberRE,"").replace(/[\s,]/g,""))throw Error("SVG数值列表存在未消费字符或超限");
  return tokens.map(v=>numeric(v));
}
/** 不计算路径坐标；只拒绝 loader 可能容忍的残缺命令/未消费垃圾。 */
function precheckPath(d:string):number{
  const tokenRE=new RegExp(`${NUM}|[a-zA-Z]`,'g'),tokens=d.match(tokenRE)??[];
  if(!tokens.length||tokens.length>MAX_TOKENS||/^\s*,|,\s*$|,\s*,|[a-df-z]\s*,|,\s*[a-df-z]/i.test(d)||d.replace(tokenRE,"").replace(/[\s,]/g,""))throw Error("SVG路径存在未消费字符或超限");
  if(!/^[Mm]$/.test(tokens[0]!))throw Error("SVG路径必须以M开始");
  const arity:Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,Z:0};
  let index=0,closed=false,segments=0;
  while(index<tokens.length){
    const command=tokens[index++],upper=command.toUpperCase();
    if(!(upper in arity))throw Error(upper==='A'?"A圆弧尚未接入精确投影母版，请使用明确的普通三次母版":"SVG路径命令不支持");
    if(closed&&upper!=="M")throw Error("Z后须显式以M开始新子路径");
    closed=upper==='Z';let count=0;
    while(index<tokens.length&&!/^[a-zA-Z]$/.test(tokens[index])){numeric(tokens[index++]);count++;}
    if(arity[upper]===0?count!==0:count===0||count%arity[upper]!==0)throw Error("SVG路径命令参数残缺或多余");
    segments+=upper==='Z'?1:count/arity[upper]-(upper==='M'?1:0);
    if(segments>MAX_SEGMENTS)throw Error("SVG路径曲线预算超限");
  }
  return segments;
}
function precheckTransform(value:string):void{
  const re=/([a-zA-Z]+)\s*\(([^()]*)\)/g;let end=0,count=0;
  for(const m of value.matchAll(re)){
    if(value.slice(end,m.index).replace(/[\s,]/g,"")||++count>32)throw Error("transform语法或预算无效");
    const n=numbers(m[2]),valid:Record<string,number[]>={matrix:[6],translate:[1,2],scale:[1,2],rotate:[1,3],skewX:[1],skewY:[1]};
    if(!valid[m[1]]?.includes(n.length))throw Error("只支持有限二维SVG transform");end=m.index!+m[0].length;
  }
  if(!count||value.slice(end).trim())throw Error("transform包含未消费字符");
}
function styleValue(name:string,value:string,node:Element):void{
  if(value.length>128||/[;&<>\\]|url\s*\(|var\s*\(|expression/i.test(value))throw Error("SVG样式包含不支持或外部内容");
  if(name==='fill'||name==='stroke'){
    if(value!=="none"&&!/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value)&&!Object.prototype.hasOwnProperty.call(Color.NAMES,value.toLowerCase()))throw Error("母版颜色仅支持none、RGB十六进制或标准命名色");
  }else if(["fill-opacity","stroke-opacity","opacity"].includes(name)){
    const n=numeric(value);if(n<0||n>1)throw Error("透明度须位于0..1");
    if(name==='opacity'&&!geom.has(node.localName)&&n!==1)throw Error("组/root透明合成尚未支持，请提供独立规范母版");
  }else if(name==='stroke-width'){if(numeric(value,true)<0)throw Error("线宽不能为负");}
  else if(name==='stroke-miterlimit'){const n=numeric(value);if(n<1||n>64)throw Error("miterLimit须为1..64");}
  else if(name==='fill-rule'){if(!['evenodd','nonzero'].includes(value))throw Error("fill-rule不支持");}
  else if(name==='stroke-linecap'){if(!['butt','round','square'].includes(value))throw Error("linecap不支持");}
  else if(name==='stroke-linejoin'){if(!['miter','round','bevel'].includes(value))throw Error("linejoin不支持");}
}
function preflight(text:string):{xml:Document;elements:Element[];viewBox:[number,number,number,number]}{
  if(/<\?|<!DOCTYPE|<!ENTITY|&/i.test(text))throw Error("SVG禁止DTD、处理指令和实体");
  if((text.match(/</g)??[]).length>MAX_ELEMENTS*3)throw Error("SVG元素超出预算");
  const xml=new DOMParser().parseFromString(text,"image/svg+xml");
  if(xml.querySelector('parsererror')||xml.documentElement.localName!=='svg')throw Error("SVG XML不是有效根文档");
  const elements=[xml.documentElement,...Array.from(xml.documentElement.querySelectorAll('*'))];
  if(elements.length>MAX_ELEMENTS)throw Error("SVG元素超出预算");
  const ids=new Set<string>();let shapes=0,segments=0;
  for(const node of elements){
    const tag=node.localName;
    if(node.tagName!==tag||node.namespaceURI!=="http://www.w3.org/2000/svg"||!(tag in specific)||tag==='svg'&&node!==xml.documentElement)throw Error(`不支持SVG元素${tag}（圆/圆角/A、文字、引用、裁切与外部资源均未接入）`);
    const parent=node.parentElement;
    if(parent&&!['svg','g'].includes(parent.localName)&&!(geom.has(parent.localName)&&['title','desc'].includes(tag)))throw Error("SVG父子结构无效：图元内只允许title/desc文本元数据");
    if(geom.has(tag)&&++shapes>16)throw Error("SVG最多16个独立几何元素");
    if(node.attributes.length>24)throw Error("SVG属性超出预算");
    if(node.id){if(node.id.length>128||ids.has(node.id))throw Error("SVG ID重复或超限");ids.add(node.id);}
    for(const attr of Array.from(node.attributes)){
      const name=attr.name,value=attr.value.trim();
      if(name==='id')continue;
      if(name==='style'){
        const declarations=value.split(';').filter(v=>v.trim());const seen=new Set<string>();
        for(const decl of declarations){const m=/^\s*([a-z-]+)\s*:\s*([^:]+)\s*$/.exec(decl);if(!m||!presentation.has(m[1])||seen.has(m[1]))throw Error("不支持style声明或重复属性");seen.add(m[1]);styleValue(m[1],m[2].trim(),node);}continue;
      }
      if(presentation.has(name)){styleValue(name,value,node);continue;}
      if(name==='transform'){precheckTransform(value);continue;}
      if(!specific[tag].includes(name))throw Error(`不支持SVG属性${name}，拒绝静默遗漏`);
      if(name==='xmlns'){if(value!=="http://www.w3.org/2000/svg")throw Error("SVG namespace无效");}
      else if(name==='version'){if(!['1.0','1.1','2.0'].includes(value))throw Error("SVG版本无效");}
      else if(name==='d')segments+=precheckPath(value);
      else if(name==='points'){const v=numbers(value);if(v.length%2||v.length<(tag==='polygon'?6:4))throw Error("SVG顶点列表无效");
        segments+=v.length/2-1+(tag==='polygon'?1:0);
        // loader的polygon/polyline仅可靠消费成对分隔坐标；规范词法后仍由它构建几何。
        node.setAttribute(name,v.join(' '));}
      else if(name==='viewBox'){const v=numbers(value);if(v.length!==4||v[2]<=0||v[3]<=0)throw Error("viewBox无效");}
      else{const n=numeric(value,true);if(['width','height'].includes(name)&&n<=0)throw Error("SVG尺寸须为正");if(['rx','ry'].includes(name)&&n!==0)throw Error("圆角rect尚未接入精确投影母版");}
    }
    segments+=tag==='rect'?4:tag==='line'?1:0;if(segments>MAX_SEGMENTS)throw Error("SVG全局曲线预算超限，未调用loader");
    if(tag==='path'&&!node.hasAttribute('d')||['polygon','polyline'].includes(tag)&&!node.hasAttribute('points')||tag==='rect'&&(!node.hasAttribute('width')||!node.hasAttribute('height')))throw Error("SVG缺少几何参数");
    for(const child of Array.from(node.childNodes)){if(child.nodeType===3&&child.textContent?.trim()&&!['title','desc'].includes(tag))throw Error("SVG存在不支持的文本");if(['title','desc'].includes(tag)&&child.nodeType===1)throw Error("SVG元数据不能包含元素");}
  }
  if(!shapes)throw Error("SVG没有可导入几何");
  const root=xml.documentElement;
  const viewBox=(root.hasAttribute('viewBox')?numbers(root.getAttribute('viewBox')!):[0,0,numeric(root.getAttribute('width')??'',true),numeric(root.getAttribute('height')??'',true)]) as [number,number,number,number];
  if(viewBox[2]<=0||viewBox[3]<=0)throw Error("SVG需明确viewBox或正尺寸");
  return {xml,elements:elements.filter(e=>geom.has(e.localName)),viewBox};
}
const p=(v:Vector2):VectorRedrawPoint=>{if(!Number.isFinite(v.x)||!Number.isFinite(v.y)||Math.abs(v.x)>1e7||Math.abs(v.y)>1e7)throw Error("烘焙后几何数值超限");return[v.x||0,v.y||0];};
const line=(a:VectorRedrawPoint,b:VectorRedrawPoint):VectorRedrawCurve=>[a,[a[0]+(b[0]-a[0])/3,a[1]+(b[1]-a[1])/3],[a[0]+2*(b[0]-a[0])/3,a[1]+2*(b[1]-a[1])/3],b];
function cubic(curve:Curve<Vector2>):VectorRedrawCurve{
  const c=curve as unknown as {isLineCurve?:boolean;isCubicBezierCurve?:boolean;isQuadraticBezierCurve?:boolean;v0:Vector2;v1:Vector2;v2:Vector2;v3:Vector2};
  if(c.isLineCurve)return line(p(c.v1),p(c.v2));
  if(c.isCubicBezierCurve)return[p(c.v0),p(c.v1),p(c.v2),p(c.v3)];
  if(c.isQuadraticBezierCurve){const a=p(c.v0),q=p(c.v1),b=p(c.v2);return[a,[a[0]+2*(q[0]-a[0])/3,a[1]+2*(q[1]-a[1])/3],[b[0]+2*(q[0]-b[0])/3,b[1]+2*(q[1]-b[1])/3],b];}
  throw Error("SVGLoader返回尚未接入的曲线，未采用kappa近似");
}
const color=(v:unknown,fallback:string)=>v===undefined?fallback:v==='none'?'none':'#'+new Color(String(v)).getHexString(SRGBColorSpace);
export async function importSvgMaster(bytes:Uint8Array,signal?:AbortSignal):Promise<{sourceSha256:string;adapterVersion:string;viewBox:[number,number,number,number];objects:VectorProjectiveRedrawObject[]}>{
  signal?.throwIfAborted();if(bytes.byteLength===0||bytes.byteLength>MAX_BYTES)throw Error("SVG字节超限（最多1MiB）");
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),sourceSha256=await sha256Hex(bytes);signal?.throwIfAborted();
  const checked=preflight(text),normalized=new XMLSerializer().serializeToString(checked.xml);
  const loaded=new SVGLoader().parse(normalized);
  if(loaded.paths.length!==checked.elements.length)throw Error("SVGLoader几何数量不一致，拒绝部分导入");
  const objects:VectorProjectiveRedrawObject[]=[];let total=0;
  for(let i=0;i<loaded.paths.length;i++){
    signal?.throwIfAborted();const path=loaded.paths[i],node=path.userData.node as Element,s=path.userData.style as Record<string,unknown>;
    if(!path.subPaths.length||path.subPaths.length>256)throw Error("SVG子路径数量无效");
    const contours=path.subPaths.map(sub=>{
      if(!sub.curves.length)throw Error("SVG有空子路径，拒绝丢弃");
      const segments=sub.curves.map(cubic),closed=sub.autoClose||node.localName==='rect'||node.localName==='polygon';
      const first=segments[0][0],last=segments[segments.length-1][3];
      if(closed&&(first[0]!==last[0]||first[1]!==last[1]))segments.push(line(last,first));
      total+=segments.length;if(total>MAX_SEGMENTS)throw Error("SVG曲线预算超限");return{closed,segments};
    });
    const fill=color(s.fill,'#000000'),stroke=color(s.stroke,'none'),fo=Number(s.fillOpacity??1),so=Number(s.strokeOpacity??1);
    if(fill!=='none'&&stroke!=='none'&&fo!==so)throw Error("独立fill/stroke透明度无法由当前共同opacity表示，请提供规范母版");
    const style:VectorProjectiveRedrawObject['style']={fill,stroke,strokeWidthPx:Number(s.strokeWidth??1),linecap:(s.strokeLineCap??'butt') as 'butt',linejoin:(s.strokeLineJoin??'miter') as 'miter',miterLimit:Number(s.strokeMiterLimit??4),fillRule:(s.fillRule??'nonzero') as 'nonzero',opacity:Number(s.opacity??1)*(fill!=='none'?fo:so)};
    if(!Number.isFinite(style.strokeWidthPx)||style.strokeWidthPx>100000)throw Error("烘焙后线宽超限");
    const id=`master-${crypto.randomUUID()}`,geometry:VectorProjectiveRedrawObject['geometry']={kind:'bezier',contours};
    objects.push({id,label:node.id||`SVG元素 ${i+1}`,geometry,master:{id:node.id||`element-${i+1}`,version:'1',sha256:await hashMasterGeometry(geometry,style.fillRule),sourceSha256,adapterVersion:SVG_MASTER_ADAPTER_VERSION,shapeConfirmed:false,importInfo:{viewBox:checked.viewBox,unit:'px',transformBaked:true,elementId:node.id||`element-${i+1}`,elementIndex:i,subpathIds:contours.map((_,j)=>`element-${i+1}-subpath-${j+1}`)}},style,surfaces:[newUnknownSurface('front',`${id}-front`)]});
    // 每个对象后真实让出任务队列；取消及迟到导入保护由同一signal贯穿。
    await new Promise<void>(resolve=>setTimeout(resolve,0));signal?.throwIfAborted();
  }
  return {sourceSha256,adapterVersion:SVG_MASTER_ADAPTER_VERSION,viewBox:checked.viewBox,objects};
}

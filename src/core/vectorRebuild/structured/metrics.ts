/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { NumericArray } from './types';
import {distanceTransform} from './raster';
export function edgeMap(rgba: NumericArray,w: number,h: number,threshold=30){
  const edge=new Uint8Array(w*h);for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){const i=y*w+x;
    let d=0;for(let k=0;k<3;k++)d+=(rgba[i*4+k]-rgba[(i+1)*4+k])**2;if(Math.sqrt(d/3)>=threshold){edge[i]=1;edge[i+1]=1;}
    d=0;for(let k=0;k<3;k++)d+=(rgba[i*4+k]-rgba[(i+w)*4+k])**2;if(Math.sqrt(d/3)>=threshold){edge[i]=1;edge[i+w]=1;}}return edge;
}
/** 原图侧的边缘与距离场只在本次运行内复用，不复用候选侧统计。 */
export interface PixelMetricReference { pixels:NumericArray; width:number; height:number; edge:Uint8Array; distance:Float32Array }
export function pixelMetricReference(pixels:NumericArray,width:number,height:number):PixelMetricReference {
  const edge=edgeMap(pixels,width,height),distance=distanceTransform(Uint8Array.from(edge,v=>1-v),width,height,false);
  return {pixels,width,height,edge,distance};
}
export function pixelMetrics(original: NumericArray,rendered: NumericArray,w: number,h: number,reference?:PixelMetricReference){
  if(reference&&(reference.pixels!==original||reference.width!==w||reference.height!==h))throw Error('像素指标引用与原图不一致');
  let sum=0,sum2=0,max=0;for(let i=0;i<w*h;i++)for(let j=0;j<3;j++){const d=Math.abs(original[i*4+j]-rendered[i*4+j]);sum+=d;sum2+=d*d;max=Math.max(max,d);}
  const a=reference?.edge??edgeMap(original,w,h),b=edgeMap(rendered,w,h),da=reference?.distance??distanceTransform(Uint8Array.from(a,v=>1-v),w,h,false),db=distanceTransform(Uint8Array.from(b,v=>1-v),w,h,false);
  let edgeSum=0,edgeMax=0,count=0;const directional=[];
  for(const [m,d] of [[a,db],[b,da]]){let s=0,n=0,mx=0;for(let i=0;i<m.length;i++)if(m[i]){s+=d[i];mx=Math.max(mx,d[i]);n++;}directional.push({mean:s/(n||1),max:mx,pixels:n});edgeSum+=s;count+=n;edgeMax=Math.max(edgeMax,mx);}
  return {color:{maeRGB:sum/(w*h*3),rmseRGB:Math.sqrt(sum2/(w*h*3)),maxChannelError:max,range:'0–255 sRGB，白底，RGB三通道等权'},edge:{mean:edgeSum/(count||1),max:edgeMax,directional,threshold:30,method:'原尺寸邻像素RGB-RMS>=30；双向边缘点到另一边缘像素的精确欧氏距离'}};
}
// SVG 命令解析，兼容相对命令、隐式重复与 S/Q/A；按命令参数个数计锚点，不计算贝塞尔控制点。
export function svgStructure(svg: string){
  const paths=[...svg.matchAll(/<path\b[^>]*>/gi)],colors=new Set<string>();let anchors=0,subpaths=0,fillCount=0,strokeCount=0,closedEndpointDuplicates=0;
  const arity: Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
  for(const [tag] of paths){
    const d=tag.match(/\bd\s*=\s*(["'])(.*?)\1/is)?.[2]||'',tokens=d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/g)||[];let command: string|null=null,i=0,x=0,y=0,sx=0,sy=0,subCount=0;
    while(i<tokens.length){
      if(/^[a-z]$/i.test(tokens[i])){command=tokens[i++];if(command.toUpperCase()==='Z'){if(subCount>1&&Math.hypot(x-sx,y-sy)<1e-5){anchors--;closedEndpointDuplicates++;}x=sx;y=sy;subCount=0;continue;}}
      const upper=command?.toUpperCase(),n=arity[upper!];if(!n){i++;continue;}if(i+n>tokens.length)break;
      const nums=tokens.slice(i,i+n).map(Number),relative=command===command!.toLowerCase();
      if(upper==='H')x=nums[0]+(relative?x:0);else if(upper==='V')y=nums[0]+(relative?y:0);else{x=nums[nums.length-2]!+(relative?x:0);y=nums[nums.length-1]!+(relative?y:0);}
      anchors++;subCount++;if(upper==='M'){subpaths++;subCount=1;sx=x;sy=y;command=relative?'l':'L';}i+=n;
    }
    const fill=tag.match(/\bfill\s*=\s*["']([^"']+)/i)?.[1];if(fill!=='none')fillCount++;else strokeCount++;
  }
  for(const m of svg.matchAll(/(?:fill|stroke|stop-color)\s*[=:]\s*["']?(#[0-9a-f]{3,8}|rgb\([^)]+\))/gi))colors.add(m[1].toLowerCase());
  // 计入g的继承样式；本地生成器限定的SVG不含外部CSS。
  fillCount=0;strokeCount=0;const stack=[{fill:'black',stroke:'none'}];
  for(const [tag] of svg.matchAll(/<\/?(?:g|path)\b[^>]*>/gi)){
    if(/^<\/g/i.test(tag)){if(stack.length>1)stack.pop();continue;}
    const style={...stack[stack.length-1]!};for(const key of ['fill','stroke'] as const){const value=tag.match(new RegExp(`\\b${key}\\s*=\\s*["']([^"']+)`,'i'))?.[1];if(value)style[key]=value;}
    if(/^<g\b/i.test(tag)){if(!/\/>$/.test(tag))stack.push(style);}else{if(style.fill!=='none')fillCount++;if(style.stroke!=='none')strokeCount++;}
  }
  return {anchors,paths:paths.length,subpaths,fillCount,strokeCount,colorCount:colors.size,colors:[...colors],countMethod:'SVG命令解析；M/每个显式或隐式段终点计1；Z不新增；闭合重复终点扣除，控制点不计锚点',closedEndpointDuplicates};
}

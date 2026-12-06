/** Native cutout tracing produces disjoint coloured faces with their holes already in the path. */
import { auditSvg } from './svgAudit';
import type { VectorRebuildCandidate } from '../types';
import { uid } from '../utils';
import { rasterizeImageBytes, blobDataUrl } from '../imagePixels';
import { sha256Hex } from './hash';

export const SIMPLE_COLOR_VERSION = 'vtracer 0.6.5 / color-cutout-v1';
const colorPattern = /^#[0-9a-f]{6}$/i;

function faces(svg:string) {
  const audit=auditSvg(svg);
  if(!audit.ok)throw Error(audit.reason);
  const doc=new DOMParser().parseFromString(audit.svg,'image/svg+xml'),root=doc.documentElement;
  const paths=Array.from(root.querySelectorAll('path'));
  if(!paths.length || Array.from(root.children).some(el=>!['g','path'].includes(el.localName)) ||
    paths.some(p=>!colorPattern.test(p.getAttribute('fill')||'') || (p.parentElement!==root && !p.parentElement?.hasAttribute('data-layer'))))
    throw Error('此稿没有独立分色路径，请先重新分色');
  return {doc,root,paths,colors:[...new Set(paths.map(p=>p.getAttribute('fill')!.toLowerCase()))]};
}

export function smartSwatches(svg:string) { return faces(svg).colors; }

/** Call only for this engine's cutout output, never rearrange arbitrary stacked SVG. */
export function editCutoutColors(svg:string, grouped:boolean, removed?:string) {
  const {doc,root,paths,colors}=faces(svg);
  if(removed && (!colors.includes(removed)||colors.length===1))throw Error('至少保留一个颜色');
  const bins=new Map<string,Element>();
  for(const el of Array.from(root.children))el.remove();
  for(const path of paths){
    const fill=path.getAttribute('fill')!.toLowerCase();
    if(fill===removed)continue;
    if(!grouped){root.append(path);continue;}
    let group=bins.get(fill);
    if(!group){
      group=doc.createElementNS(root.namespaceURI,'g');
      group.setAttribute('id','color-'+fill.slice(1));group.setAttribute('data-layer',fill);
      root.append(group);bins.set(fill,group);
    }
    group.append(path);
  }
  const result=auditSvg(new XMLSerializer().serializeToString(root));
  if(!result.ok)throw Error(result.reason);
  return result.svg;
}

/** Use perimeter coverage, including transparent samples; never guess a background on transparent artwork. */
export async function borderColor(preview:Uint8Array, colors:string[], signal:AbortSignal) {
  if(colors.length<2)return;
  const image=await createImageBitmap(new Blob([new Uint8Array(preview)],{type:'image/png'}));
  try{
    signal.throwIfAborted();
    const canvas=document.createElement('canvas');canvas.width=96;canvas.height=96;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('无法读取底色');
    ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0,96,96);
    const data=ctx.getImageData(0,0,96,96).data,counts=new Map<string,number>();
    let total=0;
    for(let i=0;i<96;i++){
      for(const [x,y] of [[i,0],[i,95],[0,i],[95,i]]){
        const p=(96*y+x)*4;total++;
        if(data[p+3]<230)continue;
        const hex='#'+[data[p],data[p+1],data[p+2]].map(v=>v.toString(16).padStart(2,'0')).join('');
        if(colors.includes(hex))counts.set(hex,(counts.get(hex)||0)+1);
      }
    }
    for(const [color,n] of counts)if(n/total>=.70)return color;
  }finally{image.close();}
}

export async function removeCandidateColor(base:VectorRebuildCandidate, color:string, signal:AbortSignal):Promise<VectorRebuildCandidate>{
  if(base.engineVersion!==SIMPLE_COLOR_VERSION)throw Error('请先将旧稿重新分色');
  const grouped=base.parameters?.smart?.groupColors!==false;
  const svg=editCutoutColors(base.svg,grouped,color);
  const png=await rasterizeImageBytes(new TextEncoder().encode(svg),'image/svg+xml',{signal,maxEdge:16384,maxMP:64,rejectOversize:true});
  const previewHash=await sha256Hex(png.bytes),preview=await blobDataUrl(new Blob([new Uint8Array(png.bytes)],{type:'image/png'}));
  signal.throwIfAborted();
  const summary='已移除 '+color+'，其余颜色保留';
  return {...base,id:'color_'+uid(12),svg,preview,previewHash,parentCandidateId:base.id,operation:'refit',createdAt:Date.now(),elapsedMs:0,
    smartReport:{report:summary,reportDetail:summary},quality:{status:base.quality.status==='FAIL'?'FAIL':'NEEDS_REVIEW',profile:'分色编辑',issues:[{code:'去色',message:summary}]}};
}

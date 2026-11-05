import type {AppNode, ImageData, PosterText, QuickElementJob, QuickElementItem} from './types';
import {useBoard} from './stores/boardStore';
import {useUi} from './stores/uiStore';
import {readVectorDraft} from './vectorRebuild/store';
import {auditSvg} from './vectorRebuild/svgAudit';
import {layerRect} from './layerGeometry';
import {partSvgText} from './partsSvgText';
export {partSvgText} from './partsSvgText';

export const includeVectorPart=(hasSvg:boolean,includeBitmaps=false)=>hasSvg||includeBitmaps;
export function vectorPlacement(viewBox:number[],rect:{left:number;top:number;width:number;height:number}) {
  if(viewBox.length!==4||![...viewBox,rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)||Math.min(viewBox[2],viewBox[3],rect.width,rect.height)<=0)throw Error('SVG viewBox 或放置框无效');
  const s=Math.min(rect.width/viewBox[2],rect.height/viewBox[3]);
  return [s,0,0,s,rect.left+(rect.width-viewBox[2]*s)/2-viewBox[0]*s,rect.top+(rect.height-viewBox[3]*s)/2-viewBox[1]*s];
}
export function partMember(job:QuickElementJob,itemId:string) {
  const s=useBoard.getState();if(s.activeId!==job.boardId)return undefined;
  return s.nodes.find(n=>n.parentId===job.assembly?.groupId&&(n.data as ImageData).partsSource?.sourceNodeId===job.sourceNodeId&&(n.data as ImageData).partsSource?.itemId===itemId);
}
/** 公开读口负责旧稿归一化；只选当前候选，不读未经校验的节点内部值。 */
export function readPartVector(node:AppNode|undefined) {
  const draft=readVectorDraft(node),s=useBoard.getState();
  if(!node||!draft||draft.nodeId!==node.id||draft.boardId!==s.activeId||draft.execution==='running'||(draft.host??draft.source).src!==(node.data as ImageData).src)return undefined;
  const candidate=draft.candidates.find(c=>c.id===draft.selectedCandidateId);if(!candidate||candidate.quality.status==='FAIL')return undefined;
  const audit=auditSvg(candidate.svg);if(!audit.ok)return undefined;
  return {svg:audit.svg,draft,candidate};
}
export function openPartVector(job:QuickElementJob,id:string) {
  const member=partMember(job,id);if(!member)throw Error('请先组装本件到画布');
  useUi.getState().setVectorRebuildNodeId(member.id);
}
export type PartVectorRow={id:string;name:string;box:NonNullable<QuickElementItem['placement']>['box'];svg?:string;bitmap?:string;text?:PosterText};
const ns='http://www.w3.org/2000/svg';
function parsed(svg:string) {
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  if(doc.querySelector('parsererror')||doc.documentElement.localName!=='svg'||doc.documentElement.namespaceURI!==ns)throw Error('原位矢量总稿 SVG 无法解析');
  return doc;
}
export function buildPartsSvg(rows:PartVectorRow[],output:{width:number;height:number},options:{includeBitmaps?:boolean;backgroundColor?:string}={}) {
  if(![output.width,output.height].every(v=>Number.isFinite(v)&&v>0))throw Error('SVG 输出尺寸无效');
  const doc=parsed(`<svg xmlns="${ns}" width="${output.width}" height="${output.height}" viewBox="0 0 ${output.width} ${output.height}"/>`),root=doc.documentElement;
  if(options.backgroundColor){if(!/^#[0-9a-f]{6}$/i.test(options.backgroundColor))throw Error('SVG 底色无效');const bg=doc.createElementNS(ns,'rect');bg.setAttribute('width','100%');bg.setAttribute('height','100%');bg.setAttribute('fill',options.backgroundColor);root.append(bg);}
  rows.forEach((row,index)=>{
    if(!row.text&&!includeVectorPart(!!row.svg,options.includeBitmaps))return;
    const rect=layerRect(row.box,output.width,output.height),g=doc.createElementNS(ns,'g');g.setAttribute('data-part',row.id);const title=doc.createElementNS(ns,'title');title.textContent=row.name;g.append(title);
    if(row.text){
      const text=parsed(`<svg xmlns="${ns}">${partSvgText(row.text)}</svg>`).documentElement.firstElementChild!;g.append(doc.importNode(text,true));
    }else if(row.svg){
      const audit=auditSvg(row.svg);if(!audit.ok)throw Error(`部件 SVG 校验未通过：${audit.reason}`);
      const svg=parsed(audit.svg).documentElement;
      const viewBox=svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)??[0,0,Number(svg.getAttribute('width')),Number(svg.getAttribute('height'))];
      g.setAttribute('transform',`matrix(${vectorPlacement(viewBox,rect).join(' ')})`);
      // 嵌套 SVG 保留根级表现属性和裁切语义；独立 ID 避免不同件的 clipPath/渐变串用。
      const ids=new Map<string,string>();for(const el of [svg,...svg.querySelectorAll('*')])if(el.id)ids.set(el.id,`p${index}_${el.id}`);
      for(const el of [svg,...svg.querySelectorAll('*')])for(const attr of [...el.attributes]){
        let value=attr.value;if(attr.name==='id')value=ids.get(value)!;
        else {value=value.replace(/url\(\s*['"]?#([^\s)'"']+)['"]?\s*\)/g,(all,id)=>ids.has(id)?`url(#${ids.get(id)})`:all);if((attr.localName==='href')&&value.startsWith('#')&&ids.has(value.slice(1)))value='#'+ids.get(value.slice(1));}
        el.setAttributeNS(attr.namespaceURI,attr.name,value);
      }
      svg.setAttribute('x',String(viewBox[0]));svg.setAttribute('y',String(viewBox[1]));svg.setAttribute('width',String(viewBox[2]));svg.setAttribute('height',String(viewBox[3]));g.append(doc.importNode(svg,true));
    }else if(row.bitmap){
      if(!/^data:image\/(png|jpeg|webp);base64,/i.test(row.bitmap))throw Error('未矢量化部件必须嵌入本地位图');
      const image=doc.createElementNS(ns,'image');for(const [key,value]of Object.entries({x:rect.left,y:rect.top,width:rect.width,height:rect.height,preserveAspectRatio:'none',href:row.bitmap}))image.setAttribute(key,String(value));g.append(image);
    }else return;
    root.append(g);
  });
  const svg=new XMLSerializer().serializeToString(doc);parsed(svg);return svg;
}

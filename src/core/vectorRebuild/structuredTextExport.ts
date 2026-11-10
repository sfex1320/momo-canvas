/** 结构化 PDF 复用拆件的原生真文字导出；不转曲，不启动外部应用。 */
import type {VectorRebuildCandidate} from '../types';
import {validateStructured,structuredSvg} from './structuredCandidate';
import {auditSvg} from './svgAudit';
import {isTauri,uid} from '../utils';
export async function exportStructuredPdf(candidate:VectorRebuildCandidate,guard:(path?:string)=>void|Promise<void>):Promise<{path:string;warning?:string}|undefined> {
  if(!isTauri)throw Error('PDF 真字体导出需要桌面版');
  const value=validateStructured(candidate.structured,candidate.width,candidate.height),svg=structuredSvg(value,candidate.width,candidate.height),audit=auditSvg(svg);if(!audit.ok)throw Error(audit.reason);
  if(svg!==candidate.svg)throw Error('候选 SVG 与结构化数据不一致');
  const {save}=await import('@tauri-apps/plugin-dialog'),path=await save({defaultPath:'MOMO结构化重绘.pdf',filters:[{name:'PDF',extensions:['pdf']}]});if(!path)return;await guard(path);
  if(value.textLayer?.rows.length){const {posterFonts}=await import('../services/posterLocal'),fonts=await posterFonts(true);await guard(path);
    for(const text of value.textLayer.rows){const family=text.fontFamily||text.fontPostScriptName;if(!fonts.some(f=>f.family.toLowerCase()===family.toLowerCase()&&f.postScriptName.toLowerCase()===text.fontPostScriptName.toLowerCase()))throw Error(`文字「${text.confirmedText}」缺少本机字体：${family}`);}
  }
  const {writeFile,remove}=await import('@tauri-apps/plugin-fs'),{join}=await import('@tauri-apps/api/path'),{assetsDir}=await import('../services/assetFiles'),{invoke}=await import('@tauri-apps/api/core');
  const svgPath=await join(await assetsDir(),`.momo_export_${uid()}_svg.bin`);
  try{await guard(path);await writeFile(svgPath,new TextEncoder().encode(audit.svg));await guard(path);
    const result=await invoke<{warning?:string}>('parts_vector_pdf',{svgPath,outPath:path,wMm:candidate.width/96*25.4,hMm:candidate.height/96*25.4,allowEmbeddedImages:false,allowLiveText:!!value.textLayer?.rows.length});await guard(path);return {path,...(result?.warning?{warning:result.warning}:{})};
  }finally{await remove(svgPath).catch(()=>{});}
}

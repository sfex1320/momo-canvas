import {taskSignal} from '../runControl';
import script from '../../../integrations/photoshop-poster/export.jsx?raw';
import pdfScript from '../../../integrations/photoshop-poster/export-layered-pdf.jsx?raw';
import type {PosterJob,PosterFont} from '../types';
import {renderPosterComposite,buildPosterPsd} from './export';
import {fontRenderer} from './textLayout';
import {dataUrlToBytes,uid} from '../utils';
import {assertPosterExportReady} from './pipeline';
import {productLinkNumbers} from './products';
/** 固定脚本和数据分离；每次独立新目录，原稿不覆盖。 */
export async function exportPhotoshopPackage(job:PosterJob,dpi:number,fonts:PosterFont[]){
 const signal=taskSignal(`poster-panel:${job.sourceNodeId}`),guard=()=>{signal?.throwIfAborted();assertPosterExportReady(job);};guard();
 const {open}=await import('@tauri-apps/plugin-dialog'),{writeFile,mkdir}=await import('@tauri-apps/plugin-fs'),{join}=await import('@tauri-apps/api/path');
 const base=await open({directory:true,multiple:false,title:'选择 Photoshop 交付包的父目录'});if(!base||Array.isArray(base))return;
 const root=await join(base,`MOMO海报_${uid(8)}`);guard();await mkdir(root);
 const renderer=fontRenderer(fonts),layers=[],links=productLinkNumbers(job.layers);
 // 导出前同一渲染器校验全部真实字体、确认文案和几何。
 await renderPosterComposite(job,renderer);
 for(const [i,layer]of [...job.layers].sort((a,b)=>a.zIndex-b.zIndex).entries()){
  const text=job.texts.find(t=>t.id===layer.textId&&t.mode==='editable');
  if(text){if(text.rotationDeg!==0||text.transform.slice(0,4).some((v,i)=>v!==[1,0,0,1][i]))throw Error('原生交付包暂只支持未旋转水平文字；可使用常规 PSD 导出');layers.push({name:layer.name,visible:layer.visible,text,linkGroup:links.get(layer.id)});}
  else{const canvas=await renderPosterComposite({...job,layers:[{...layer,visible:true}]},renderer),file=`layer-${i}.png`;guard();await writeFile(await join(root,file),dataUrlToBytes(canvas.toDataURL('image/png')));layers.push({name:layer.name,visible:layer.visible,file,linkGroup:links.get(layer.id)});}
 }
 await writeFile(await join(root,'manifest.json'),new TextEncoder().encode(JSON.stringify({version:1,...job.outputSize,dpi,layers},null,2)));
 await writeFile(await join(root,'export.jsx'),new TextEncoder().encode(script));
 await writeFile(await join(root,'使用说明.txt'),new TextEncoder().encode('在 Photoshop 中选择 文件 → 脚本 → 浏览，运行本目录 export.jsx。脚本创建新文档，保存 MOMO原生文字.psd 后关闭测试文档，不修改当前稿件。需要本清单中的本机字体；缺失会明确报错。'));
 return root;
}

/** PSD 直接转 Photoshop PDF，支持 PSD 的文字矩阵和组蒙版，不经再次排字。 */
export async function exportLayeredPdfPackage(job:PosterJob,dpi:number,fonts:PosterFont[]){
 assertPosterExportReady(job);
 const bytes=await buildPosterPsd(job,'',dpi,fontRenderer(fonts));
 const {open}=await import('@tauri-apps/plugin-dialog'),{writeFile,mkdir}=await import('@tauri-apps/plugin-fs'),{join}=await import('@tauri-apps/api/path');
 const base=await open({directory:true,multiple:false,title:'选择 Photoshop PDF 交付包的父目录'});if(!base||Array.isArray(base))return;
 const root=await join(base,`MOMO分层PDF_${uid(8)}`);await mkdir(root);
 await writeFile(await join(root,'input.psd'),bytes);
 await writeFile(await join(root,'export-layered-pdf.jsx'),new TextEncoder().encode(pdfScript));
 await writeFile(await join(root,'使用说明.txt'),new TextEncoder().encode('在 Photoshop 中通过 文件 → 脚本 → 浏览 运行本目录 export-layered-pdf.jsx。脚本仅打开 input.psd 副本，静默输出 MOMO可编辑海报.pdf 并关闭副本。PDF 可在 Photoshop 回开编辑图层和文字，通用阅读器展示合成页面，不承诺 Acrobat 原生文字编辑或 OCG 图层。'));
 return root;
}

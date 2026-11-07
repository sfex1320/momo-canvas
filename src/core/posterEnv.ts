import type {PosterFont} from './types';
import {posterFonts} from './services/posterLocal';

export type PosterEnvCheck={status:'ready'|'missing'|'unknown';hint:string};
export type PosterEnvironment={ocr:PosterEnvCheck;lama:PosterEnvCheck;fonts:PosterEnvCheck;sam:PosterEnvCheck;lamaGpu?:PosterEnvCheck;fontList:PosterFont[]};
const ocrHint='运行 tools/poster/setup.ps1';
const lamaHint='运行 tools/poster/setup.ps1 -WithLama';
const gpuHint='可选显卡加速：运行 tools/poster/setup.ps1 -WithGpu（独立环境实测约 5.8GB，不影响 CPU OCR）';
const fontHint='安装本机字体后重新进入海报精修';
const samHint='拆分时检查；缺权重时在生产工具选择带 SAM 2.1 权重的 ComfyUI Python，或切换现有 CPU 蒙版';

/** 只读模型目录；拆件沿用原检查项，海报可检查安装清单中的实际文件。 */
export async function posterModelFiles(names:string[]) {
 const {appDataDir,join}=await import('@tauri-apps/api/path'),{exists}=await import('@tauri-apps/plugin-fs');
 const root=await join(await appDataDir(),'poster','models');
 return Promise.all(names.map(async name=>exists(await join(root,name))));
}
export function pendingPosterEnvironment():PosterEnvironment {
 return {lamaGpu:{status:'unknown',hint:gpuHint},ocr:{status:'unknown',hint:ocrHint},lama:{status:'unknown',hint:lamaHint},fonts:{status:'unknown',hint:fontHint},sam:{status:'unknown',hint:samHint},fontList:[]};
}
/** 字体、OCR 与 LaMa 分别检查；读取失败保持未检测，不把失败当作文件缺失。 */
export async function checkPosterEnvironment():Promise<PosterEnvironment> {
 const [ocr,lama,fonts,gpu]=await Promise.allSettled([
  posterModelFiles(['PP-OCRv5_server_det','PP-OCRv5_server_rec'].flatMap(dir=>['inference.json','inference.pdiparams','inference.yml'].map(file=>`${dir}/${file}`))),
  posterModelFiles(['big-lama.pt']),posterFonts(true),(async()=>{
   const {appDataDir,join}=await import('@tauri-apps/api/path'),{exists}=await import('@tauri-apps/plugin-fs');
   return exists(await join(await appDataDir(),'poster','runtime-gpu','Scripts','python.exe'));
  })(),
 ]);
 const check=(result:PromiseSettledResult<boolean[]>,hint:string):PosterEnvCheck=>result.status==='fulfilled'?{status:result.value.every(Boolean)?'ready':'missing',hint}:{status:'unknown',hint:`未能读取模型文件；${hint}`};
 const lamaGpu:PosterEnvCheck=gpu.status==='fulfilled'?{status:gpu.value?'ready':'missing',hint:gpu.value?'已安装独立 CUDA 环境；LaMa 运行时检测显卡，设备与 CPU 回退原因见处理结果':gpuHint}:{status:'unknown',hint:'未能检查显卡环境；'+gpuHint};
 return {...pendingPosterEnvironment(),lamaGpu,ocr:check(ocr,ocrHint),lama:{...check(lama,lamaHint),hint:lamaHint+'；'+lamaGpu.hint},
  fonts:{status:fonts.status==='fulfilled'?(fonts.value.length?'ready':'missing'):'unknown',hint:fonts.status==='fulfilled'?fontHint:'字体枚举失败；请检查本机字体后重新进入面板'},fontList:fonts.status==='fulfilled'?fonts.value:[]};
}

import type {SceneRegion} from './types';
import {resolveModelCard} from './stores/settingsStore';
import {chatCaps} from './modelMeta';
import {sceneVision} from './sceneComposite/runtime';
import {CUTOUT_SYSTEM,parseCutoutPlan} from './semanticCutoutPlan';
export {CUTOUT_SYSTEM} from './semanticCutoutPlan';
import {refineScenePixelBatch} from './services/posterLocal';
import {composeSemanticMask} from './semanticMask';
import type {SemanticRepairOptions} from './semanticCutoutRepair';

/** 视觉模型只定位，本地 SAM 细化，再保留原图 RGB 和 Alpha。 */
export async function semanticCutout(src:string,keyword:string,modelId:string|undefined,signal:AbortSignal,onProgress:(s:string)=>void=()=>{},options:SemanticRepairOptions={}){
  const word=keyword.trim();if(!word)throw Error('请输入需要保留的对象，例如“人物”');
  const card=resolveModelCard('chat',modelId);if(!chatCaps(card).vision)throw Error('当前模型不支持识图，请选择视觉模型');
  onProgress('定位目标…');
  const raw=await sceneVision(card,[src],`保留图中的“${word.slice(0,200)}”，为本地像素抠图提供目标框及前景、背景点。只定位，不重绘图片。`,CUTOUT_SYSTEM,signal);
  if(raw&&typeof raw==='object'&&Array.isArray((raw as {regions?:unknown}).regions)&&!(raw as {regions:unknown[]}).regions.length)throw Error(`未找到“${word}”，请换一个更具体的描述`);
  const plan=parseCutoutPlan(raw);onProgress('细化像素边缘…');
  const refined=await refineScenePixelBatch(src,plan.regions,signal);signal.throwIfAborted();
  const valid=refined.regions.filter(r=>r.src&&!r.error);
  if(!valid.length)throw Error(refined.regions.find(r=>r.error)?.error??'目标分割失败，请调整关键词');
  onProgress('检查内部缺口与纹理漏选…');
  const composed=await composeSemanticMask(src,valid,signal,{regions:plan.regions,options,onProgress,retry:regions=>refineScenePixelBatch(src,regions,signal)});
  signal.throwIfAborted();onProgress('生成透明图片…');
  return {...composed,regions:plan.regions as SceneRegion[],warnings:refined.regions.filter(r=>r.error).map(r=>r.error!)};
}

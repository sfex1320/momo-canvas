import type { SceneCompositeData, SceneLayer } from "../types";
import { sceneBackgrounds,effectiveBackgroundSrc } from './background.ts';

const unique = (texts: string[]) => [...new Set(texts.map(s=>s.trim()).filter(Boolean))];
const safeName=(name:string)=>/exec-|[a-f0-9]{8}-|\.(png|jpe?g|webp|avif)\b|[/\\]|^(?:素材|图片|图层)\s*[一二三四五六七八九十0-9]+$/i.test(name)?'新增对象':name;
const location=(l:SceneLayer)=>{const x=l.quad.reduce((s,p)=>s+p[0],0)/4,y=l.quad.reduce((s,p)=>s+p[1],0)/4;return `画面${y<.33?'上部':y>.67?'下部':'中部'}${x<.33?'偏左':x>.67?'偏右':''}`;};
export const SCENE_FUSION_RULES='以预编辑合成稿为唯一构图和摆放依据，保持所有物体的位置、相对大小、轮廓、原有建筑透视和镜头不变；保留墙布图案、文字标识与产品身份。让新增表面承接环境原有明暗渐变、投射阴影和反射色，不保留平贴图的均匀亮度；布料保持织物粗糙度，陶瓷/玻璃/金属按实际材质表现反光和粗糙度。依据可见光源方向统一受光面、背光面和色温；在物体与桌面/地面的接触处形成尺度正确的柔和接触阴影和环境遮蔽，投影方向、软硬与现场已有阴影一致。消除抠图白边、色溢与悬浮感，统一景深、锐度、颗粒和曝光；不要新增、重复或移动主体，也不要把墙纸变成悬挂物。不得臆造被遮挡物体。';

/** 生成节点接收的是已经摆好的场景，不是待拼装的多张素材。 */
export function buildScenePrompt(data:SceneCompositeData):string{
  const lines=[SCENE_FUSION_RULES];
  if(sceneBackgrounds(data).length>1)lines.push(data.backgroundMode==='layout'?'保持当前分幅布局，不改排版。':'背景已融合为连续场景，保留空间结构，不生成分屏或拼贴边框。');
  for(const l of data.layers.filter(l=>!l.hidden)){
    const r=data.regions.find(r=>r.id===l.regionId),name=safeName(l.name);
    lines.push(`${name}已位于${location(l)}${r?`的${r.name}`:''}；${(l.mode==='plane'&&!!l.regionId)||l.mode==='path'?'表面图案随所在平面或道路延伸，融入原有受光和遮挡。':'保持现有摆放，将对象的接触、投影和反光融入周围环境。'}`);
    if(l.preserveArtwork)lines.push('保持完整设计内容，不裁切图案、文字或标识，不擅自重复设计。');
    if(l.surfacePatches?.length)lines.push('跨相邻面延伸的图案在共享棱线处保持连续。');
  }
  if(data.promptExtra.trim())lines.push(data.promptExtra.trim());
  return lines.join('\n');
}
export function validSceneDescription(text:string){return text.trim().length>=12&&!/(?:素材|图片|参考图|图)\s*[一二三四五六七八九十0-9]+|exec-|[a-f0-9]{8}-[a-f0-9-]{8,}|\.(png|jpe?g|webp|avif)\b/i.test(text);}
export function finalScenePrompt(description:string,data:SceneCompositeData){
  return validSceneDescription(description)?[description.trim().slice(0,2400),SCENE_FUSION_RULES,data.promptExtra.trim()].filter(Boolean).join('\n\n'):buildScenePrompt(data);
}
/** 较大立体对象可能遮住原结构，自动附原场景；整面纹理不触发。 */
export function sceneBackgroundReference(data:SceneCompositeData):string|undefined{
  if(data.backgroundReferenceMode==='never')return;
  const source=effectiveBackgroundSrc(data);if(!source||source===data.result)return;
  if(data.backgroundReferenceMode==='always')return source;
  const large=data.layers.some(l=>{
    if(l.hidden||l.opacity<.1||l.mode==='path'||l.regionId||l.surfacePatches?.length)return false;
    const q=l.quad.map(p=>p.map(v=>Math.max(0,Math.min(1,v))));
    return Math.abs(q.reduce((sum,p,i)=>{const b=q[(i+1)%4];return sum+p[0]*b[1]-b[0]*p[1];},0))/2>=.08;
  });
  return large?source:undefined;
}
/** 与输出同时冻结原场景引用，保证审阅、请求和提示词编号一致。 */
export function sceneOutputImages(data:SceneCompositeData):string[]{
  return data.result?[data.result,...(data.outputBackgroundReference&&data.outputBackgroundReference!==data.result?[data.outputBackgroundReference]:[])]:[];
}

export function mergeScenePrompt(own: string, upstreamTexts: string[], sceneTexts: string[], enabled = true): string {
  const regular = own.trim() ? [own.trim()] : unique(upstreamTexts);
  const scenes = enabled ? unique(sceneTexts) : [];
  return unique([...regular,...scenes]).join("\n\n");
}

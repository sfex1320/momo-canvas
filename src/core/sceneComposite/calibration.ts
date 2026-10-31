import type {SceneAnalysis,SceneRegion} from '../types';
import {parseSceneAnalysis,SCENE_ANALYSIS_SYSTEM,SCENE_PIXEL_HINTS} from './analysis.ts';

export const SCENE_CALIBRATION_SYSTEM=SCENE_ANALYSIS_SYSTEM+SCENE_PIXEL_HINTS+`
你是第二位几何校准员。核对照片和首轮区域，返回同一批 id，不新增区域、不输出碎片。
优先检查：1. 墙的上下边是否沿真实消失方向；图像裁切边不是墙的顶边。2. 沙发等曲面不能用 quad 假扮平面。3. 桌面仅保留上表面。4. 孔洞只标真实遮挡，衣物/布料纹理不作为孔洞。
quad 是完整透视支撑面，裁切在画面外的角允许延伸到 -2..3，polygon 和提示点仍在 0..1。家具挡住底边时参考同面建筑棱线及可靠平行线延伸，不能直接拿家具矩形当墙面。无法确定透视就省略 quad，并在 summary 说明需要手调；不要为凑四角改成屏幕矩形。`;

/** 不叠加两套分割。只按稳定 id 校正原对象，漏项和无效项保留首轮。 */
export function mergeSceneCalibration(original:SceneAnalysis,raw:unknown):SceneAnalysis {
  const checked=parseSceneAnalysis(raw),byId=new Map(checked.regions.map(r=>[r.id,r]));
  const warnings=[...original.warnings,...checked.warnings];
  const box=(r:SceneRegion)=>[Math.min(...r.polygon.map(p=>p[0])),Math.min(...r.polygon.map(p=>p[1])),Math.max(...r.polygon.map(p=>p[0])),Math.max(...r.polygon.map(p=>p[1]))];
  const regions=original.regions.map(r=>{const next=byId.get(r.id);if(!next){warnings.push(`${r.name}：第二模型未提供有效校准，保留首轮`);return r;}
    const a=box(r),b=box(next),intersection=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
    if(intersection/Math.max(1e-8,Math.min((a[2]-a[0])*(a[3]-a[1]),(b[2]-b[0])*(b[3]-b[1])))<.2){warnings.push(`${r.name}：两模型定位分歧过大，保留首轮待校准`);return r;}
    if(r.quad&&!next.quad)warnings.push(`${r.name}：第二模型未能确定透视，请调四角后贴合`);
    return {...next,id:r.id,name:r.name,sizeCm:r.sizeCm,surfaceGroup:r.surfaceGroup??next.surfaceGroup};});
  return {regions,warnings,summary:original.summary+(checked.summary?'；交叉校准：'+checked.summary:'')};
}

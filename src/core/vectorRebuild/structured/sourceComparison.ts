/** 叠放回源报告；挖空的旧 plan/metrics 合同保持不变，不自动改变用户模式。 */
import type { SourceFidelity, SourceComparison, StructuredRedrawResult } from './types';
import { visibleBlockDifference } from './optimize';

// P16-V2：六张正常平面稿最高 0.171% / MAE 10.145；0.5% / 12 留出余量，仍提示旧描边损失 2.41%。
export const SOURCE_COMPARISON_LIMITS={coreRatio:.005,maeRGB:12} as const;

/** RGB 在共同白底上比较，Alpha 仍独立参与守门；透明像素的隐藏 RGB 不算可见损失。 */
function visibleRgba(rgba:Uint8ClampedArray):Uint8ClampedArray {
  const pixels=rgba.slice();
  for(let i=0;i<pixels.length;i+=4){const alpha=rgba[i+3]/255;for(let c=0;c<3;c++)pixels[i+c]=Math.round(rgba[i+c]*alpha+255*(1-alpha));}
  return pixels;
}
export function measureSourceFidelity(source:Uint8ClampedArray,rendered:Uint8ClampedArray,w:number,h:number,tolerance:number):SourceFidelity {
  const original=visibleRgba(source),final=visibleRgba(rendered),blocks=visibleBlockDifference(original,final,w,h,tolerance);
  let sum=0;for(let i=0;i<original.length;i+=4)for(let c=0;c<3;c++)sum+=Math.abs(original[i+c]-final[i+c]);
  return {maeRGB:sum/(w*h*3),corePixels:blocks.corePixels,coreRatio:blocks.corePixels/(w*h),radius:blocks.radius,limit:blocks.limit};
}
export function compareSourceFidelity(stacked:SourceFidelity):SourceComparison {
  return {stacked,noticeableDifference:stacked.coreRatio>SOURCE_COMPARISON_LIMITS.coreRatio||stacked.maeRGB>SOURCE_COMPARISON_LIMITS.maeRGB};
}
export function recordSourceComparison(result:StructuredRedrawResult,comparison:SourceComparison):StructuredRedrawResult {
  const {stacked}=comparison;
  const text=`回源检查：叠放 MAE ${stacked.maeRGB.toFixed(2)} · 核心差异 ${(stacked.coreRatio*100).toFixed(3)}%`+(comparison.noticeableDifference?`。与原图差异较大的区域约占 ${(stacked.coreRatio*100).toFixed(3)}%，请对比颜色与描边；当前模式保持叠放。`:'。已按原图检查，仍请对比细节。');
  // 部件说明是已有的持久化通道，面板回开及优化前后切换都可显示对应版本报告。
  const parts=result.plan.parts.map((part,i)=>({...part,semanticNotes:[...part.semanticNotes.filter(n=>!n.startsWith('回源检查：')),...(i?[]:[text])]}));
  return {...result,plan:{...result.plan,parts,sourceComparison:comparison},metrics:{...result.metrics,sourceComparison:comparison}};
}

import type { SceneAnalysis, ScenePoint, SceneRegion } from './types';
import { parseSceneJson } from './sceneComposite/analysis';

export const CUTOUT_SYSTEM = `只返回 JSON：{"summary":"简述","regions":[{"id":"object1","name":"对象名","semantic":"对象","box":[0.1,0.2,0.8,0.9],"positivePoints":[[0.4,0.5]],"negativePoints":[[0.9,0.1]]}]}。所有坐标按当前图片宽高归一化到0..1。box 的四个数严格为 [左x,上y,右x,下y]，不是宽高。框包含指定对象完整可见部分；每个独立对象单独一项。positivePoints 给3至6个真正位于对象内部的可靠点，须在框内，细长部分可单独给点；negativePoints 给紧邻对象的背景点，不能落在该对象上。只定位，精确边缘交本地 SAM，不要输出 polygon、holes、quad 或 path，不要把背景中的同名图案当成目标。没有目标时 regions=[]。`;

const point = (value: unknown): value is ScenePoint => Array.isArray(value) && value.length === 2 && value.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1);
/** 目标框仅为 SAM 搜索先验，绝不作为最终 Alpha 或可贴透视面。 */
export function parseCutoutPlan(value: unknown): SceneAnalysis {
  if (typeof value === 'string') value = parseSceneJson(value);
  const root = value as { summary?: unknown; regions?: unknown } | null;
  if (!root || !Array.isArray(root.regions)) throw Error('目标定位缺少 regions 数组');
  if (!root.regions.length) throw Error('未找到指定对象，请换一个更具体的描述');
  if (root.regions.length > 32) throw Error('目标超过32个，请缩小关键词范围');
  const ids = new Set<string>();
  const regions: SceneRegion[] = root.regions.map((item, index) => {
    const r = item as Record<string, unknown> | null;
    const name = typeof r?.name === 'string' ? r.name : `目标${index + 1}`;
    const box = r?.box;
    if (!Array.isArray(box) || box.length !== 4 || !box.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) throw Error(`「${name}」目标框必须为0..1坐标`);
    const [left, top, right, bottom] = box;
    if (right - left < 1e-5 || bottom - top < 1e-5) throw Error(`「${name}」目标框顺序错误或退化`);
    const positive = r!.positivePoints;
    if (!Array.isArray(positive) || !positive.length || positive.length > 24 || !positive.every(p => point(p) && p[0] >= left && p[0] <= right && p[1] >= top && p[1] <= bottom)) throw Error(`「${name}」缺少有效的框内前景点`);
    const negative = r!.negativePoints ?? [];
    if (!Array.isArray(negative) || negative.length > 32 || !negative.every(point)) throw Error(`「${name}」背景点必须为0..1坐标`);
    const id = typeof r!.id === 'string' && r!.id.trim() ? r!.id.trim() : `object-${index + 1}`;
    if (ids.has(id)) throw Error('目标定位 id 重复');
    ids.add(id);
    return { id, name, semantic: typeof r!.semantic === 'string' ? r!.semantic : name, manual: false,
      polygon: [[left,top],[right,top],[right,bottom],[left,bottom]], holes: [], positivePoints: positive, negativePoints: negative };
  });
  return { summary: typeof root.summary === 'string' ? root.summary : '', regions, warnings: [] };
}

import { AGENT_DERIVED_CAPABILITIES } from './derivedCapabilities/index';
import type { AgentDerivedKind } from './derivedCapabilities/index';
/** 新可运行节点/编辑动作必须明确归属，不能用通配符吞掉新能力。 */
export const AGENT_RUNNABLE_EXCLUSIONS: Record<string, string> = {
};
export const AGENT_EDIT_ACTION_COVERAGE: Record<string, { planKind?: AgentDerivedKind; operation?: string; reason?: string; note?: string; retired?: boolean }> = {
  '矢量重建': { reason: '交互重建及SVG背景调整仍需人工校对与前景差异确认；Agent可规划vectorize智能矢量节点，尚不自动修改既有SVG背景' },
  '参考图重绘': { reason: '先准备原图、线稿和光影，再按需使用绘画模型' },
  '蒙版去纹理': { reason: '用户在原图涂选范围后，自动清理局部纹理' },
  '本地去噪': { reason: '未接入Agent：本地去噪目前由编辑菜单或多选批量编辑手动运行，尚无派生任务入口' },
  '背景修复': { reason: '已下架：图片及PSD位图修复在真实海报上的效果达不到要求；历史成品保留，已有SVG的背景调整继续由人工确认', retired: true },
  '模糊锐化': { reason: '未接入Agent/MCP：本地交互编辑会话由用户预览强度与涂选范围，尚无规划、派生任务与执行证明契约' },
  '存入资产库': { reason: '手动收录当前可见成品，不创建或执行派生任务；Agent结果按执行链路自动收录' },
  ...Object.fromEntries(Object.values(AGENT_DERIVED_CAPABILITIES).flatMap(c => Object.entries(c.editActions ?? {}).map(([action, operation]) => [action, { planKind: c.kind as AgentDerivedKind, ...(typeof operation === 'string' ? { operation } : {}), ...(['videoDub','sceneComposite'].includes(c.kind) || operation === 'mark' ? { note: '已接入（含人工步骤）' } : {}) }]))),
};
export const AGENT_DERIVED_ENGINE_EXCLUSIONS: Record<string, string> = {};

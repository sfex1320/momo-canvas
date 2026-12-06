/** 多选组合能力；只读取节点快照，不依赖 store、DOM 或运行器。 */
import type { AppNode } from './types';
import { nodePreviewMedia } from './nodePreview';

export type MultiSelectActionId = 'smartArrange' | 'align' | 'run' | 'ignore' | 'duplicate' | 'group' | 'ungroup' |
  'save' | 'assets' | 'batchEdit' | 'tailSequence' | 'reverse' | 'delete';
export type MultiSelectAction = { id: MultiSelectActionId; count: number };

/** 提示词与便笺保存正文，文本生成节点保存当前可编辑结果。 */
export function selectedNodeText(node: AppNode): string | undefined {
  const value = node.type === 'prompt' || node.type === 'note' ? node.data.text : node.type === 'llmText' ? node.data.result : undefined;
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** 可运行类型由调用方传入引擎的 RUNNABLE_KINDS，避免维护第二份清单。 */
export function getMultiSelectActions(nodes: readonly AppNode[], runnableKinds: readonly string[] = []) {
  const imageIds: string[] = [], mediaIds: string[] = [], textIds: string[] = [], runnableIds: string[] = [];
  const kinds = new Set(runnableKinds);
  for (const node of nodes) {
    const media = nodePreviewMedia(node);
    if (media) mediaIds.push(node.id);
    if (media?.kind === 'image') imageIds.push(node.id);
    if (selectedNodeText(node)) textIds.push(node.id);
    if (kinds.has(node.type ?? '') && !node.data.ignored) runnableIds.push(node.id);
  }
  const total = nodes.length;
  const targets = nodes.filter(node => node.type === 'prompt' || node.type === 'llmText');
  const textTargetId = targets.length === 1 ? targets[0].id : undefined;
  const reverseAvailable = !!textTargetId && imageIds.length > 0;
  const allIgnored = total > 0 && nodes.every(node => node.data.ignored);
  // 现有打包入口只接收未入组的普通顶层节点，避免展示会无声失效的动作。
  const groupable = nodes.filter(node => node.type !== 'group' && !node.parentId && !node.data.storyTile && !node.data.storyboardGroup);
  const canGroup = groupable.length >= 2 && groupable.length === total;
  const canUngroup = nodes.some(node => node.type === 'group');
  const canTailSequence = total >= 2 && imageIds.length === total;
  const saveCount = new Set([...mediaIds, ...textIds]).size;
  const actions: MultiSelectAction[] = [];
  const add = (id: MultiSelectActionId, count = total) => actions.push({ id, count });
  if (total >= 2) {
    add('smartArrange'); add('align');
    if (runnableIds.length) add('run', runnableIds.length);
    add('ignore'); add('duplicate');
    if (canGroup) add('group');
    if (canUngroup) add('ungroup', nodes.filter(node => node.type === 'group').length);
    // 通用保存入口始终存在；没有可保存内容时由工具条禁用，并解释原因。
    add('save', saveCount);
    if (imageIds.length) { add('assets', imageIds.length); add('batchEdit', imageIds.length); }
    if (canTailSequence) add('tailSequence', total);
    if (reverseAvailable) add('reverse', imageIds.length);
    add('delete');
  }
  return { total, imageIds, mediaIds, textIds, runnableIds, textTargetId, reverseAvailable, allIgnored, canGroup,
    canUngroup, canTailSequence, allImages: total > 0 && imageIds.length === total, saveCount, actions };
}

/** 所选终点仍调用既有 runFlow；这里只排序，未选中的下游不会被额外运行。 */
export function selectedRunOrder(nodes: readonly AppNode[], edges: readonly { source: string; target: string }[],
  selectedIds: readonly string[], runnableKinds: readonly string[]): string[] {
  const byId = new Map(nodes.map(node => [node.id, node])), selected = new Set(selectedIds), kinds = new Set(runnableKinds);
  const expand = (id: string, path = new Set<string>()) => {
    if (path.has(id)) return;
    const node = byId.get(id);
    if (!node || node.data.ignored || node.type !== 'group') return;
    path.add(id);
    for (const member of nodes) if (member.parentId === id) { selected.add(member.id); expand(member.id, path); }
    path.delete(id);
  };
  for (const id of selectedIds) expand(id);
  const seen = new Set<string>(), order: string[] = [];
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = byId.get(id);
    if (!node || node.data.ignored) return;
    for (const edge of edges) if (edge.target === id) visit(edge.source);
    if (node.type === 'group') for (const member of nodes) if (member.parentId === id) visit(member.id);
    if (selected.has(id) && kinds.has(node.type ?? '')) order.push(id);
  };
  for (const id of selectedIds) visit(id);
  return order;
}

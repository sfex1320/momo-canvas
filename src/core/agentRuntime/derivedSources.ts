import type { AppNode } from '../types';
import { nodePreviewMedia } from '../nodePreview';
/** 交付核验只读真实来源；组按原画布阅读顺序展开，不能加载整套节点执行器。 */
export function readAgentDerivedSources(nodes: readonly AppNode[], edges: readonly { source: string; target: string }[], nodeId: string, media: 'image' | 'video' | 'audio'): string[] {
  const result: string[] = [];
  const visit = (id: string, path: Set<string>) => {
    if (path.has(id)) throw Error('来源连线存在循环，无法核对');
    const n = nodes.find(v => v.id === id); if (!n || n.data.ignored) return;
    const next = new Set([...path, id]);
    if (n.type === 'group') { nodes.filter(v => v.parentId === id).sort((a,b) => a.position.y-b.position.y || a.position.x-b.position.x).forEach(v => visit(v.id,next)); return; }
    if (n.type === 'comfy' && media === 'video') { result.push(...(Array.isArray(n.data.videoResults) ? n.data.videoResults.filter((v): v is string => typeof v === 'string' && !!v) : [])); return; }
    if (media === 'audio') { const src = n.type === 'audio' ? n.data.src : n.type === 'audioGen' ? n.data.resultUrl : undefined; if (typeof src === 'string' && src) result.push(src); return; }
    const preview = nodePreviewMedia(n); if (preview?.kind === media) result.push(preview.src);
  };
  edges.filter(e => e.target === nodeId).forEach(e => visit(e.source,new Set([nodeId])));
  return result;
}

import type { VectorRebuildDraft } from '../types';
import { useBoard } from '../stores/boardStore';
import { localAssetPath } from '../services/assetFiles';
import { requireActiveDraft } from './store';

/** 导出不能覆盖画布引用的媒体；包括已保留原图、候选、其他节点和历史版本。 */
export function assertVectorExportDestination(destination: string, draft: VectorRebuildDraft): void {
  requireActiveDraft(draft);
  const key = (path: string) => path.replace(/\\/g, '/').toLowerCase();
  const target = key(destination), seen = new Set<object>();
  function visit(value: unknown): void {
    if (typeof value === 'string') {
      const path = localAssetPath(value);
      if (path && key(path) === target) throw Error('导出目标正在被画布引用，请另存新文件以保留原图和版本');
    } else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      for (const child of Object.values(value)) visit(child);
    }
  }
  visit(draft);
  visit(useBoard.getState().boards);
  visit(useBoard.getState().nodes);
}

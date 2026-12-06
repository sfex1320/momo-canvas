/** 已落定的本地编辑成品收录；图库失败不回滚用户已经完成的编辑。 */
import { useAssets } from './stores/assetStore';
import { useBoard } from './stores/boardStore';
import { pushError } from './stores/uiStore';
import { nodeMainImage } from './nodeImages';

type EditImage = { nodeId: string; src: string; name?: string; slot?: string };
type LandingInput = {
  boardId: string;
  operation: string;
  source: string;
  kind?: "image" | "vector";
  outputs: EditImage[];
  groupId?: string;
  assertCurrent?: () => void;
};

export async function collectLocalEditLanding(input: LandingInput): Promise<void> {
  for (const [index, output] of input.outputs.entries()) {
    const current = () => {
      input.assertCurrent?.();
      const state = useBoard.getState(), board = state.activeId === input.boardId ? state : state.boards[input.boardId];
      const node = board?.nodes.find(node => node.id === output.nodeId);
      if (!node || nodeMainImage(node,board.nodes,board.edges) !== output.src)
        throw new DOMException('编辑成品已变化，停止旧结果收录', 'AbortError');
      return node;
    };
    try {
      current();
      const saved = await useAssets.getState().collect({
        src: output.src, kind: input.kind ?? 'image', boardId: input.boardId, nodeId: output.nodeId,
        name: output.name, model: input.operation, deduplicate: true,
        prompt: [input.source, input.operation, output.name].filter(Boolean).join(' · '),
        group: input.groupId ? { groupId: input.groupId, groupLabel: `${input.source} · ${input.operation}`, groupKind: 'generation', groupSlot: output.slot ?? `result-${index + 1}`, groupCover: index === 0 } : undefined,
      }, { assertCurrent: () => { current(); } });
      const node = current();
      if (!saved) throw Error('资产库未返回已收录的成品');
      const detail = typeof node.data.reportDetail === 'string' ? node.data.reportDetail : '';
      if (!detail.includes('已存入资产库')) useBoard.getState().updateData(output.nodeId,
        { reportDetail: [detail, '已存入资产库'].filter(Boolean).join('\n') }, { boardId: input.boardId, result: true });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError' || error instanceof Error && error.name === 'AbortError') continue;
      pushError(`${input.operation}收录`, `成品已完成，资产库收录失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

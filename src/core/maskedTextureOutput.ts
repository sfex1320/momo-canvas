import { nodeMainImage } from './nodeImages';
import { estimateNodeSize, findNodePlacement, nodePlacementRects } from './nodePlacement';
import { useBoard } from './stores/boardStore';
import { pushError } from './stores/uiStore';
import { errMsg, uid } from './utils';

export function textureSource(id: string) {
  const board = useBoard.getState(), node = board.nodes.find(n => n.id === id);
  return board.loaded && node?.data.status !== 'running' && !board.archived[board.activeId] ? nodeMainImage(node, board.nodes, board.edges) : undefined;
}

export async function saveMaskedTexture(id: string, boardId: string, original: string, url: string, dims: {w: number; h: number}, name: string, model: string) {
  const board = useBoard.getState();
  if (board.activeId !== boardId || textureSource(id) !== original) throw Error('原图已更改，请重新打开去纹理');
  const source = nodePlacementRects(board.nodes).find(n => n.id === id)!;
  const size = estimateNodeSize({type: 'image', data: {dims}});
  const position = findNodePlacement({nodes: board.nodes, size, direction: 'down', anchor: {x: source.x + source.width + 80, y: source.y}});
  const resultId = 'n_' + uid(8);
  board.insertFragment([{id: resultId, type: 'image', position, data: {src: url, name, model, dims, status: 'done', resultEngine: 'maskedTexture'}}],
    [{id: 'e_' + uid(8), source: id, target: resultId, sourceHandle: 'out', targetHandle: 'in'}], {expectedBoardId: boardId, preserveSelection: true});
  try {
    const { useAssets } = await import('./stores/assetStore');
    const assertCurrent = () => {
      const current = useBoard.getState();
      if (current.activeId !== boardId || !current.nodes.some(n => n.id === resultId && n.data.src === url)) throw new DOMException('成品已撤销或切换画布', 'AbortError');
    };
    assertCurrent();
    await useAssets.getState().collect({src: url, kind: 'image', name, model, nodeId: resultId, boardId, deduplicate: true}, { assertCurrent });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) pushError('蒙版去纹理', '已生成画布节点，资产收录失败：' + errMsg(error));
  }
}

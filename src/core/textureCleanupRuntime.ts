import { checkImageSize, loadImage } from './imagePixels';
import { nodeMainImage } from './nodeImages';
import { estimateNodeSize, findNodePlacement, nodePlacementRects } from './nodePlacement';
import { useBoard } from './stores/boardStore';
import { pushError } from './stores/uiStore';
import type { TextureMethod, TextureStrength } from './textureCleanup';
import type { AppNode } from './types';
import { errMsg, uid } from './utils';

export type TextureLineChoice = { id: string; src: string };
export type TextureLineInput = TextureLineChoice | 'learned';
type Board = ReturnType<typeof useBoard.getState>;

export function textureCanvasLines(id: string, nodes: Board['nodes'], edges: Board['edges']) {
  const source = nodeMainImage(nodes.find(node => node.id === id), nodes, edges);
  return nodes.flatMap((node, index) => {
    if (node.id === id || node.hidden || node.data.status === 'running' || node.type === 'vectorize' || node.type === 'director') return [];
    const src = nodeMainImage(node, nodes, edges);
    if (!src || src === source || /^data:image\/svg\+xml/i.test(src)) return [];
    const name = typeof node.data.name === 'string' && node.data.name.trim()
      ? node.data.name.trim() : node.type === 'imageGen' ? '生成图像' : '图片';
    return [{ id: node.id, src, label: name + ' · ' + (index + 1) }];
  });
}

type Result = { urls: string[]; width: number; height: number; identitySize?: {w: number; h: number}; lineSize?: {w: number; h: number}; sourceTone?: string };

async function processImage(src: string, method: TextureMethod, strength: TextureStrength, signal: AbortSignal, identity: boolean, toneFromSource: boolean, line?: TextureLineInput): Promise<Result> {
  signal.throwIfAborted();
  const image = await loadImage(src);
  signal.throwIfAborted();
  checkImageSize(image.naturalWidth, image.naturalHeight, '纹理处理支持单边 8192 像素、总计 2400 万像素以内的图片');
  const ratio = method === 'smooth' ? 1 : Math.min(1, 1536 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * ratio)), height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const bitmap = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
  let lineBitmap: ImageBitmap | undefined;
  try {
    signal.throwIfAborted();
    if (line) {
      const lineSrc = line === 'learned' ? await (await import('./textureNativeLine')).generateNativeLine(image, signal) : line.src;
      const guide = await loadImage(lineSrc);
      signal.throwIfAborted();
      const w = guide.naturalWidth, h = guide.naturalHeight;
      checkImageSize(w, h, '画布线稿支持单边 8192 像素、总计 2400 万像素以内的图片');
      if (Math.abs(w * image.naturalHeight / (h * image.naturalWidth) - 1) > .01) {
        throw Error(`所选线稿 ${w}×${h} 与原图 ${image.naturalWidth}×${image.naturalHeight} 的宽高比不一致，请选择相同构图比例的线稿`);
      }
      const scale = Math.min(1, 1536 / Math.max(w, h));
      lineBitmap = await createImageBitmap(guide, {resizeWidth: Math.max(1, Math.round(w * scale)),
        resizeHeight: Math.max(1, Math.round(h * scale)), resizeQuality:'high'});
      signal.throwIfAborted();
    }
    const worker = new Worker(new URL('./textureCleanupWorker.ts', import.meta.url), { type: 'module' });
    let cancel: (() => void) | undefined;
    try {
      return await new Promise<Result>((resolve, reject) => {
        cancel = () => reject(new DOMException('已取消纹理处理', 'AbortError'));
        signal.addEventListener('abort', cancel, { once: true });
        worker.onerror = () => reject(Error('无法运行本地纹理处理'));
        worker.onmessageerror = () => reject(Error('无法读取纹理处理结果'));
        worker.onmessage = event => {
          if (event.data.error) reject(Error(event.data.error));
          else resolve(event.data as Result);
        };
        worker.postMessage({ bitmap, method, strength, identity, toneFromSource, lineBitmap }, lineBitmap ? [bitmap,lineBitmap] : [bitmap]);
      });
    } finally {
      if (cancel) signal.removeEventListener('abort', cancel);
      worker.terminate();
    }
  } finally {
    bitmap.close();
    lineBitmap?.close();
  }
}

/** 只使用能按当前结果地址核对的生成记录；节点上正在编辑的草稿可能属于下一张图。 */
export function textureSourceDescription(id: string): string {
  const board=useBoard.getState(), node=board.nodes.find(item=>item.id===id);
  const src=nodeMainImage(node,board.nodes,board.edges);
  if (!src) return '';
  const descriptions=new Set<string>();
  for(const item of node?.type==='imageGen'?[node]:board.nodes) {
    if(item.type!=='imageGen')continue;
    const history=item.data.history;
    if(!Array.isArray(history))continue;
    for(const entry of history) {
      if(!entry || !Array.isArray(entry.results) || !entry.results.includes(src) || typeof entry.prompt!=='string')continue;
      const value=entry.prompt.trim();
      if(value)descriptions.add(value);
    }
  }
  if(descriptions.size!==1)return '';
  const value=[...descriptions][0];
  return value.length<=1200?value:'';
}
export async function createTextureOutput(id: string, method: TextureMethod, strength: TextureStrength, prompt: string, signal: AbortSignal, identity = false, toneFromSource = false, line?: TextureLineInput) {
  if (method !== 'guides') line = undefined;
  const initial = useBoard.getState(), boardId = initial.activeId;
  const src = nodeMainImage(initial.nodes.find(n => n.id === id), initial.nodes, initial.edges);
  if (!src || !initial.loaded) throw Error('请选择已加载的原图');
  function current() {
    signal.throwIfAborted();
    const board = useBoard.getState(), node = board.nodes.find(n => n.id === id);
    if (!board.loaded || board.activeId !== boardId || !node || node.data.status === 'running' || nodeMainImage(node, board.nodes, board.edges) !== src) {
      throw new DOMException('原画布或原图已变化', 'AbortError');
    }
    if (line && line !== 'learned' && !textureCanvasLines(id, board.nodes, board.edges).some(item => item.id === line.id && item.src === line.src)) {
      throw Error('所选画布线稿已变化，请重新选择');
    }
    return board;
  }
  current();
  const { urls, width, height, identitySize, lineSize, sourceTone } = await processImage(src, method, strength, signal, identity, toneFromSource, line);
  const board = current(), absolute = nodePlacementRects(board.nodes).find(r => r.id === id)!;
  const dims = { w: width, h: height }, size = estimateNodeSize({ type: 'image', data: { dims } });
  const gap = 80, guides = method === 'guides';
  const genSize = estimateNodeSize({ type: 'imageGen' });
  const position = findNodePlacement({ nodes: board.nodes, direction: 'down',
    anchor: { x: absolute.x + absolute.width + gap, y: absolute.y },
    size: guides ? { width: size.width + gap + genSize.width, height: Math.max(genSize.height, size.height * urls.length + gap * (urls.length - 1)) } : size });
  const edge = (source: string, target: string) => ({ id: 'e_' + uid(8), source, target, sourceHandle: 'out', targetHandle: 'in' });
  const names = guides ? [...(identity ? ['原图外观参考'] : []), '光影色稿', line === 'learned' ? '本机精简线稿' : line ? '画布线稿' : '结构线稿'] : ['保边柔化'];
  const nodes: AppNode[] = urls.map((url, i) => ({ id: 'n_' + uid(8), type: 'image',
    position: { x: position.x, y: position.y + i * (size.height + gap) },
    data: { name: names[i], model: names[i], src: url, dims: identitySize && i === 0 ? identitySize : lineSize && i === urls.length - 1 ? lineSize : dims, status: 'done' } }));
  const edges = nodes.map((node, index) => edge(line && line !== 'learned' && index === urls.length - 1 ? line.id : id, node.id));
  if (guides) {
    const genId = 'n_' + uid(8);
    edges.push(...nodes.map(node => edge(node.id, genId)));
    nodes.push({ id: genId, type: 'imageGen', position: { x: position.x + size.width + gap, y: position.y },
      data: { status: 'idle', name: identity ? '三参考去纹理重绘' : '双参考去纹理重绘', prompt: sourceTone ? sourceTone + '\n' + prompt : prompt, count: 1, parallel: 1, results: [], picked: 0, size: 'default', newConversation: true } });
  }
  board.insertFragment(nodes, edges, { expectedBoardId: boardId, preserveSelection: true });
  if (!guides) {
    const resultId = nodes[0].id;
    try {
      const { useAssets } = await import('./stores/assetStore');
      const assertCurrent = () => {
        if (!current().nodes.some(node => node.id === resultId && node.data.src === urls[0])) throw new DOMException('成品已更改', 'AbortError');
      };
      assertCurrent();
      await useAssets.getState().collect({ src: urls[0], kind: 'image', name: names[0], model: names[0], nodeId: resultId, boardId, deduplicate: true }, { assertCurrent });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) pushError('保边柔化收录', '画布已生成，资产收录失败：' + errMsg(error));
    }
  }
  return nodes.map(node => node.id);
}


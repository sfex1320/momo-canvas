import type {ModelCard, ModelRole, QuickElementItem, QuickElementJob, QuickElementResult} from './types';
import {useBoard} from './stores/boardStore';
import {useAssets} from './stores/assetStore';
import {providersOfRole, resolveModelCard, splitModelKey} from './stores/settingsStore';
import {useUsage} from './stores/usageStore';
import {nodeMainImage} from './nodeEdit';
import {assetUrl, assetToDataUrl, fetchBytes} from './services/assetFiles';
import {loadImg, chromaKey} from './maskCanvas';
import {chatStream} from './services/llm';
import {chatCaps} from './modelMeta';
import {generateImage} from './imageGeneration';
import {estimateCost} from './pricing';
import {budgetGate} from './capability/budget';
import {beginTask, endTask, abortNode, acquireSlot} from './runControl';
import {errMsg, parseJsonLoose, sanitizeFilename, uid, isTauri} from './utils';
import {inspectElementPixels, quickElementFingerprint, quickElementReady, quickElementRequest, quickElementTargets, runQuickQueue, quickElementMeetsSize, quickElementPixelBox} from './quickElementRules';

const tasks = new Set<string>();
const taskId = (job: QuickElementJob) => `quick-elements:${job.id}`;
export const quickElementsBusy = (id: string) => tasks.has(id);
export const stopQuickElements = (job: QuickElementJob) => abortNode(taskId(job));

function locate(job: QuickElementJob) {
  const state = useBoard.getState();
  return (state.activeId === job.boardId ? state.nodes : state.boards[job.boardId]?.nodes ?? [])
    .find(node => node.id === job.sourceNodeId);
}
export function latestQuickElements(job: QuickElementJob): QuickElementJob {
  return (locate(job)?.data as {quickElementJob?: QuickElementJob})?.quickElementJob ?? job;
}
function current(job: QuickElementJob, active = true) {
  const latest = (locate(job)?.data as {quickElementJob?: QuickElementJob})?.quickElementJob;
  return (!active || useBoard.getState().activeId === job.boardId) && !!locate(job) &&
    nodeMainImage(locate(job)) === job.sourceSrc && latest?.id === job.id && latest.revision === job.revision;
}
function save(job: QuickElementJob) {
  useBoard.getState().updateData(job.sourceNodeId, {quickElementJob: job}, {result: true});
}
export async function newQuickElements(sourceNodeId: string, src: string, signal: AbortSignal): Promise<QuickElementJob> {
  const state = useBoard.getState(), boardId = state.activeId;
  const guard = () => {
    signal.throwIfAborted();
    const s = useBoard.getState();
    if (s.activeId !== boardId || nodeMainImage(s.nodes.find(n => n.id === sourceNodeId)) !== src)
      throw Error('原图或画布已变化，请使用当前原图重新开始');
  };
  guard();
  const image = await loadImg(src); guard();
  const existing = (useBoard.getState().nodes.find(n => n.id === sourceNodeId)?.data as {quickElementJob?: QuickElementJob})?.quickElementJob;
  if (existing?.sourceSrc === src) {
    if (existing.sourceNodeId !== sourceNodeId || existing.boardId !== boardId) {
      // 复制图片/画布时独立任务归属；可复用素材，但不能编辑原件或认领原件发布节点。
      const independent = (result: QuickElementResult) => ({...result, publishedNodeId: undefined});
      const copy: QuickElementJob = {...existing, id: `quick_${uid(12)}`, boardId, sourceNodeId, revision: 0, planError: undefined,
        items: existing.items.map(item => ({...item, status: item.status === 'running' ? 'stopped' : item.status,
          result: item.result ? independent(item.result) : undefined, previousResults: item.previousResults?.map(independent)}))};
      save(copy); return copy;
    }
    if (!tasks.has(existing.id) && existing.items.some(i => i.status === 'running')) {
      const restored: QuickElementJob = {...existing, revision: existing.revision + 1, items: existing.items.map(i => i.status === 'running' ? {...i, status: 'stopped'} : i)};
      save(restored); return restored;
    }
    return existing;
  }
  const job: QuickElementJob = {version: 1, id: `quick_${uid(12)}`, boardId, sourceNodeId, sourceSrc: src,
    sourceSize: {width: image.naturalWidth, height: image.naturalHeight}, revision: 0, requirements: '',
    config: {resolution: '2K', quality: 'auto', view: 'original'}, items: []};
  save(job); return job;
}
export function editQuickElements(input: QuickElementJob, patch: Partial<QuickElementJob>) {
  if (quickElementsBusy(input.id) || !current(input)) throw Error('请等待当前任务结束，并使用最新原图草稿');
  const job = {...input, ...patch, revision: input.revision + 1}; save(job); return job;
}
function strictCard(role: ModelRole, key?: string): ModelCard {
  if (key) {
    const {pid, model} = splitModelKey(key), provider = providersOfRole(role).find(p => p.id === pid);
    if (!provider || (model && !provider.models[role]?.models.includes(model)))
      throw Error('所选模型已不可用，请重新选择；未改用默认模型');
  }
  return {...resolveModelCard(role, key)};
}
async function storeImage(job: QuickElementJob, src: string, name: string, slot: string, prompt?: string, model?: string) {
  const item = await useAssets.getState().collect({src, kind: 'image', name, boardId: job.boardId, nodeId: job.sourceNodeId,
    prompt, model, group: {groupId: job.id, groupLabel: '元素快速拆件', groupKind: 'generation', groupSlot: slot}});
  if (!item) throw Error('素材保存失败，未标记为已完成');
  return assetUrl(item.path);
}

/** 视觉模型只给可修改的拆件清单，确认执行前不调用绘画模型。 */
export async function planQuickElements(input: QuickElementJob, onProgress: (message: string) => void) {
  if (!current(input) || tasks.has(input.id)) throw Error('原图已变化或有任务正在运行');
  if (input.items.length) throw Error('已有拆件计划，请先清空计划或在现有清单中调整');
  const card = strictCard('chat', input.recognitionModelId);
  if (!chatCaps(card).vision) throw Error('请选择支持识图的对话模型');
  const gate = budgetGate(estimateCost(card.model, {inTok: 5000, outTok: 2500}), '识别元素拆件清单');
  if (gate.block) throw Error(gate.block);
  const signal = beginTask(taskId(input), '识别元素拆件清单'); tasks.add(input.id);
  const unsubscribe = useBoard.subscribe(() => {if (!current(input)) stopQuickElements(input);});
  const started = Date.now();
  try {
    onProgress('正在识别独立素材与组合范围…');
    const reference = await assetToDataUrl(input.sourceSrc); signal.throwIfAborted();
    const response = await chatStream(card, [{role: 'user', images: [reference], text:
      `规划此图的独立素材。用户拆件要求：${input.requirements || '标题、主体、边框与主要装饰分别列出，完整对象优先。'}`}],
    {signal, system: '只返回JSON：{"elements":[{"name":"名称","role":"subject|text|logo|decoration","description":"保留与补齐要求","box":[x,y,w,h],"text":"可读文字原文"}]}。坐标全部归一化0..1，最多16项。按用户要求组合装饰，不把每片叶子强制拆开。背景不要列；框完整包住元素。不拆主体表面的标签、纹理和高光。文字读不清则text留空，不猜字。'});
    signal.throwIfAborted(); if (!current(input)) throw Error('原图已变化，识别结果未写回');
    const raw = parseJsonLoose(response.text) as {elements?: Array<Record<string, unknown>>} | null;
    const items: QuickElementItem[] = (Array.isArray(raw?.elements) ? raw.elements : []).slice(0, 16).flatMap(value => {
      if (!value || !Array.isArray(value.box) || value.box.length !== 4) return [];
      const [x, y, w, h] = value.box.map(Number);
      if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || x >= 1 || y >= 1 || w <= 0 || h <= 0) return [];
      const role = String(value.role);
      if (!['subject', 'text', 'logo', 'decoration'].includes(role)) return [];
      return [{id: uid(10), name: String(value.name ?? '').trim() || '待确认元素', role: role as QuickElementItem['role'],
        description: String(value.description ?? '').trim(), text: typeof value.text === 'string' ? value.text : undefined,
        box: [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)], selected: true, status: 'idle'}];
    });
    if (!items.length) throw Error('没有有效拆件清单，可换识图模型或手动添加');
    // 最终写回会推进草稿版本；停止监听，避免将本任务的写回误判为外部修改。
    unsubscribe();
    useUsage.getState().record(card, {ok: true, durMs: Date.now() - started});
    const job = {...input, items, planError: undefined, revision: input.revision + 1}; save(job); return job;
  } catch (error) {
    unsubscribe();
    if (current(input, false)) save({...input, revision: input.revision + 1, planError: signal.aborted ? undefined : errMsg(error).slice(0, 500)});
    if (!signal.aborted) useUsage.getState().record(card, {ok: false, durMs: Date.now() - started});
    throw error;
  } finally {unsubscribe(); tasks.delete(input.id); endTask(taskId(input));}
}

export function quoteQuickElements(job: QuickElementJob, ids?: string[], failuresOnly = false) {
  const items = quickElementTargets(job, ids, failuresOnly);
  if (!items.length) throw Error('请勾选需要处理的元素');
  const cards = new Map(items.map(item => [item.id, strictCard('image', {...job.config, ...item.config}.modelId)]));
  const cost = [...cards.values()].reduce((total, card) => total + estimateCost(card.model, {images: 1}), 0);
  return {ids: items.map(i => i.id), cards, cost, revision: job.revision,
    models: [...new Set([...cards.values()].map(c => `${c.name} · ${c.model}`))]};
}

async function inspectResult(job: QuickElementJob, item: QuickElementItem, src: string, rawSrc: string,
  method: QuickElementResult['method'], requestedSize?: string, requestedResolution?: string, model?: string): Promise<QuickElementResult> {
  const image = await loadImg(src), width = image.naturalWidth, height = image.naturalHeight;
  if (width * height > 24_000_000 || Math.max(width, height) > 8192) throw Error('原始素材已保留，但超过8192像素或2400万像素的检查范围');
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
  const alpha = inspectElementPixels(ctx.getImageData(0, 0, width, height).data, width, height);
  const config = {...job.config, ...item.config};
  // 目标像素按比例/面积档计算；实际采用尺寸另行报告。绝不插值填大画板冒充达标。
  const meetsTarget = quickElementMeetsSize({w: width, h: height}, requestedSize, config.resolution,
    {w: item.box[2] * job.sourceSize.width, h: item.box[3] * job.sourceSize.height});
  const notice = meetsTarget ? undefined : `目标 ${requestedSize ?? config.resolution}，实际 ${width}×${height}。可更换模型、连接超清放大，或明确接受当前像素。`;
  return {src, rawSrc, width, height, alpha, method, model, requestedSize, requestedResolution, meetsTarget, notice,
    inputFingerprint: quickElementFingerprint(job, item)};
}

export async function runQuickElements(input: QuickElementJob, ids: string[], action: 'crop' | 'redraw' | 'clean',
  onProgress: (message: string) => void, quote?: ReturnType<typeof quoteQuickElements>) {
  if (!current(input) || tasks.has(input.id)) throw Error('原图已变化或有任务正在运行');
  const targets = quickElementTargets(input, ids);
  if (!targets.length) throw Error('请选择至少一个元素');
  if (action === 'redraw' && (!quote || quote.revision !== input.revision || targets.some(i => !quote.cards.has(i.id))))
    throw Error('请按当前清单重新确认批量重绘');
  if (action === 'redraw') {
    const gate = budgetGate(quote!.cost, '元素批量重绘', {skipPerRunCap: true, billing: [...quote!.cards.values()].every(c => c.protocol === 'codex') ? 'subscription' : undefined});
    if (gate.block) throw Error(gate.block);
  }
  let job = input;
  const signal = beginTask(taskId(input), '元素快速拆件'); tasks.add(input.id);
  const unsubscribe = useBoard.subscribe(() => {if (!current(job)) stopQuickElements(job);});
  const attempt = uid(10);
  const commit = (id: string, status: QuickElementItem['status'], result?: QuickElementResult, error?: unknown) => {
    if (!current(job, false)) return;
    job = {...job, revision: job.revision + 1, items: job.items.map(item => item.id !== id ? item : {...item, status,
      error: error ? errMsg(error).slice(0, 500) : undefined, ...(result ? {result, previousResults: item.result ? [...(item.previousResults ?? []), item.result].slice(-8) : item.previousResults} : {})})};
    save(job);
  };
  try {
    const reference = action === 'redraw' ? await assetToDataUrl(input.sourceSrc) : '';
    signal.throwIfAborted();
    await runQuickQueue(targets.map(i => i.id), signal, async id => {
      const item = targets.find(i => i.id === id)!, config = {...input.config, ...item.config};
      onProgress(`${action === 'redraw' ? '重绘' : action === 'crop' ? '提取' : '抠除外缘底色'} ${targets.indexOf(item) + 1}/${targets.length}：${item.name}`);
      signal.throwIfAborted();
      if (action === 'clean') {
        if (!item.result || item.result.inputFingerprint !== quickElementFingerprint(input, item)) throw Error('请先生成或提取当前元素');
        const png = await chromaKey(item.result.src, {edgeConnected: true, tolerance: 24, soft: 16});
        signal.throwIfAborted();
        const src = await storeImage(input, png, `${item.name} 抠底候选`, `${attempt}:${id}:clean`);
        return inspectResult(input, item, src, item.result.rawSrc, item.result.method, item.result.requestedSize, item.result.requestedResolution, item.result.model);
      }
      const source = await loadImg(input.sourceSrc), crop = quickElementPixelBox(item.box, input.sourceSize);
      const canvas = document.createElement('canvas'); canvas.width = crop.w; canvas.height = crop.h;
      canvas.getContext('2d')!.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
      const cropSrc = canvas.toDataURL('image/png');
      signal.throwIfAborted();
      if (action === 'crop') {
        const src = await storeImage(input, cropSrc, `${item.name} 原像素提取`, `${attempt}:${id}:crop`);
        return inspectResult(input, item, src, src, 'crop', config.resolution === 'original' ? `${crop.w}x${crop.h}` : undefined);
      }
      const card = quote!.cards.get(id)!;
      const gate = budgetGate(estimateCost(card.model, {images: 1}), '重绘一件元素', {billing: card.protocol === 'codex' ? 'subscription' : undefined});
      if (gate.block) throw Error(gate.block);
      const req = quickElementRequest(card, config, item, input.sourceSize);
      const release = await acquireSlot(signal), started = Date.now(); let received = false;
      let sent: {requestedSize?: string; requestedResolution?: string} = {};
      try {
        const results = await generateImage(card, {...req, prompt: `${req.prompt}\n整体拆件要求：${input.requirements}`, refImages: [reference, cropSrc],
          signal, onRequestSpec: value => {sent = value;}});
        if (!results[0]) throw Error('模型未返回元素素材');
        received = true; useUsage.getState().record(card, {ok: true, images: results.length, durMs: Date.now() - started});
        // 即使切画布/换图，在途付费结果仍入原画布资产；停止后不会写成成功项。
        const rawSrc = await storeImage(input, results[0], `${item.name} 模型原始素材`, `${attempt}:${id}:raw`, req.prompt, card.model);
        signal.throwIfAborted();
        const result = await inspectResult(input, item, rawSrc, rawSrc, 'redraw', req.size, sent.requestedResolution, card.model);
        if (sent.requestedSize && sent.requestedSize !== req.size) result.notice = `通道实际采用 ${sent.requestedSize}；${result.notice ?? `返回 ${result.width}×${result.height}，请核对内容。`}`;
        return result;
      } catch (error) {
        if (!received) useUsage.getState().record(card, {ok: false, durMs: Date.now() - started});
        throw error;
      } finally {release();}
    }, commit);
    return job;
  } finally {unsubscribe(); tasks.delete(input.id); endTask(taskId(input));}
}

export async function applyQuickElementMask(input: QuickElementJob, id: string, png: string) {
  const item = input.items.find(i => i.id === id);
  if (!item?.result || !current(input) || tasks.has(input.id) || item.result.inputFingerprint !== quickElementFingerprint(input, item)) throw Error('图层或原图已变化，请重新打开蒙版');
  const previous = item.result;
  const image = await loadImg(png);
  if (image.naturalWidth !== previous.width || image.naturalHeight !== previous.height) throw Error('蒙版必须保持素材原始像素尺寸');
  const src = await storeImage(input, png, `${item.name} 精修透明素材`, `${uid(10)}:${id}:mask`);
  const result = await inspectResult(input, item, src, previous.rawSrc, previous.method, previous.requestedSize, previous.requestedResolution, previous.model);
  if (!current(input)) throw Error('草稿已变化，精修素材仅保留在资产库');
  return editQuickElements(input, {items: input.items.map(i => i.id === id ? {...i, result, previousResults: [...(i.previousResults ?? []), previous].slice(-8)} : i)});
}

export function publishQuickElements(input: QuickElementJob, ids?: string[]) {
  if (!current(input) || tasks.has(input.id)) throw Error('请等待任务结束，并使用最新草稿');
  const targets = quickElementTargets(input, ids);
  if (!targets.length || targets.some(i => !quickElementReady(input, i))) throw Error('请逐件检查透明边缘、完整性和真实像素，并确认结果');
  const state = useBoard.getState(), source = locate(input)!;
  const parent = source.parentId ? state.nodes.find(n => n.id === source.parentId) : undefined;
  const position = {x: source.position.x + (parent?.position.x ?? 0), y: source.position.y + (parent?.position.y ?? 0)};
  const items = input.items.map(item => {
    if (!targets.includes(item)) return item;
    const result = item.result!, existing = state.nodes.find(n => n.id === result.publishedNodeId);
    if (existing) return item;
    const index = input.items.indexOf(item);
    const publishedNodeId = state.addNode('image', {x: position.x + 420 + index % 3 * 360, y: position.y + Math.floor(index / 3) * 400},
      {src: result.src, name: item.name, status: 'done', elemMeta: {role: item.role, text: item.text},
        quickElementSource: {sourceNodeId: input.sourceNodeId, itemId: item.id, width: result.width, height: result.height, method: result.method}});
    return {...item, result: {...result, publishedNodeId}};
  });
  return editQuickElements(input, {items});
}

export function connectQuickElementEnhance(input: QuickElementJob, id: string) {
  if (!current(input) || tasks.has(input.id)) throw Error('请等待当前任务结束');
  const item = input.items.find(i => i.id === id);
  if (!item?.result || item.result.alpha.kind !== 'transparent' || item.result.inputFingerprint !== quickElementFingerprint(input, item)) throw Error('请先获得当前元素的透明素材');
  const state = useBoard.getState(), source = locate(input)!;
  const parent = source.parentId ? state.nodes.find(n => n.id === source.parentId) : undefined;
  const x = source.position.x + (parent?.position.x ?? 0), y = source.position.y + (parent?.position.y ?? 0);
  const imageId = state.addNode('image', {x: x + 420, y: y + 440}, {src: item.result.src, name: `${item.name} 超分输入`, status: 'done'});
  const enhanceId = state.addNode('enhanceLocal', {x: x + 820, y: y + 440}, {target: '4k', name: `${item.name} 超清放大`});
  state.onConnect({source: imageId, target: enhanceId, sourceHandle: 'out', targetHandle: 'in'});
  return enhanceId;
}

export async function downloadQuickElements(input: QuickElementJob, ids?: string[]) {
  const items = quickElementTargets(input, ids);
  if (!current(input) || tasks.has(input.id) || !items.length || items.some(i => !quickElementReady(input, i))) throw Error('请确认每件素材后下载');
  const {default: JSZip} = await import('jszip'); const zip = new JSZip();
  const manifest = [];
  for (const [index, item] of items.entries()) {
    const r = item.result!, filename = `${String(index + 1).padStart(2, '0')}-${sanitizeFilename(item.name)}.png`;
    const image = await loadImg(r.src), canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; canvas.getContext('2d')!.drawImage(image, 0, 0);
    zip.file(filename, (await fetchBytes(canvas.toDataURL('image/png'))).bytes);
    manifest.push({name: item.name, filename, width: r.width, height: r.height, alpha: r.alpha, method: r.method,
      model: r.model, requestedSize: r.requestedSize, meetsTarget: r.meetsTarget, acceptedLowerResolution: !!r.allowLowerResolution});
  }
  zip.file('素材信息.json', JSON.stringify({sourceSize: input.sourceSize, items: manifest}, null, 2));
  const bytes = await zip.generateAsync({type: 'uint8array'});
  if (!current(input)) throw Error('原图或草稿已变化，请按当前结果重新下载');
  if (isTauri) {
    const {save: saveFile} = await import('@tauri-apps/plugin-dialog');
    const path = await saveFile({defaultPath: 'MOMO元素素材.zip', filters: [{name: '素材包', extensions: ['zip']}]});
    if (path) {const {writeFile} = await import('@tauri-apps/plugin-fs'); await writeFile(path, bytes);}
  } else {
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/zip'}));
    const link = document.createElement('a'); link.href = url; link.download = 'MOMO元素素材.zip'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

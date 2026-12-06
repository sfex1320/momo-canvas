import type { AppNode, GroupData, PosterFont, PosterText, QuickElementJob } from './types';
import type { ExportLayer } from './layering';
import { loadImg } from './maskCanvas';
import { mediaNodeWidth } from './imageInfo';
import { nodePreviewMedia } from './nodePreview';
import { layerOutputSize, layerRect } from './layerGeometry';

type Rect = { left: number; top: number; width: number; height: number };
type Prepared = { node: AppNode; layer: ExportLayer; width: number; height: number };
export type CanvasPsdLayers = { width: number; height: number; layers: ExportLayer[]; nodeIds: string[]; title: string; notices: string[]; resolutionNote?: string };

function size(width: number, height: number) {
  if (![width, height].every(v => Number.isSafeInteger(v) && v > 0) || Math.max(width, height) > 8192 || width * height > 24_000_000)
    throw Error('分层 PSD 尺寸须在单边 8192、总像素 2400 万的上限内');
}
function nameFor(node: AppNode, index: number) {
  const d = node.data, role = (d.elemMeta as { role?: string } | undefined)?.role;
  const value = typeof d.name === 'string' && d.name.trim() ? d.name : typeof d.title === 'string' && d.title.trim() ? d.title : undefined;
  const caption = d.caption as { text?: string } | undefined;
  if (typeof caption?.text === 'string' && caption.text.trim()) {
    const expression = value?.split(/[：:]/u)[0]?.trim(), copy = caption.text.replace(/\s+/g, ' ').trim();
    return (value?.includes(copy) ? value : expression && expression !== copy ? `${expression} · ${copy}` : copy).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
  }
  return ((value === '声明式背景' ? '背景' : value) ?? (node.type === 'note' || node.type === 'prompt' || node.type === 'llmText' ? (index ? '正文' : '标题') : role === 'logo' ? 'Logo' : role === 'subject' ? '主体' : role === 'text' ? '文字' : role === 'background' || index === 0 ? '背景' : '装饰')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || '图层';
}
function boxOf(node: AppNode) {
  const box = (node.data.elemMeta as { box?: unknown } | undefined)?.box;
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) return undefined;
  return [...box] as [number, number, number, number];
}
function textOf(node: AppNode) {
  if (node.type === 'llmText') return typeof node.data.result === 'string' ? node.data.result : '';
  return (node.type === 'note' || node.type === 'prompt') && typeof node.data.text === 'string' ? node.data.text : '';
}

async function sameImageSource(a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const local = /^(?:[A-Za-z]:[\\/]|\\\\|\/|asset:|file:|https?:\/\/asset\.localhost\/)/i;
  if (!local.test(a) || !local.test(b)) return false;
  const { localAssetPath } = await import('./services/assetFiles');
  const normalize = (src: string) => {
    const path = localAssetPath(src) ?? (src.startsWith('/') ? src : undefined);
    return path && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(path) ? path.replace(/\\/g, '/').toLowerCase() : path;
  };
  const path = normalize(a); return !!path && path === normalize(b);
}

/** 普通文字说明只取正文；便签框、工具条和流程控件不进入成品。 */
async function prepareText(node: AppNode, index: number, fonts: PosterFont[]): Promise<Prepared> {
  const value = textOf(node).replace(/\r\n?/g, '\n');
  if (!value.trim() || value.length > 12000) throw Error('文字说明为空或超过 12000 字，请选中实际成品文字');
  const font = [...fonts].sort((a, b) => Number(/YaHei|NotoSansCJK|PingFang|SimHei/i.test(b.postScriptName)) - Number(/YaHei|NotoSansCJK|PingFang|SimHei/i.test(a.postScriptName)))[0];
  const fontSize = 14, leading = 23, width = Math.max(40, Math.round(Number(node.measured?.width ?? (node.type === 'note' ? 240 : node.type === 'prompt' ? 290 : 300))));
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = 1;
  const ctx = canvas.getContext('2d'); if (!ctx) throw Error('无法创建文字说明画布');
  const fontCss = `${font?.style ?? 'normal'} ${font?.weight ?? 400} ${fontSize}px "${(font?.family ?? 'sans-serif').replace(/["\\\r\n]/g, '')}"`;
  if (font && typeof document.fonts?.load === 'function') await document.fonts.load(fontCss, value);
  ctx.font = fontCss;
  const lines: string[] = [];
  for (const paragraph of value.split('\n')) {
    let line = '';
    for (const char of paragraph) {
      if (line && ctx.measureText(line + char).width > width - 4) { lines.push(line); line = ''; }
      line += char;
    }
    lines.push(line);
  }
  canvas.height = Math.max(leading, lines.length * leading); size(canvas.width, canvas.height);
  ctx.font = fontCss; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#202020';
  lines.forEach((line, i) => ctx.fillText(line, 0, fontSize + i * leading));
  // fonts 来自宿主的本机真实枚举；没有清单时仅保留位图，写出器会列明原文。
  const text: PosterText = { id: node.id, rawText: value, confirmedText: lines.join('\n'), confirmed: true, fontConfirmed: !!font,
    sourceBox: [0, 0, canvas.width, canvas.height], sourcePolygon: [], confidence: null,
    fontPostScriptName: font?.postScriptName ?? 'MOMO-Font-Unavailable', fontFamily: font?.family ?? 'sans-serif', fontWeight: font?.weight, fontStyle: font?.style,
    fontSizePx: fontSize, lineHeightPx: leading, letterSpacingPx: 0, color: '#202020', align: 'left', rotationDeg: 0, baselinePx: fontSize, transform: [1, 0, 0, 1, 0, 0], mode: 'editable' };
  return { node, layer: { name: nameFor(node, index), src: canvas.toDataURL('image/png'), posterText: text }, width: canvas.width, height: canvas.height };
}

/** 将原生文字与现有位图缓存一同移至最终像素框；不再次乘 DPI。 */
async function placeText(layer: ExportLayer, source: { width: number; height: number }, rect: Rect, fonts: PosterFont[]): Promise<ExportLayer> {
  const text = layer.posterText; if (!text) return layer;
  const font = fonts.find(f => f.postScriptName === text.fontPostScriptName);
  if (!font || !text.confirmed || !text.fontConfirmed || text.mode !== 'editable') return { ...layer, posterText: structuredClone(text) };
  const { renderText } = await import('./poster/export');
  if (typeof document.fonts?.load === 'function') await document.fonts.load(`${font.style ?? 'normal'} ${font.weight ?? 400} ${text.fontSizePx}px "${font.family.replace(/["\\\r\n]/g, '')}"`, text.confirmedText);
  const original = renderText(text, { createCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, loadImage: loadImg, hasFont: name => fonts.some(f => f.postScriptName === name) });
  const [a, b, c, d, e, f] = text.transform, sx = rect.width / source.width, sy = rect.height / source.height;
  // 拆件的文字缓存是紧框；原创设计的文字缓存是一整张透明总稿。两者不能混用原点。
  const tight = source.width === original.canvas.width && source.height === original.canvas.height;
  return { ...layer, posterText: { ...structuredClone(text), transform: [a * sx, b * sy, c * sx, d * sy, (e - (tight ? original.left : 0)) * sx + rect.left, (f - (tight ? original.top : 0)) * sy + rect.top] } };
}

/** 从当前画布取层。图层组用成品坐标，普通选区用图片内容在画布上的位置。 */
export async function collectCanvasPsdLayers(nodes: AppNode[], ids: string[], options: { title?: string; fonts?: PosterFont[]; boardId?: string; assertCurrent?: () => void } = {}): Promise<CanvasPsdLayers> {
  const check = options.assertCurrent ?? (() => {}); check();
  if (!Array.isArray(ids) || !ids.length || ids.length > 128 || ids.some(id => typeof id !== 'string' || !id)) throw Error('请选择 1 至 128 个成果节点或一个图层组');
  const map = new Map(nodes.map(n => [n.id, n])); if (map.size !== nodes.length) throw Error('画布节点标识重复，无法确定图层');
  const leaves = new Set<string>(), included = new Set<string>(), fonts = options.fonts ?? [];
  function ancestors(node: AppNode) {
    const result: AppNode[] = [], seen = new Set([node.id]); let parent = node.parentId;
    while (parent) { const n = map.get(parent); if (!n || seen.has(parent)) throw Error('节点的父组已删除或层级循环，请先整理画布'); seen.add(parent); result.push(n); parent = n.parentId; }
    return result;
  }
  function expand(id: string, path = new Set<string>()) {
    const n = map.get(id); if (!n) throw Error('选中的成果已删除或不存在，请重新选择');
    if (path.has(id)) throw Error('画布组层级循环，无法导出');
    included.add(id); ancestors(n).forEach(p => included.add(p.id));
    if (n.type === 'group') {
      const children = nodes.filter(child => child.parentId === id); if (!children.length) throw Error('选中的组没有可导出的图层');
      const next = new Set(path); next.add(id); children.forEach(child => expand(child.id, next));
    } else leaves.add(id);
    if (leaves.size > 128) throw Error('分层 PSD 最多支持 128 层，请缩小选择范围');
  }
  ids.forEach(id => expand(id));
  const selected = nodes.filter(n => leaves.has(n.id));
  // 普通组和表情包也有 layerGroup 标记，只有实际画板或完整部件框才走成品坐标。
  const layerParents = selected.map(n => ancestors(n).find(p => !!p.data.posterJob || !!p.data.layerCanvasSize || !!p.data.layerGroup && nodes.filter(v => v.parentId === p.id).every(v => !!boxOf(v))));
  const group = layerParents[0] && layerParents.every(p => p?.id === layerParents[0]?.id) ? layerParents[0] : undefined;
  if (layerParents.some(Boolean) && !group) throw Error('请选择同一个图层组；多个成品或比例请分别导出 PSD');
  const gd = group?.data as GroupData | undefined;
  // 普通组不创建额外叠放上下文；子节点仍按画布全局 zIndex 和节点序排列。
  const z = (n: AppNode) => [...ancestors(n).reverse(), n].reduce((v, p) => Math.max(p.zIndex ?? 0, v + 1), -1);
  const compareStack = (a: AppNode, b: AppNode) => z(a) - z(b) || nodes.indexOf(a) - nodes.indexOf(b);
  const orderOf = (n: AppNode) => (n.data.posterLayerOrder ?? n.data.storyOrder) as string[] | undefined;
  function orderedBranch(parent: AppNode): string[] {
    const explicit = orderOf(parent), siblings = nodes.filter(n => n.parentId === parent.id);
    siblings.sort((a, b) => {
      const x = explicit?.indexOf(a.id) ?? -1, y = explicit?.indexOf(b.id) ?? -1;
      if (x >= 0 || y >= 0) return (x < 0 ? explicit!.length : x) - (y < 0 ? explicit!.length : y);
      return compareStack(a, b);
    });
    return siblings.flatMap(n => n.type === 'group' ? orderedBranch(n) : [n.id]);
  }
  const ordered = [...selected].sort(compareStack);
  if (group) {
    const stack = orderedBranch(group); ordered.sort((a, b) => stack.indexOf(a.id) - stack.indexOf(b.id));
  } else {
    // 同一层叠级别内按保存顺序排列；组外图仍占原来的全局槽位。
    for (const parent of nodes.filter(n => n.type === 'group' && orderOf(n)?.length).sort((a, b) => ancestors(a).length - ancestors(b).length)) {
      const stack = orderedBranch(parent), members = ordered.filter(n => stack.includes(n.id));
      for (const level of new Set(members.map(z))) {
        const indices = ordered.flatMap((n, i) => z(n) === level && stack.includes(n.id) ? [i] : []);
        const sorted = indices.map(i => ordered[i]).sort((a, b) => stack.indexOf(a.id) - stack.indexOf(b.id));
        indices.forEach((index, i) => { ordered[index] = sorted[i]; });
      }
    }
  }
  const prepared: Prepared[] = [];
  for (const [index, node] of ordered.entries()) {
    check();
    if (node.data.status === 'running') throw Error('选中的成果仍在运行，请完成后再导出');
    const media = nodePreviewMedia(node); let item: Prepared;
    if (media?.kind === 'video' || ['video', 'videoGen', 'videoDub', 'videoEnhance', 'audio', 'audioGen'].includes(node.type ?? '')) throw Error('分层 PSD 只支持图片和文字，视频或音频不能作为海报图层');
    if (media?.kind === 'image') {
      const image = await loadImg(media.src); check();
      if (group) size(image.naturalWidth, image.naturalHeight);
      else if (![image.naturalWidth, image.naturalHeight].every(v => Number.isSafeInteger(v) && v > 0)) throw Error('图片原图尺寸无效');
      const posterText = node.data.posterText as PosterText | undefined;
      const original = posterText && gd?.posterJob?.layers.find(l => l.id === node.data.posterLayerId);
      if (original?.textId && original.src !== media.src && JSON.stringify(posterText) === JSON.stringify(gd!.posterJob!.texts.find(t => t.id === original.textId)))
        throw Error('文字层图片已替换，原文字资料尚未同步；请更新该文字资料后导出，已有换图仍保留');
      item = { node, layer: { name: nameFor(node, index), src: media.src, ...(posterText ? { posterText: structuredClone(posterText) } : {}) }, width: image.naturalWidth, height: image.naturalHeight };
    } else if (['note', 'prompt', 'llmText'].includes(node.type ?? '')) item = await prepareText(node, index, fonts);
    else throw Error(`「${nameFor(node, index)}」尚无可导出的图片或文字，此类节点暂不支持分层 PSD`);
    item.layer.hidden = !!node.hidden || !!node.data.ignored || ancestors(node).some(p => !!p.hidden || !!p.data.ignored);
    prepared.push(item);
  }
  let width: number, height: number, rects: Rect[], resolutionNote: string | undefined;
  if (group) {
    const base = gd?.posterJob?.outputSize ?? gd?.layerCanvasSize ?? { width: prepared[0].width, height: prepared[0].height };
    if (![base.width, base.height].every(v => Number.isFinite(v) && v > 0)) throw Error('图层组缺少有效画板尺寸');
    const output = gd?.posterJob ? base : layerOutputSize(base.width, base.height, gd?.layerOutputScale);
    width = output.width; height = output.height; size(width, height);
    rects = prepared.map(p => { const box = boxOf(p.node); if (!box) throw Error('图层组缺少图层位置，无法保证 PSD 与当前排版一致'); p.layer.box = box; return layerRect(box, width, height); });
  } else {
    rects = prepared.map(p => {
      const parents = ancestors(p.node), left = Math.round(p.node.position.x + parents.reduce((n, v) => n + v.position.x, 0)), top = Math.round(p.node.position.y + parents.reduce((n, v) => n + v.position.y, 0));
      if (typeof p.node.position.x !== 'number' || typeof p.node.position.y !== 'number' || !Number.isFinite(left) || !Number.isFinite(top)) throw Error('画布图层位置无效');
      if (['note', 'prompt', 'llmText'].includes(p.node.type ?? '')) return { left, top, width: p.width, height: p.height };
      const tile = p.node.data.storyTile ? p.node.data.tileSize as { w?: number; h?: number } | undefined : undefined;
      const fixed = ['relight', 'multiAngle', 'vectorize'].includes(p.node.type ?? '') ? 330 : p.node.type === 'sceneComposite' ? 360 : undefined;
      const w = Math.round(Number(tile?.w ?? p.node.measured?.width ?? fixed ?? mediaNodeWidth({ w: p.width, h: p.height }, p.node.type === 'image' ? 320 : 330)));
      const h = Math.max(1, Math.round(Number(tile?.h ?? w * p.height / p.width)));
      if (![w, h].every(v => Number.isSafeInteger(v) && v > 0)) throw Error('画布图片显示尺寸无效');
      return { left, top, width: w, height: h };
    });
    const left = Math.min(...rects.map(r => r.left)), top = Math.min(...rects.map(r => r.top));
    const layoutWidth = Math.max(...rects.map(r => r.left + r.width)) - left, layoutHeight = Math.max(...rects.map(r => r.top + r.height)) - top;
    if (![layoutWidth, layoutHeight].every(v => Number.isSafeInteger(v) && v > 0)) throw Error('画布图层范围无效');
    // 可编辑文字的位图仅是缓存，不决定原图倍率；其字号与矩阵随后跟随整稿换算。
    const bitmaps = prepared.flatMap((p, i) => {
      const t = p.layer.posterText, native = t?.mode === 'editable' && t.confirmed && t.fontConfirmed && fonts.filter(f => f.postScriptName === t.fontPostScriptName).length === 1;
      return !['note', 'prompt', 'llmText'].includes(p.node.type ?? '') && !native ? [i] : [];
    });
    // 混合像素密度不能同时保留每层原像素和相对大小；取最低倍率，确保不插值放大。
    const originalScale = bitmaps.length ? Math.min(...bitmaps.flatMap(i => [prepared[i].width / rects[i].width, prepared[i].height / rects[i].height])) : 1;
    const requestedWidth = layoutWidth * originalScale, requestedHeight = layoutHeight * originalScale;
    const limit = Math.min(1, 8192 / Math.max(requestedWidth, requestedHeight), Math.sqrt(24_000_000 / (requestedWidth * requestedHeight)));
    const scale = originalScale * limit;
    width = Math.max(1, Math.round(layoutWidth * scale)); height = Math.max(1, Math.round(layoutHeight * scale));
    // 四舍五入不能让临界画板超过像素上限；只在这个边界向下取整。
    if (width * height > 24_000_000) { width = Math.max(1, Math.floor(layoutWidth * scale)); height = Math.max(1, Math.floor(layoutHeight * scale)); }
    size(width, height);
    rects = rects.map(r => {
      const x = Math.min(width - 1, Math.round((r.left - left) * scale)), y = Math.min(height - 1, Math.round((r.top - top) * scale));
      const right = Math.min(width, Math.round((r.left + r.width - left) * scale)), bottom = Math.min(height, Math.round((r.top + r.height - top) * scale));
      return { left: x, top: y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
    });
    prepared.forEach((p, i) => { const r = rects[i]; p.layer.box = [r.left / width, r.top / height, r.width / width, r.height / height]; });
    resolutionNote = `按原图分辨率导出，实际尺寸 ${width}×${height} 像素。`;
    if (limit < 1) {
      const percentage = Math.floor(limit * 10_000) / 100 || Number((limit * 100).toPrecision(2));
      resolutionNote += `为不超过 PSD 尺寸上限，已缩小到 ${percentage}%。`;
    }
    const reduced = bitmaps.filter(i => rects[i].width < prepared[i].width || rects[i].height < prepared[i].height);
    if (reduced.length) resolutionNote += `为保持排版且不放大位图，统一采用最低原图倍率；缩小的图片：${reduced.map(i => `${prepared[i].layer.name}（${prepared[i].width}×${prepared[i].height} → ${rects[i].width}×${rects[i].height}）`).join('、')}。`;
  }
  const layers: ExportLayer[] = [], notices: string[] = [];
  const captionContext: import('./canvasPsdCaption').CanvasPsdCaptionContext = { nodes, fonts, check, splits: new Map() };
  for (const [i, p] of prepared.entries()) {
    check();
    const r = rects[i]; size(r.width, r.height);
    if (['note', 'prompt', 'llmText'].includes(p.node.type ?? '') && p.layer.posterText) {
      const t = p.layer.posterText;
      p.layer.posterText = { ...t, transform: [r.width / p.width, 0, 0, r.height / p.height, r.left, r.top] };
      layers.push(p.layer);
    } else if (p.node.data.caption && !p.layer.posterText) {
      const { collectCanvasPsdCaption } = await import('./canvasPsdCaption'); check();
      const image = await loadImg(p.layer.src); check();
      const caption = await collectCanvasPsdCaption(p.node, image, r, { width, height }, p.layer.name, captionContext); check();
      layers.push({ ...p.layer, src: caption.baseSrc ?? p.layer.src }, { ...caption.layer, hidden: p.layer.hidden || caption.layer.hidden });
      notices.push(...caption.notices);
      const sourceId = (p.node.data.caption as { sourceNodeId?: string }).sourceNodeId;
      const source = sourceId && map.get(sourceId); if (source) { included.add(source.id); ancestors(source).forEach(n => included.add(n.id)); }
    } else layers.push(await placeText(p.layer, p, r, fonts));
    if (layers.length > 128) throw Error('分层 PSD 最多支持 128 层（包含配字），请缩小选择范围');
  }
  // 拆件面板的参考总稿不属于组内节点，仍沿原 PSD 的等比居中规则保留；不恢复旧部件。
  if (group && gd?.layerGroup) {
    const sources = nodes.filter(n => (n.data.quickElementJob as QuickElementJob | undefined)?.assembly?.groupId === group.id);
    if (sources.length > 1) throw Error('拆件原总稿来源不唯一，请核对当前画布');
    if (sources.length) {
      const source = sources[0], job = source.data.quickElementJob as QuickElementJob, media = nodePreviewMedia(source);
      const current = source.type === 'imageEdit' && source.data.agentCapability === 'parts' && typeof source.data.multiStepSource === 'string' ? source.data.multiStepSource : media?.kind === 'image' ? media.src : undefined;
      if (gd.posterJob || !options.boardId || job.boardId !== options.boardId || job.sourceNodeId !== source.id || typeof job.sourceSrc !== 'string' || !job.sourceSrc || typeof current !== 'string' || !await sameImageSource(current, job.sourceSrc))
        throw Error('拆件原总稿或画布来源已变化，请使用当前总稿导出；已有成员修改仍保留');
      if (prepared.some(p => p.node.data.partsSource && (p.node.data.partsSource as { sourceNodeId?: string }).sourceNodeId !== source.id))
        throw Error('拆件图层与原总稿来源不一致，请核对当前成员');
      if (!job.sourceSize) throw Error('拆件原总稿缺少有效尺寸');
      size(job.sourceSize.width, job.sourceSize.height);
      const image = await loadImg(job.sourceSrc);
      if (image.naturalWidth !== job.sourceSize.width || image.naturalHeight !== job.sourceSize.height) throw Error('拆件原总稿实际尺寸与来源记录不一致');
      included.add(source.id); ancestors(source).forEach(p => included.add(p.id));
      const factor = Math.min(width / job.sourceSize.width, height / job.sourceSize.height);
      const w = job.sourceSize.width * factor / width, h = job.sourceSize.height * factor / height;
      const reference: ExportLayer = { name: '原总稿（参考）', hidden: true, src: job.sourceSrc, box: [(1 - w) / 2, (1 - h) / 2, w, h] };
      let existing = false;
      for (const layer of layers) if (layer.hidden && layer.box?.every((v, i) => Math.abs(v - reference.box![i]) < 1e-9) && await sameImageSource(layer.src, reference.src)) { existing = true; break; }
      if (!existing) {
        if (layers.length >= 128) throw Error('分层 PSD 最多支持 128 层（包含原总稿参考），请缩小选择范围');
        layers.unshift(reference);
      }
    }
  }
  const titleNode = group ?? ids.map(id => map.get(id)).find(n => n?.type === 'group');
  const title = (options.title?.trim() || (typeof titleNode?.data.title === 'string' ? titleNode.data.title.trim() : '') || '画布分层设计').slice(0, 120);
  check(); return { width, height, layers, nodeIds: nodes.filter(n => included.has(n.id)).map(n => n.id), title, notices, ...(resolutionNote ? { resolutionNote } : {}) };
}

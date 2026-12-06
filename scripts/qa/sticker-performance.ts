/** 真实本地入口：测拆分、配字及独立复检，不包含样图准备和验收比较本身。 */
import { splitStickerImage, releaseStickerPixelWorkers } from '../../src/core/stickerPixelClient';
import { captionStickerCells, inspectCaptionedStickerImages } from '../../src/core/stickerCaption';
import { renderCaption } from '../../src/core/imageCaption';
import { readImagePixels, canvasPng, pixelsPng } from '../../src/core/imagePixels';
import { IMAGE_OPAQUE_ALPHA } from '../../src/core/imageAlphaRules';

const options = { n: 3, background: 'transparent', captions: ['开心', '点赞', '谢谢老板', '收到', '加油', '委屈', '好耶', '吃饭啦', '晚安'], captionStyle: 'cartoon' } as const;
const settings = { ...options, captions: [...options.captions] };
type Cell = Awaited<ReturnType<typeof splitStickerImage>>['cells'][number];
type CaptionCell = Awaited<ReturnType<typeof captionStickerCells<Cell>>>[number];
let source = '', actual: CaptionCell[] = [], expected: CaptionCell[] = [];
const wait = () => new Promise<void>(resolve => setTimeout(resolve, 0));

async function prepare() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d')!, colors = ['#d68a79', '#ddba61', '#8ab7bf', '#b3a2cf', '#a2c38c', '#e8a1bc', '#ccb18f', '#8fbed1', '#d8aaa1'];
  for (let index = 0; index < 9; index++) {
    const x = (index % 3 + .5) * 2048 / 3, y = (Math.floor(index / 3) + .43) * 2048 / 3, r = 2048 / 3 * .25;
    ctx.fillStyle = colors[index]; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = '#4e5264'; ctx.stroke();
    ctx.fillStyle = '#4e5264';
    for (const dx of [-.33, .33]) { ctx.beginPath(); ctx.arc(x + dx * r, y - .2 * r, .075 * r, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(x - .35 * r, y + .2 * r); ctx.quadraticCurveTo(x, y + .65 * r, x + .35 * r, y + .2 * r); ctx.stroke();
    if (index % 3 === 0) { ctx.fillStyle = '#f6b4b9'; ctx.beginPath(); ctx.arc(x + 2048 / 3 * .29, y - 2048 / 3 * .21, r * .16, 0, Math.PI * 2); ctx.fill(); }
  }
  source = await canvasPng(canvas); canvas.width = canvas.height = 1;
  return { width: 2048, height: 2048 };
}

async function measure(productionWorker?: string) {
  const entries: Array<{ start: number; duration: number }> = [], phases: Array<{ name: string; start: number; end: number }> = [];
  const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) entries.push({ start: entry.startTime, duration: entry.duration }); });
  observer.observe({ entryTypes: ['longtask'] });
  const NativeWorker = window.Worker;
  let created = 0, terminated = 0, readbacks = 0;
  window.Worker = class extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) { super(productionWorker && String(url).includes('stickerPixelWorker') ? productionWorker : url, options); created++; }
    terminate() { terminated++; super.terminate(); }
  };
  const nativeReadback = CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData = function (...args: Parameters<typeof nativeReadback>) { readbacks++; return nativeReadback.apply(this, args); };
  const start = performance.now();
  const phase = async <T>(name: string, run: () => Promise<T>) => {
    const begin = performance.now(); try { return await run(); } finally { phases.push({ name, start: begin, end: performance.now() }); }
  };
  try {
    const split = await phase('split', () => splitStickerImage(source, settings));
    actual = await phase('caption', () => captionStickerCells(split.cells, settings));
    const inspection = await phase('inspect', () => inspectCaptionedStickerImages(source, actual, settings, actual));
    const end = performance.now();
    await wait(); await wait();
    entries.push(...observer.takeRecords().map(entry => ({ start: entry.startTime, duration: entry.duration })));
    return { start, end, duration: end - start, phases, longtasks: entries.filter(entry => entry.start < end && entry.start + entry.duration > start), workers: { created, terminated }, mainReadbacks: readbacks,
      method: split.method, count: actual.length, inspection };
  } finally {
    observer.disconnect(); window.Worker = NativeWorker; CanvasRenderingContext2D.prototype.getImageData = nativeReadback; releaseStickerPixelWorkers();
  }
}

async function compare() {
  // 参照路径使用旧版的主线程 Canvas 排字和全像素透明统计，避免验收与 Worker 共用渲染结果。
  const split = await splitStickerImage(source, settings, undefined, true);
  expected = [];
  for (const [index, cell] of split.cells.entries()) {
    const rendered = await renderCaption(cell.src, { text: settings.captions[index], position: 'bottom', captionStyle: settings.captionStyle });
    const pixels = await readImagePixels(rendered.src); let transparent = 0;
    for (let p = 3; p < pixels.data.length; p += 4) if (pixels.data[p] < IMAGE_OPAQUE_ALPHA) transparent++;
    expected.push({ ...cell, src: rendered.src, transparentRatio: transparent / (pixels.width * pixels.height), caption: { text: settings.captions[index], fontUsed: rendered.fontUsed, fontSize: rendered.fontSize, box: rendered.box, lines: rendered.lines, color: '#ffffff', strokeColor: '#000000', strokeWidth: settings.captionStyle === 'cartoon' ? .22 : .14, bold: true, captionStyle: settings.captionStyle, ...(rendered.fontFallback !== undefined ? { fontFallback: rendered.fontFallback } : {}) } });
    await wait();
  }
  const rows = [];
  for (const [index, cell] of actual.entries()) {
    const a = await readImagePixels(cell.src), b = await readImagePixels(expected[index].src);
    let differences = 0;
    if (a.width !== b.width || a.height !== b.height) differences = -1;
    else for (let p = 0; p < a.data.length; p++) if (a.data[p] !== b.data[p]) differences++;
    const { src: _actual, ...metadata } = cell, { src: _expected, ...reference } = expected[index];
    rows.push({ index, differences, pngEqual: cell.src === expected[index].src, metadataEqual: JSON.stringify(metadata) === JSON.stringify(reference), width: a.width, height: a.height });
  }
  const metadata = structuredClone(actual); metadata[0].caption!.fontSize += 1;
  const tamperedMetadata = await inspectCaptionedStickerImages(source, actual, settings, metadata);
  const altered = await readImagePixels(actual[0].src), box = actual[0].caption!.box;
  const outside = (() => { for (let y = 0; y < altered.height; y++) for (let x = 0; x < altered.width; x++) { const p = (y * altered.width + x) * 4; if (!(x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h) && altered.data[p + 3] >= IMAGE_OPAQUE_ALPHA) return p; } throw Error('夹具缺少字框外主体'); })();
  altered.data[outside] = altered.data[outside] < 128 ? 255 : 0;
  const changed = [...actual]; changed[0] = { ...changed[0], src: await pixelsPng(altered) };
  const tamperedPixels = await inspectCaptionedStickerImages(source, changed, settings, actual);
  const controller = new AbortController(); controller.abort(); let canceled = false;
  try { await captionStickerCells(split.cells, settings, controller.signal); } catch (error) { canceled = (error as Error).name === 'AbortError'; }
  const defaultSettings = { captions: ['收到\n谢谢老板', 'OK 123'], captionPosition: 'top', captionStyle: 'default' } as const;
  const defaultOptions = { ...defaultSettings, captions: [...defaultSettings.captions] };
  const defaultCells = await captionStickerCells(split.cells.slice(0, 2), defaultOptions), defaultRows = [];
  for (const [index, cell] of defaultCells.entries()) {
    const reference = await renderCaption(split.cells[index].src, { text: defaultOptions.captions[index], position: 'top', captionStyle: 'default' });
    const a = await readImagePixels(cell.src), b = await readImagePixels(reference.src);
    defaultRows.push({ index, pixelsEqual: a.data.every((value, pixel) => value === b.data[pixel]), fontEqual: cell.caption?.fontUsed === reference.fontUsed, boxEqual: JSON.stringify(cell.caption?.box) === JSON.stringify(reference.box) });
  }
  const alphaCanvas = document.createElement('canvas'); alphaCanvas.width = alphaCanvas.height = 128;
  const alphaContext = alphaCanvas.getContext('2d')!; alphaContext.fillStyle = 'rgba(202,121,63,' + 254 / 255 + ')'; alphaContext.fillRect(16, 16, 96, 96);
  const alphaSource = await canvasPng(alphaCanvas), alphaWorker = (await captionStickerCells([{ src: alphaSource, w: 128, h: 128 }], { captions: ['收到'], captionStyle: 'cartoon' }))[0];
  const alphaReference = await renderCaption(alphaSource, { text: '收到', captionStyle: 'cartoon' });
  const alphaActualPixels = await readImagePixels(alphaWorker.src), alphaExpectedPixels = await readImagePixels(alphaReference.src);
  const nearOpaquePixelsEqual = alphaActualPixels.data.every((value, pixel) => value === alphaExpectedPixels.data[pixel]);
  alphaCanvas.width = alphaCanvas.height = 1;
  const NativeWorker = window.Worker;
  let fallbackRows: boolean[] = [], fallbackInspection;
  try {
    // 真实执行能力缺失路径，不用测试替身返回成功。
    (window as unknown as { Worker: undefined }).Worker = undefined;
    const fallback = await captionStickerCells(split.cells, settings);
    fallbackInspection = await inspectCaptionedStickerImages(source, fallback, settings, fallback);
    for (const [index, cell] of fallback.entries()) {
      const a = await readImagePixels(cell.src), b = await readImagePixels(actual[index].src);
      fallbackRows.push(a.width === b.width && a.height === b.height && a.data.every((value, pixel) => value === b.data[pixel]) && JSON.stringify(cell.caption) === JSON.stringify(actual[index].caption));
    }
  } finally { window.Worker = NativeWorker; }
  const inFlightController = new AbortController(); let inFlightCanceled = false;
  const pending = captionStickerCells(split.cells, settings, inFlightController.signal);
  setTimeout(() => inFlightController.abort(), 0);
  try { await pending; } catch (error) { inFlightCanceled = (error as Error).name === 'AbortError'; }
  return { rows, defaultRows, nearOpaquePixelsEqual, fallbackRows, fallbackPassed: fallbackInspection?.outputs.every(row => row.pixelsEqual && row.corePixelsEqual && row.edgePassed && row.transparentPassed),
    tamperedMetadataRejected: !tamperedMetadata.outputs[0].pixelsEqual, tamperedPixelsRejected: !tamperedPixels.outputs[0].pixelsEqual, canceled, inFlightCanceled };
}

(window as unknown as { stickerPerformance: unknown }).stickerPerformance = { prepare, measure, compare };

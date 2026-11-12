import type { ImagePixels } from '../imagePixels';
import type { DerivedAvailability, ImageEditExecutionResult } from './derivedCapabilities/types';
import { cutoutOperation } from './derivedCapabilities/cutout';
import { CUTOUT_SYSTEM, parseCutoutPlan } from '../semanticCutoutPlan';
import { isTauri } from '../utils';

type Box = [number, number, number, number];
const validBox = (v: unknown): v is Box => Array.isArray(v) && v.length === 4 && v.every(x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1) && v[2] > v[0] && v[3] > v[1];
const blocked = (message: string) => Object.assign(Error(message), { agentDerivedBlocked: true, knownContentFailure: true });

/** 只读同一套poster环境文件，不运行Python、不启动服务，也不检查别的Python环境。 */
export async function readAgentSamAvailability(signal?: AbortSignal): Promise<DerivedAvailability> {
  signal?.throwIfAborted();
  if (!isTauri) return { available: false, reason: '需要 MOMO 桌面版的本地 SAM/Python' };
  try {
    const [{ posterModelFiles }, { appDataDir, join }, { exists }] = await Promise.all([import('../posterEnv'), import('@tauri-apps/api/path'), import('@tauri-apps/plugin-fs')]);
    signal?.throwIfAborted();
    const root = await join(await appDataDir(), 'poster', 'runtime');
    const files = await Promise.all([
      posterModelFiles(['sam2.1_hiera_small.pt']).then(v => v.every(Boolean)),
      exists(await join(root, 'Scripts', 'python.exe')),
      ...await Promise.all(['sam2', 'torch', 'numpy', 'cv2', 'PIL'].map(async name => exists(await join(root, 'Lib', 'site-packages', name)))),
    ]);
    signal?.throwIfAborted();
    if (!files.every(Boolean)) return { available: false, reason: '同一套本地 SAM/Python 或权重未安装完整，请运行 tools/poster/setup-scene.ps1' };
    return { available: true, reason: '同一套 SAM/Python 和权重文件已安装；只读文件预检，实际加载仍由执行确认' };
  } catch (e) {
    signal?.throwIfAborted();
    return { available: false, reason: `未能只读检查本机 SAM/Python：${e instanceof Error ? e.message.slice(0, 220) : '文件检查失败'}` };
  }
}

/** 只按实际解码的Alpha计算前景；框来自本轮识图回包，绝不取计划参数中的猜测框。 */
export function measureAgentCutoutAlpha(image: ImagePixels, targetBoxes: readonly Box[]): Record<string, unknown> {
  const { width, height, data } = image;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || data.length !== width * height * 4 || !targetBoxes.length || targetBoxes.length > 32 || !targetBoxes.every(validBox)) throw Error('抠图缺少有效的实际像素或本轮目标框');
  let foregroundPixels = 0, minX = width, minY = height, maxX = -1, maxY = -1, hasTransparency = false;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const alpha = data[(y * width + x) * 4 + 3];
    if (alpha < 255) hasTransparency = true;
    if (!alpha) continue;
    foregroundPixels++; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  const box: Box | undefined = foregroundPixels ? [minX / width, minY / height, (maxX + 1) / width, (maxY + 1) / height] : undefined;
  const target: Box = [Math.min(...targetBoxes.map(v => v[0])), Math.min(...targetBoxes.map(v => v[1])), Math.max(...targetBoxes.map(v => v[2])), Math.max(...targetBoxes.map(v => v[3]))];
  let overlap = 0;
  if (box) {
    const intersection = Math.max(0, Math.min(box[2], target[2]) - Math.max(box[0], target[0])) * Math.max(0, Math.min(box[3], target[3]) - Math.max(box[1], target[1]));
    const union = (box[2] - box[0]) * (box[3] - box[1]) + (target[2] - target[0]) * (target[3] - target[1]) - intersection;
    overlap = union > 0 ? Math.min(1, intersection / union) : 0;
  }
  return { width, height, foregroundPixels, totalPixels: width * height, foregroundFraction: foregroundPixels / (width * height), hasTransparency, foregroundBox: box, targetBoxes: targetBoxes.map(v => [...v]), overlap };
}

export async function inspectAgentCutout(source: string, output: string, _data: Record<string, unknown>, savedFacts?: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const boxes = savedFacts?.targetBoxes;
  if (!Array.isArray(boxes) || !boxes.every(validBox) || savedFacts?.targetSource !== 'chat-target-plan') return {};
  const { readImagePixels } = await import('../imagePixels');
  const original = await readImagePixels(source, { signal }).then(p => ({ width: p.width, height: p.height })); signal?.throwIfAborted();
  const actual = await readImagePixels(output, { signal }); signal?.throwIfAborted();
  return { ...measureAgentCutoutAlpha(actual, boxes), sourceWidth: original.width, sourceHeight: original.height, targetSource: 'chat-target-plan', expectedTargetCount: savedFacts.expectedTargetCount, segmentedTargetCount: savedFacts.segmentedTargetCount };
}

/** 单次识图定位→同一本机SAM→原RGB透明图；没有自动重试、补点或其他分割路线。 */
export async function runAgentCutout(source: string, data: Record<string, unknown>, signal: AbortSignal = new AbortController().signal, onProgress: (message: string) => void = () => {}, assertCurrent: () => void = () => {}): Promise<ImageEditExecutionResult> {
  cutoutOperation.validate(data);
  const check = () => { signal.throwIfAborted(); assertCurrent(); };
  check(); onProgress('Agent 抠图 · 检查本机环境');
  const sam = await readAgentSamAvailability(signal); check();
  try { cutoutOperation.assertAvailable(data, { sam }); } catch (e) { throw blocked(e instanceof Error ? e.message : '本机 SAM/Python 不可用'); }
  const [{ resolveModelCard }, { chatCaps }, { sceneVision }, { refineScenePixelBatch }, { composeSemanticMask }] = await Promise.all([import('../stores/settingsStore'), import('../modelMeta'), import('../sceneComposite/runtime'), import('../services/posterLocal'), import('../semanticMask')]);
  check();
  const card = resolveModelCard('chat', data.modelId as string | undefined);
  if (!chatCaps(card).vision) throw blocked('当前对话模型不支持识图，请先选择支持识图的模型');
  onProgress('Agent 抠图 · 定位要保留的对象');
  const raw = await sceneVision(card, [source], `保留图中的“${String(data.keyword).trim()}”，为本地像素抠图提供目标框及前景、背景点。只定位，不重绘图片。`, CUTOUT_SYSTEM, signal);
  check();
  const plan = parseCutoutPlan(raw), targetBoxes: Box[] = plan.regions.map(r => [Math.min(...r.polygon.map(p => p[0])), Math.min(...r.polygon.map(p => p[1])), Math.max(...r.polygon.map(p => p[0])), Math.max(...r.polygon.map(p => p[1]))]);
  onProgress('Agent 抠图 · SAM细化透明边缘');
  let refined: Awaited<ReturnType<typeof refineScenePixelBatch>>;
  try { refined = await refineScenePixelBatch(source, plan.regions, signal); }
  catch (e) { check(); throw blocked(`本机 SAM/Python 执行未完成：${e instanceof Error ? e.message : '本地分割失败'}；未改用其他方法`); }
  check();
  const valid = refined.regions.filter(r => r.src && !r.error);
  if (!valid.length) throw blocked(`本机 SAM 未产出可用蒙版：${refined.regions.find(r => r.error)?.error ?? '分割结果为空'}；未改用其他方法`);
  onProgress('Agent 抠图 · 保留原图颜色并检查透明通道');
  const output = await composeSemanticMask(source, valid, signal, { regions: plan.regions, options: { fillHoles: false, retryMissing: false } });
  check();
  const facts = await inspectAgentCutout(source, output.src, data, { targetSource: 'chat-target-plan', targetBoxes, expectedTargetCount: plan.regions.length, segmentedTargetCount: valid.length }, signal); check();
  const checks = cutoutOperation.outputChecks(data, { width: output.width, height: output.height, sourceWidth: facts.sourceWidth as number | undefined, sourceHeight: facts.sourceHeight as number | undefined, cutoutFacts: facts });
  return { outputs: [{ src: output.src, w: output.width, h: output.height }], facts,
    report: checks.every(q => q.passed) ? 'Agent 抠图完成' : 'Agent 抠图 · 待检查',
    reportDetail: ['Agent按关键词定位对象，使用本机SAM细化边缘；保留原图RGB，输出透明图片。', sam.reason, ...checks.map(q => `${q.passed ? '通过' : '待检查'}：${q.evidence}`), ...refined.regions.filter(r => r.error).map(r => `部分对象未完成：${r.error}`)].filter(Boolean).join('\n') };
}

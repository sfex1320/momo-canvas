import { stitchVertical } from '../../src/core/stitchCanvas';
import { agentNativeStitchSize, inspectAgentNativeStages, runAgentNativeStages } from '../../src/core/agentRuntime/multiStepNative';
import { ecomImageCapability } from '../../src/core/agentRuntime/derivedCapabilities/multiNative';

declare global { interface Window { multiNativePixels?: { done: boolean; checks: number; error?: string; sizes?: Array<{ w: number; h: number }>; imageRequests?: number } } }
let checks = 0;
function check(value: unknown, label: string): asserts value { if (!value) throw Error(label); checks++; }
function image(w: number, h: number, first: string, second: string) { const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d')!; ctx.fillStyle = first; ctx.fillRect(0, 0, w, h); ctx.fillStyle = second; ctx.fillRect(Math.round(w / 2), 0, w, h); return c.toDataURL('image/png'); }
async function read(src: string) { const value = new Image(); await new Promise<void>((resolve, reject) => { value.onload = () => resolve(); value.onerror = () => reject(Error('图片不可解码')); value.src = src; }); return value; }
async function dimensions(src: string) { try { const im = await read(src); return { w: im.naturalWidth, h: im.naturalHeight }; } catch { return; } }
async function pixels(src: string) { const im = await read(src), c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const ctx = c.getContext('2d')!; ctx.drawImage(im, 0, 0); return ctx.getImageData(0, 0, c.width, c.height).data; }
void (async () => {
  const first = image(96, 64, '#ff0000', '#0000ff'), second = image(64, 32, '#00ff00', '#ffff00'), product = image(16, 16, '#ffffff', '#000000');
  const actual = await stitchVertical([first, second], { width: 'min', gap: 0, capHeight: 8192 }), expected = agentNativeStitchSize([{ w: 96, h: 64 }, { w: 64, h: 32 }]);
  check(actual.w === expected.w && actual.h === expected.h, '真实拼接尺寸必须与原片宽/等比高度规则一致'); check(actual.w === 64 && actual.h === 75, '不能改变已有拼接取整规则');
  const canvas = document.createElement('canvas'); canvas.width = expected.w; canvas.height = expected.h; const ctx = canvas.getContext('2d')!; ctx.drawImage(await read(first), 0, 0, 64, 43); ctx.drawImage(await read(second), 0, 43, 64, 32);
  const wanted = ctx.getImageData(0, 0, expected.w, expected.h).data, got = await pixels(actual.dataUrl); check(wanted.length === got.length && wanted.every((v, i) => v === got[i]), '每个RGBA像素必须与原规则的顺序和零间隙一致');
  const capped = await stitchVertical([image(64, 8000, '#ff0000', '#ff0000'), image(64, 8000, '#0000ff', '#0000ff')], { width: 'min', gap: 0, capHeight: 8192 }), capExpected = agentNativeStitchSize([{ w: 64, h: 8000 }, { w: 64, h: 8000 }]);
  check(capped.w === capExpected.w && capped.h === capExpected.h, '8192总高上限必须沿用实际拼接规则'); check(capped.h === 8192, '超高切片不会绕过高度规则');
  const text = JSON.stringify({ product: { name: '离线产品', color: '红蓝' }, slides: [{ title: '开场', prompt: '第一片', entryEdge: '白底', exitEdge: '蓝底，竖线50%' }, { title: '细节', prompt: '第二片', entryEdge: '蓝底，竖线50%', exitEdge: '白底' }] });
  let current: Record<string, unknown> = { sliceCount: 2, mode: 'product', aspect: '3:4' }, requestCount = 0; const requests: Array<{ refs?: string[]; prompt: string }> = [];
  const out = await runAgentNativeStages('ecomImage', current, { texts: [text], images: [product], assertCurrent() {}, update(patch) { current = { ...current, ...patch }; }, maxReferences: 2,
    async generate(request) { requests.push(request); requestCount++; return requestCount === 1 ? { src: first, w: 96, h: 64, assetId: 'slice1' } : { src: second, w: 64, h: 32, assetId: 'slice2' }; },
  });
  check(requestCount === 2 && out.outputs.length === 3, '真实本地接缝和拼接路径不额外调用模型'); check(requests[1].refs?.length === 2 && requests[1].refs[1] === product, '受限引用数仍保留原产品图');
  const edgeImage = await read(requests[1].refs![0]); check(edgeImage.naturalWidth === 96 && edgeImage.naturalHeight === 12, '默认执行器复用原18%底部裁条规则');
  check(requests[1].prompt.includes('上一片的底部裁条') && requests[1].prompt.includes('上下各约 6%'), '实际请求同时包含接缝裁条说明与无文字过渡规则');
  const finalPixels = await pixels(String(current.result)); check(finalPixels.length === got.length && finalPixels.every((v, i) => v === got[i]), '多阶段节点最终长图与production拼接逐像素一致');
  const inspected = await inspectAgentNativeStages('ecomImage', current, { texts: [text], readImage: dimensions }); check(inspected.multiStepFacts.countPassed && inspected.multiStepFacts.continuityPassed && inspected.multiStepFacts.stitchedPassed && inspected.multiStepFacts.sourcePassed, '重新读取全部实际文件和原正文通过');
  const rules = ecomImageCapability.outputChecks(current, { ...inspected, width: 64, height: 75, outputIndex: 2 }); check(rules.every(r => r.passed), '长图确定性交付规则必须全部通过');
  const broken = { ...current, result: 'data:image/png;base64,invalid' }, failed = await inspectAgentNativeStages('ecomImage', broken, { texts: [text], readImage: dimensions }); check(!failed.multiStepFacts.countPassed && !failed.multiStepFacts.stitchedPassed, '损坏文件不可凭已保存尺寸通过');
  const missing = { ...current, slides: [(current.slides as unknown[])[0]] }, missingFacts = await inspectAgentNativeStages('ecomImage', missing, { texts: [text], readImage: dimensions }); check(!missingFacts.multiStepFacts.countPassed && !missingFacts.multiStepFacts.sourcePassed, '缺片不拼接交付');
  window.multiNativePixels = { done: true, checks, sizes: [expected, capExpected], imageRequests: requestCount };
})().catch(error => { window.multiNativePixels = { done: true, checks, error: String(error.stack ?? error) }; });

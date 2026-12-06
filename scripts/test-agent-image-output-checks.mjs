import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const root = process.cwd(), cacheBase = path.resolve(process.env.MOMO_QA_CACHE ?? process.env.TEMP ?? path.join(root, 'work/build-cache/stk-agent/output-checks'));
assert(!path.relative(root, cacheBase).startsWith('..') && !path.isAbsolute(path.relative(root, cacheBase)), '测试缓存必须留在本工作区');
await fs.mkdir(cacheBase, { recursive: true });
const cache = await fs.mkdtemp(path.join(cacheBase, 'image-output-checks-'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await fs.mkdir(cache, { recursive: true });
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
assert(evidence.toLowerCase().startsWith(root.toLowerCase() + path.sep), '证据必须留在本工作区');
if (process.env.MOMO_QA_PORT !== undefined) assert(Number.isInteger(Number(process.env.MOMO_QA_PORT)) && Number(process.env.MOMO_QA_PORT) > 0 && Number(process.env.MOMO_QA_PORT) < 65536, 'MOMO_QA_PORT 必须合法');
await fs.mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const declaration = async (file, names) => {
  const text = await fs.readFile(file, 'utf8'), ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return names.map(name => { const node = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name); assert(node, name + ' 必须取实际声明'); return node.getText(ast); }).join('\n');
};
const contents = `
export * from './src/core/agentRuntime/imageOutputChecks';export * from './src/core/gifInfo';export * from './src/core/imageAlpha';export { sanitizeSvg } from './src/core/sanitizeSvg';
import { agentImageOutputChecks, requiredAgentImageOutputChecks, agentImageOutputChecksPassed } from './src/core/agentRuntime/imageOutputChecks';
import { imageAlpha } from './src/core/imageAlpha';import { agentFingerprint } from './src/core/agentRuntime/fingerprint';
const getAgentRun = () => globalThis.__outputBridge.run, useAssets = { getState: () => ({ items: globalThis.__outputBridge.assets }) };
const agentTaskSignature = () => 'sig', agentTaskOutputFingerprint = () => 'out', agentTaskNode = () => globalThis.__outputBridge.node;
const isAgentDerivedKind = () => false, safeAgentText = text => text;
const assetToDataUrl = async src => src, fetchBytes = async src => ({ bytes: new Uint8Array(await (await fetch(src)).arrayBuffer()) });
const imageDims = src => new Promise(resolve => { const image = new Image(); image.onload = () => resolve({ w:image.naturalWidth,h:image.naturalHeight }); image.onerror = () => resolve(null); image.src = src; });
const fp = agentFingerprint, core = p => ({ ...p, sourceFingerprint: undefined });
const isAgentTaskDisposed = () => false, agentGoalCurrentPassedTexts = () => [], agentEnhanceDeliverableRequirements = () => [];
const negativeImageReconciliations = () => [], agentGoalDeliveryLedgerFingerprint = () => 'ledger';
${await declaration('src/core/agentRuntime/bridge.ts',['reviewAgentOutputs'])}
${await declaration('src/core/agentRuntime/goalDeliveryEvidence.ts',['mediaReviewSummary','eligible','buildAgentGoalDeliveryEvidence'])}
`;

// reviewAgentOutputs 新增PSD分支；本专项只验证生图输出，误入文件复验必须拒绝。
const bundled = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, format: 'iife', globalName: 'imageChecks', platform: 'browser', write: false, logLevel: 'silent', plugins: [{ name: '禁止其他生产执行', setup(b) { b.onResolve({filter:/^\.\/(?:derivedOutputHost|derivedNodeHost|multiStepRunner|psdExportHost)$/}, a => ({path:a.path,namespace:'denied'})); b.onLoad({filter:/.*/,namespace:'denied'},()=>({contents: 'export const reviewAgentPsdExport=()=>{throw Error("本图片输出检查未开放PSD文件复验")};export const reviewAgentDerivedOutput=()=>{throw Error("禁止派生任务")};export const inspectAgentMultiOutput=()=>{throw Error("禁止派生任务")};export const readAgentNewDerivedFacts=()=>{throw Error("禁止派生任务")};',loader:'js'})); }}] });
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ?? (process.env.MOMO_QA_NODE_MODULES ? path.join(process.env.MOMO_QA_NODE_MODULES, 'playwright') : 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const browser = await chromium.launch({ headless: true, downloadsPath: path.join(cache, 'downloads'), args: ['--disk-cache-dir=' + path.join(cache, 'chrome-cache')] });
const results = [];
try {
  const page = await browser.newPage();
  await page.route(/^https?:/, route => route.abort());
  await page.setContent('<!doctype html><meta charset="UTF-8"><title>本地图片输出检查</title>');
  await page.addScriptTag({ content: bundled.outputFiles[0].text });
  const outcome = await page.evaluate(async () => {
    const api = globalThis.imageChecks;
    const bytes = text => new TextEncoder().encode(text);
    const gif = n => new Uint8Array([71,73,70,56,57,97,1,0,1,0,128,0,0,0,0,0,255,255,255,...Array.from({length:n},()=>[33,249,4,1,0,0,0,0,44,0,0,0,0,1,0,1,0,0,2,2,68,1,0]).flat(),59]);
    const checks = [];
    const need = (name, condition, extra) => { checks.push({ name, passed: !!condition, extra }); if (!condition) throw Error(name + ': ' + JSON.stringify(extra)); };
    need('旧任务不增加必需检查', api.requiredAgentImageOutputChecks({}).length === 0);
    need('新参数各自带必需检查', JSON.stringify(api.requiredAgentImageOutputChecks({ background: 'transparent', outputFormat: 'gif' })) === JSON.stringify(['image-alpha', 'image-gif']));
    const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.putImageData(new ImageData(new Uint8ClampedArray([220,100,60,254,20,40,60,0]),2,1),0,0);
    const transparentSrc = canvas.toDataURL('image/png'), transparentBytes = new Uint8Array(await (await fetch(transparentSrc)).arrayBuffer());
    const alpha = await api.imageAlpha(transparentSrc,250), alphaChecks = api.agentImageOutputChecks({background:'transparent'},{alpha,bytes:transparentBytes});
    need('透明PNG实际像素检查通过并记透明占比', alpha.transparentFraction === 0.5 && alphaChecks[0].passed && alphaChecks[0].evidence.includes('50'), {alpha,alphaChecks});
    ctx.putImageData(new ImageData(new Uint8ClampedArray([220,100,60,254,20,40,60,254]),2,1),0,0);
    const opaque = await api.imageAlpha(canvas.toDataURL('image/png'),250), opaqueChecks = api.agentImageOutputChecks({background:'transparent'},{alpha:opaque});
    need('Alpha254全部不透明应失败', opaque.transparentFraction === 0 && !opaqueChecks[0].passed, {opaque,opaqueChecks});
    need('像素无法读取不能通过透明检查', !api.agentImageOutputChecks({background:'transparent'},{alpha:null})[0].passed);
    const animation = gif(2), goodGif = api.agentImageOutputChecks({outputFormat:'gif',gifFrameCount:2},{bytes:animation});
    need('合成GIF逐块数帧通过', api.countGifFrames(animation) === 2 && goodGif[0].passed, goodGif);
    need('GIF帧数不符拒绝', !api.agentImageOutputChecks({outputFormat:'gif',gifFrameCount:3},{bytes:animation})[0].passed);
    need('PNG冒充GIF拒绝', !api.agentImageOutputChecks({outputFormat:'gif',gifFrameCount:2},{bytes:transparentBytes})[0].passed);
    need('GIF缺省帧数按9核验', api.agentImageOutputChecks({outputFormat:'gif'},{bytes:gif(9)})[0].passed && !api.agentImageOutputChecks({outputFormat:'gif'},{bytes:gif(8)})[0].passed);
    need('截断GIF不能数帧成功', api.countGifFrames(animation.slice(0,-1)) === undefined);
    const svg = api.sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="red"/></svg>');
    const goodSvg = api.agentImageOutputChecks({outputFormat:'svg'},{bytes:bytes(svg)});
    need('经清理的SVG通过', goodSvg[0].passed,goodSvg);
    need('含脚本SVG拒绝', !api.agentImageOutputChecks({outputFormat:'svg'},{bytes:bytes(svg.replace('</svg>','<script>alert(1)</script></svg>'))})[0].passed);
    need('含事件或外链SVG拒绝', !api.agentImageOutputChecks({outputFormat:'svg'},{bytes:bytes(svg.replace('<rect ','<rect onload="alert(1)" href="https://bad.invalid/" '))})[0].passed);
    need('非SVG字节拒绝', !api.agentImageOutputChecks({outputFormat:'svg'},{bytes:transparentBytes})[0].passed);
    need('缺必需结果检查不能交付', !api.agentImageOutputChecksPassed({outputFormat:'gif'},[],1));
    need('完整通过的本地检查可交付', api.agentImageOutputChecksPassed({outputFormat:'gif'},goodGif,1));
    need('多图不能由一项通过检查冒领', !api.agentImageOutputChecksPassed({background:'transparent'},alphaChecks,2));
    need('多图一项失败应拒绝', !api.agentImageOutputChecksPassed({background:'transparent'},[...alphaChecks,...opaqueChecks],2));
    need('旧任务检查集保持兼容', api.agentImageOutputChecksPassed({},[],1));
    const review = async (data, src) => {
      const task = {id:'image',nodeId:'node',kind:'imageGen',agent:'production',data:{count:1,...data},status:'succeeded',quality:[],inputs:[],dependsOn:[],outputAssetIds:['asset'],inputSignature:'sig',outputFingerprint:'out',attempts:[{id:'attempt',status:'done',signature:'sig',outputFingerprint:'out',assetIds:['asset']}]};
      const asset = {id:'asset',kind:'image',path:src,boardId:'board',nodeId:'node',agentRun:{runId:'run',taskId:task.id,attemptId:'attempt'}};
      const node = {id:'node',type:'imageGen',position:{x:0,y:0},data:task.data};
      const run = {id:'run',goal:'图片',boardId:'board',conversationId:'conversation',revision:1,tasks:[task],goalSupervisor:{enabled:true,manifestFrozen:true,deliverables:[{id:'requirement',title:'图片',sourceText:'图片',kind:'image',required:true}]},goalLifecycle:{reviews:[{taskId:task.id,attemptId:'attempt',status:'done',sourceSnapshot:'review-source',report:{verdict:'PASS',findings:[]}}]}};
      globalThis.__outputBridge = {run,node,assets:[asset]};
      const result = await api.reviewAgentOutputs(run,task,{status:'done',outputs:[src],assetIds:['asset']}); task.quality = result.quality;
      const context = {boardId:'board',conversationId:'conversation',nodes:[node],edges:[],assets:[asset],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{asset:'hash'},reuseSourceHashes:{},taskSources:{image:{input:'sig',output:'out',lifecycleSource:'review-source'}}};
      return {result,task,run,context};
    };
    const transparentReview = await review({background:'transparent'},transparentSrc);
    need('bridge实际读取透明PNG并附证据', transparentReview.result.quality.some(check=>check.rule==='image-alpha'&&check.passed),transparentReview.result.quality);
    const opaqueSrc = canvas.toDataURL('image/png'), opaqueReview = await review({background:'transparent'},opaqueSrc);
    need('bridge不透明结果保留硬失败', opaqueReview.result.quality.some(check=>check.rule==='image-alpha'&&!check.passed),opaqueReview.result.quality);
    const gifSrc = 'data:image/gif;base64,' + btoa(String.fromCharCode(...animation));
    need('bridge实际GIF帧数通过', (await review({outputFormat:'gif',gifFrameCount:2},gifSrc)).result.quality.some(check=>check.rule==='image-gif'&&check.passed));
    need('bridge实际GIF帧数不符失败', (await review({outputFormat:'gif',gifFrameCount:3},gifSrc)).result.quality.some(check=>check.rule==='image-gif'&&!check.passed));
    const svgSrc = text => 'data:image/svg+xml;base64,' + btoa(text);
    const svgReview = await review({outputFormat:'svg'},svgSrc(svg));
    need('bridge实际安全SVG通过', svgReview.result.quality.some(check=>check.rule==='image-svg'&&check.passed));
    need('bridge实际脚本SVG失败', (await review({outputFormat:'svg'},svgSrc(svg.replace('</svg>','<script>alert(1)</script></svg>')))).result.quality.some(check=>check.rule==='image-svg'&&!check.passed));
    need('goal交付接纳有必需检查的当前结果', api.buildAgentGoalDeliveryEvidence(transparentReview.run,transparentReview.context).candidates.length===1);
    transparentReview.task.quality=[];
    need('goal交付拒绝漏掉透明检查的旧通过状态', api.buildAgentGoalDeliveryEvidence(transparentReview.run,transparentReview.context).candidates.length===0);
    need('goal交付拒绝透明检查失败', api.buildAgentGoalDeliveryEvidence(opaqueReview.run,opaqueReview.context).candidates.length===0);
    const oldReview=await review({},opaqueSrc);
    need('bridge与goal旧任务检查集不变', !oldReview.result.quality.some(check=>['image-alpha','image-gif','image-svg'].includes(check.rule))&&api.buildAgentGoalDeliveryEvidence(oldReview.run,oldReview.context).candidates.length===1);
    return checks;
  });
  results.push(...outcome);
  console.log('PASS 本地图片输出检查 ' + results.length + ' 项');
} finally {
  await browser.close();
  await fs.writeFile(path.join(evidence,'summary.json'),JSON.stringify({exitCode:results.length ? 0 : 1,results},null,2));
}

export { results as imageOutputCheckResults };

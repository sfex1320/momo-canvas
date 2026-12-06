/** 矢量入口：真实 GIF/SVG → PNG，原始媒体 SHA/无损工程包保持不变；原生计算仅录制参数。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/g26-core/vector-inputs');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? cache);
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const port = process.env.MOMO_QA_PORT ? Number(process.env.MOMO_QA_PORT) : undefined;
assert(port === undefined || Number.isInteger(port) && port > 0 && port <= 65535, 'QA端口须为合法整数');
const origin = port ? `http://127.0.0.1:${port}` : 'http://localhost';
const mocks = {
  'localModelRegistry': 'export const modelFilePath=()=>{throw Error("不读取本机模型")};export const bundledModelPath=modelFilePath;',
  'stores/boardStore': 'export const useBoard={getState(){throw Error("不读取用户画布")}};',
  'nodeImages': 'export const nodeMainImage=()=>undefined;',
  'runControl': 'export const useRunTasks={getState(){throw Error("不读取用户任务")}};',
  'quickElementRules': 'export const quickElementReady=()=>false;',
  'vectorRebuild/structured/paletteClient': 'export async function probeImageTransparency(){return undefined;}',
  'services/assetFiles': 'export const localAssetPath=src=>src.startsWith("G:/")?src:null;export async function fetchBytes(src){const v=globalThis.vectorInputFiles[src];if(!v)throw Error("未授权的媒体读取");return v;}',
  '@tauri-apps/api/core': 'export async function invoke(command,args){globalThis.vectorInputNative.push({command,args});return {};}',
  '@tauri-apps/plugin-fs': 'export async function readTextFile(){throw Error("不读取用户分析图")};export async function readFile(){return globalThis.vectorInputGuide;}',
};
const browserCode = String.raw`
import { probeVectorAsset } from './src/core/vectorRebuild/store';
import { prepareSmartVectorInput, invokeSmartVector, smartVectorReport } from './src/core/vectorRebuild/smartNative';
import { inlineVectorMedia } from './src/core/vectorRebuild/media';
import { sha256Hex } from './src/core/vectorRebuild/hash';
import { pixelsPng, readImagePixels } from './src/core/imagePixels';
globalThis.vectorInputQA={done:false,checks:[]};const qa=globalThis.vectorInputQA;
const check=(name,value)=>{if(!value)throw Error(name);qa.checks.push({name,passed:true});};
const png=bytes=>[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
const dataUrl=(bytes,mime)=>'data:'+mime+';base64,'+btoa(String.fromCharCode(...bytes));
globalThis.vectorInputFiles={};globalThis.vectorInputNative=[];
(async()=>{try{
 const gif=Uint8Array.from(atob('R0lGODlhAgABAIAAAP8AAAD/ACH5BAEKAAAALAAAAAACAAEAAAICBAoAOw=='),c=>c.charCodeAt(0));
 const svg=new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"><rect width="16" height="16" fill="red"/><rect x="16" width="16" height="16" fill="blue"/></svg>');
 const pixels=new Uint8ClampedArray(8*4*4);for(let i=0;i<pixels.length;i+=4){pixels[i]=18;pixels[i+1]=90;pixels[i+2]=220;pixels[i+3]=255;}
 const staticSrc=await pixelsPng({width:8,height:4,data:pixels}),staticBytes=new Uint8Array(await (await fetch(staticSrc)).arrayBuffer());
 const cfg={preset:'poster',colorMode:'color',hierarchical:'stacked',colorPrecision:6,filterSpeckle:4,pathPrecision:4,geometry:'spline'};
 for(const [name,bytes,mime,width,height]of [['GIF',gif,'image/gif',2,1],['SVG',svg,'image/svg+xml',32,16],['PNG',staticBytes,'image/png',8,4]]){
  const src='G:/qa-'+name.toLowerCase()+'.'+(name==='SVG'?'svg':name.toLowerCase());globalThis.vectorInputFiles[src]={bytes,mime};
  const hash=await sha256Hex(bytes),probe=await probeVectorAsset(src,7);
  check(name+' 探针保留原始媒体SHA和地址',probe.hash===hash&&probe.src===src&&probe.revision===7);check(name+' 探针尺寸正确',probe.width===width&&probe.height===height);
  check(name+' 像素处理输入为PNG',png(probe.bytes));
  if(name!=='PNG')check(name+' 探针说明转换路线',probe.inputNote?.includes(name)&&probe.inputNote.includes('PNG'));
  else check('旧静态图片字节和对象身份保留',probe.bytes===bytes);
  const prepared=await prepareSmartVectorInput(src,cfg);
  check(name+' 智能矢量SHA身份使用原始字节',prepared.sourceBytes===bytes&&await sha256Hex(prepared.sourceBytes)===hash);
  check(name+' 智能矢量实际输入为PNG',png(prepared.bytes));
  await invokeSmartVector('qa','G:/qa-output.svg',cfg,prepared,null);const call=globalThis.vectorInputNative.at(-1);
  check(name+' 原生调用使用转换后字节',call.command==='vectorize_image'&&png(call.args.inputBytes));
  if(name!=='PNG'){
   const summary=smartVectorReport({pathCount:1,width,height,elapsedMs:1,candidates:1,anchors:4,anchorBudget:10,qualityPassed:null,shapeCount:0},prepared.autoNote,prepared.usedGuide);
   check(name+' 结果详情包含转换说明',summary.reportDetail.includes(name)&&summary.reportDetail.includes('PNG'));
  }
  const packed=await inlineVectorMedia({vectorRebuild:{source:{src,hash},candidates:[]}});
  check(name+' 完整工程包无损保存原始媒体',packed.vectorRebuild.source.src===dataUrl(bytes,mime));
 }
 const guideSrc='G:/qa-gif.gif';globalThis.vectorInputGuide=staticBytes;
 const guided=await prepareSmartVectorInput(guideSrc,cfg,{type:'enhanceLocal',data:{vectorGuidePath:'G:/qa-guide.png'}});
 await invokeSmartVector('qa-guide','G:/qa-guide-output.svg',cfg,guided,null);const guidedArgs=globalThis.vectorInputNative.at(-1).args;
 check('保结构guide继续作为实际描摹输入',guided.usedGuide&&guidedArgs.inputBytes===staticBytes);
 check('有guide时源图回评也使用PNG首帧',png(guidedArgs.referenceBytes)&&!png(guided.sourceBytes));
 const noDims=new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><rect width="3" height="3"/></svg>');globalThis.vectorInputFiles['G:/no-dims.svg']={bytes:noDims,mime:'image/svg+xml'};
 let rejected='';try{await probeVectorAsset('G:/no-dims.svg',0);}catch(e){rejected=String(e);}check('无固定尺寸SVG给出明确提示',/没有固定尺寸|宽高|viewBox/.test(rejected));
 const huge=new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="17000" height="1"><rect width="17000" height="1"/></svg>');globalThis.vectorInputFiles['G:/huge.svg']={bytes:huge,mime:'image/svg+xml'};
 let oversized='';try{await probeVectorAsset('G:/huge.svg',0);}catch(e){oversized=String(e);}check('本地原图尺寸超过既有上限时明确拒绝，不静默缩小',/超出.*上限|尺寸过大/.test(oversized));
 const ctrl=new AbortController();ctrl.abort();let aborted=false;try{await probeVectorAsset('G:/qa-gif.gif',0,ctrl.signal);}catch(e){aborted=e.name==='AbortError';}check('已取消输入不进入转换',aborted);
 qa.done=true;
}catch(e){qa.error=e.stack??String(e);qa.done=true;}})();
`;
const bundle = await build({ stdin: { contents: browserCode, resolveDir: root, sourcefile: 'gpt26-vector-inputs.ts', loader: 'ts' }, bundle: true, platform: 'browser', format: 'iife', write: false, logLevel: 'silent', plugins: [{ name: '只隔离画布与原生计算边界', setup(b) {
  b.onResolve({ filter: /.*/ }, a => {
    if (mocks[a.path]) return { path: a.path, namespace: 'offline' };
    if (!a.path.startsWith('.')) return;
    const resolved = path.resolve(a.resolveDir, a.path).replaceAll('\\', '/');
    const match = Object.keys(mocks).find(k => resolved === path.resolve(root, 'src/core', k).replaceAll('\\', '/'));
    if (match) return { path: match, namespace: 'offline' };
  });
  b.onLoad({ filter: /.*/, namespace: 'offline' }, a => ({ contents: mocks[a.path], loader: 'js' }));
} }] });
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const page = await browser.newPage(), errors = [], external = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => { const url = route.request().url();if (url === origin + '/') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' });external.push(url);return route.abort(); });
  await page.goto(origin, { timeout: 120000 }); await page.addScriptTag({ content: bundle.outputFiles[0].text }); await page.waitForFunction(() => globalThis.vectorInputQA?.done, { timeout: 45000 });
  const result = await page.evaluate(() => globalThis.vectorInputQA);
  await fs.writeFile(path.join(evidence, 'vector-inputs-summary.json'), JSON.stringify({ ...result, errors, external, modelCalls: 0, nativeComputations: 0 }, null, 2) + '\n');
  assert.equal(result.error, undefined, result.error);assert.deepEqual(errors, []);assert.deepEqual(external, []);
  console.log(`PASS ${result.checks.length} vector original SHA / first-frame PNG / native recording / lossless packaging checks`);
} finally { await browser.close(); }

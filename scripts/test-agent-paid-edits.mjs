// 真实浏览器像素与单次模型桩；不连接MOMO、网络模型、OCR/Python或GPU。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const root = process.cwd(), require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-paid/edits'), evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/paid/edits');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true }); Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const schemaBundle = await build({ stdin: { contents: "export * from './src/core/agentRuntime/derivedCapabilities/imageEdit'; export * from './src/core/agentRuntime/derivedCapabilities/paidImageEdit';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const schemaModule = { exports: {} }; new Function('module', 'exports', 'require', schemaBundle.outputFiles[0].text)(schemaModule, schemaModule.exports, require);
const { imageEditCapability: capability, resolvePaidOutpaint } = schemaModule.exports; let checks = 0;
const ok = (value, label) => { assert(value, label); checks++; };
const valid = [
  { operation: 'outpaint', direction: 'left', pixels: 30 }, { operation: 'outpaint', direction: 'all', pixels: 12, prompt: '自然延伸' }, { operation: 'outpaint', aspect: '16:9', anchor: 'center' },
  { operation: 'inpaint', rect: { x: .2, y: .2, w: .3, h: .4 }, prompt: '改成蓝色' }, { operation: 'inpaint', keyword: '左侧椅子', regionModelId: 'offline::vision' },
  { operation: 'textEdit', oldText: '春日', newText: '秋日', rect: { x: .1, y: .2, w: .5, h: .2 } }, { operation: 'textEdit', oldText: '春日', newText: '秋日', keyword: '主标题' },
];
for (const data of valid) { assert.doesNotThrow(() => capability.validate(data)); ok(capability.costClassFor(data) === 'paid', '所有新操作均为paid'); }
for (const data of [
  { operation: 'outpaint' }, { operation: 'outpaint', direction: 'left', pixels: 0 }, { operation: 'outpaint', direction: 'left', pixels: 1.5 }, { operation: 'outpaint', direction: 'left', pixels: 8193 }, { operation: 'outpaint', direction: 'diagonal', pixels: 4 },
  { operation: 'outpaint', direction: 'left', pixels: 4, aspect: '1:1' }, { operation: 'outpaint', aspect: '0:1' }, { operation: 'outpaint', aspect: '16:1', anchor: 'random' }, { operation: 'outpaint', aspect: '100:1' },
  { operation: 'inpaint' }, { operation: 'inpaint', rect: { x: .9, y: 0, w: .2, h: .5 } }, { operation: 'inpaint', rect: { x: 0, y: 0, w: .01, h: .01 } }, { operation: 'inpaint', rect: { x: 0, y: 0, w: 1, h: 1 } }, { operation: 'inpaint', keyword: '' },
  { operation: 'inpaint', rect: { x: .2, y: .2, w: .3, h: .4 }, keyword: '椅子' }, { operation: 'inpaint', rect: { x: .2, y: .2, w: .3, h: .4 }, regionModelId: 'bad' },
  { operation: 'textEdit', oldText: '春日', newText: '春日', keyword: '标题' }, { operation: 'textEdit', oldText: '', newText: '秋日', keyword: '标题' }, { operation: 'textEdit', oldText: '春日', newText: '秋日' },
  { operation: 'outpaint', direction: 'left', pixels: 5, result: 'spoof' }, { operation: '__proto__', pixels: 3 },
]) { assert.throws(() => capability.validate(data)); checks++; }
assert.deepEqual(resolvePaidOutpaint({ operation: 'outpaint', direction: 'left', pixels: 20 }, { w: 100, h: 60 }), { w: 120, h: 60, l: 20, r: 0, t: 0, b: 0, pads: { left: .2, right: 0, up: 0, down: 0 } }); checks++;
const aspect = resolvePaidOutpaint({ operation: 'outpaint', aspect: '16:9', anchor: 'top-left' }, { w: 100, h: 100 }); ok(aspect.w === 178 && aspect.h === 100 && aspect.l === 0 && aspect.t === 0, '比例扩图只扩展、不裁切原图');
assert.throws(() => resolvePaidOutpaint({ operation: 'outpaint', aspect: '1:1' }, { w: 100, h: 100 }), /无需扩图/); checks++;
assert.throws(() => resolvePaidOutpaint({ operation: 'outpaint', direction: 'all', pixels: 8192 }, { w: 100, h: 100 }), /安全上限/); checks++;
const variants = capability.schemaVariants(); ok(variants.filter(v => ['outpaint', 'inpaint', 'textEdit'].includes(v.properties.operation.const)).length === 6, '三操作均有两个明确schema分支');
for (const variant of variants.filter(v => ['inpaint', 'textEdit'].includes(v.properties.operation.const))) { ok(!(variant.properties.rect && variant.properties.keyword), '矩形和关键词不能在同一schema分支'); if (variant.properties.rect) ok(!variant.properties.regionModelId, '矩形不暴露多余定位模型'); }
const browserCode = String.raw`
import { runAgentPaidImageEdit as run, inspectAgentPaidImageEdit as inspect } from './src/core/agentRuntime/derivedPaidImageEdit';
import { imageEditCapability as c } from './src/core/agentRuntime/derivedCapabilities/imageEdit';
import { readImagePixels, pixelsPng } from './src/core/imagePixels';
import { elementTextPrompt } from './src/core/editPrompts';
import { buildInpaintEditRequest, buildOutpaintEditRequest } from './src/core/paidImageEditCore';
const q = globalThis.__paid = { card: { id:'offline',model:'gpt-image-2.5',name:'离线模型',protocol:'openai' }, posts:0, mode:'success', calls:[], used:false, received:0, assets:0, failures:[], raw:[], usage:[] };
globalThis.paidQA={done:false,checks:0,cases:[]}; const qa=globalThis.paidQA;
const ok=(value,label)=>{if(!value)throw Error(label);qa.checks++;};
const fixture=async(w,h,alpha=false)=>{const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;data[i]=(x*5)%256;data[i+1]=(y*7)%256;data[i+2]=(x*13+y*11)%256;data[i+3]=alpha?x<w/3?0:x<2*w/3?127:255:255;}return pixelsPng({width:w,height:h,data});};
const reset=()=>{q.posts=0;q.calls=[];q.used=false;q.received=0;q.assets=0;q.failures=[];q.raw=[];q.usage=[];q.mode='success';q.card={id:'offline',model:'gpt-image-2.5',name:'离线模型',protocol:'openai'};};
const hooks=()=>({owner:{runId:'r',boardId:'b',taskId:'t',nodeId:'n',attemptId:'a',revision:1},beforeRequest:async r=>{if(q.used)throw Error('原请求已提交且结果未知，禁止重投');q.used=true;return 'request-1';},assertCurrent(){},assertReceiptOwner(){},received:async()=>{q.received++;},accepted:async()=>{},progress:async()=>{},assets:async()=>{q.assets++;},failed:async(_id,code)=>{q.failures.push(code);}});
const opts=()=>({imageRequests:hooks(),onRequestImages:async(_id,images)=>{q.raw.push(...images);q.assets++;}});
const checkOutput=async(src,result,data)=>{const f=await inspect(src,result.outputs,data,result.facts);return c.outputChecks({...data,status:'done',results:result.outputs.map(o=>o.src)},{width:result.outputs[0].w,height:result.outputs[0].h,paidEditFacts:f});};
try{
 const src=await fixture(128,96), source=await readImagePixels(src), rect={x:.25,y:.25,w:.5,h:.5};
 for(const data of [{operation:'outpaint',direction:'horizontal',pixels:32,modelId:'offline::gpt-image-2.5',prompt:'延伸背景'},{operation:'inpaint',rect,modelId:'offline::gpt-image-2.5',prompt:'换为蓝色'},{operation:'textEdit',rect,oldText:'春日',newText:'秋日',modelId:'offline::gpt-image-2.5'}]){
  reset();q.w=data.operation==='outpaint'?192:128;q.h=96;
  const result=await run(src,data,undefined,()=>{},()=>{},opts()); const pass=await checkOutput(src,result,data);
  ok(pass.every(r=>r.passed),data.operation+'实际文件交付门通过');ok(q.posts===1&&q.received===1&&q.assets===1,data.operation+'一次提交且原图单独收录');ok(q.calls[0].singleSubmit===true&&q.calls[0].operation==='edit',data.operation+'复用统一严格编辑请求');ok(result.report.includes('Agent'),data.operation+'结果说明可见');
  ok(q.usage.length===1&&q.usage[0].ok===true&&q.usage[0].images===1&&q.usage[0].durMs>=0,data.operation+'成功一次用量记录与耗时');
  const after=await readImagePixels(src);ok(after.data.every((v,i)=>v===source.data[i]),data.operation+'不改原图');
  const decoded=await readImagePixels(result.outputs[0].src);decoded.data[(data.operation==='outpaint'?32:0)*4]^=127;const tampered=await pixelsPng(decoded);const bad=await checkOutput(src,{...result,outputs:[{...result.outputs[0],src:tampered}]},data);ok(bad.some(r=>!r.passed&&r.rule==='derived-preserved-pixels'),data.operation+'同尺寸范围外改动拒绝');
  reset();q.w=data.operation==='outpaint'?192:128;q.h=96;q.mode='refused';let refused=false;try{await run(src,data,undefined,()=>{},()=>{},opts());}catch(e){refused=/content_policy/.test(String(e));}ok(refused&&q.posts===1&&q.failures[0]==='provider-rejected',data.operation+'模型拒绝不重试');
  reset();q.mode='bad';q.w=80;q.h=80;let invalid=false;try{await run(src,data,undefined,()=>{},()=>{},opts());}catch(e){invalid=/合成/.test(String(e));}ok(invalid&&q.posts===1&&q.raw.length===1,data.operation+'比例不合格保留原输出');
  reset();let unauthorized=false;try{await run(src,data);}catch(e){unauthorized=/授权/.test(String(e));}ok(unauthorized&&q.posts===0&&q.usage.length===0,data.operation+'未获未知费用授权不提交不记费');
  reset();q.mode='unknown';const unknownOpts=opts();let unknown=false;try{await run(src,data,undefined,()=>{},()=>{},unknownOpts);}catch(e){unknown=/network timeout/.test(String(e));}ok(unknown&&q.posts===1&&q.failures[0]==='request-error',data.operation+'提交未知异常向上保留');try{await run(src,data,undefined,()=>{},()=>{},unknownOpts);}catch{}ok(q.posts===1&&q.usage.length===1&&q.usage[0].ok===false,data.operation+'未知原意图禁止重复POST且不重复记费');
  qa.cases.push(data.operation);
 }
 for(const operation of ['inpaint','textEdit']){
  reset();q.w=128;q.h=96;const data={operation,modelId:'offline::gpt-image-2.5',regionModelId:'offline::vision',keyword:'主标题',...(operation==='textEdit'?{oldText:'春日',newText:'秋日'}:{prompt:'去掉标题'})};let located=0;
  const result=await run(src,data,undefined,()=>{},()=>{},{...opts(),locateRegion:async()=>{located++;return {regions:[{id:'title',name:'主标题',box:[.25,.25,.75,.75],positivePoints:[[.5,.5]],negativePoints:[]}]};}});
  ok(located===1&&q.posts===1,(operation+'关键词只定位一次只编辑一次'));ok((await checkOutput(src,result,data)).every(r=>r.passed),'关键词结果按保存目标框重建蒙版');
  const wrong=await inspect(src,result.outputs,{...data,keyword:'别的区域'},result.facts);ok(c.outputChecks(data,{width:128,height:96,paidEditFacts:wrong}).some(r=>r.rule==='derived-edit-mask'&&!r.passed),'关键词绑定变化拒绝旧范围');
  const missingFacts=await inspect(src,result.outputs,data);ok(c.outputChecks(data,{width:128,height:96,paidEditFacts:missingFacts}).some(r=>r.rule==='derived-edit-mask'&&!r.passed),'关键词缺原定位结果不能凭自报通过');
  reset();let missing=false;try{await run(src,data,undefined,()=>{},()=>{},opts());}catch(e){missing=/定位/.test(String(e));}ok(missing&&q.posts===0,'缺授权定位端口不提交图片');
  reset();let overMask=false;try{await run(src,data,undefined,()=>{},()=>{},{...opts(),locateRegion:async()=>({regions:[{id:'whole',name:'整个画面',box:[0,0,1,1],positivePoints:[[.5,.5]],negativePoints:[]}]})});}catch(e){overMask=/0.5%到90%/.test(String(e));}ok(overMask&&q.posts===0,'关键词得到过大的实际蒙版在图片提交前拒绝');
 }
 reset();const tiny=await fixture(8,8);let emptyMask=false;try{await run(tiny,{operation:'inpaint',rect:{x:0,y:0,w:.005,h:1},modelId:'offline::gpt-image-2.5'},undefined,()=>{},()=>{},opts());}catch(e){emptyMask=/0.5%到90%/.test(String(e));}ok(emptyMask&&q.posts===0,'归一化框舍入为空必须按实际像素拒绝');
 reset();q.w=128;q.h=96;const alpha=await fixture(128,96,true),alphaResult=await run(alpha,{operation:'inpaint',rect,modelId:'offline::gpt-image-2.5'},undefined,()=>{},()=>{},opts());ok((await checkOutput(alpha,alphaResult,{operation:'inpaint',rect,modelId:'offline::gpt-image-2.5'})).every(r=>r.passed),'透明原图蒙版外RGBA精确保留');
 reset();q.w=192;q.h=96;const alphaOut=await run(alpha,{operation:'outpaint',direction:'horizontal',pixels:32,modelId:'offline::gpt-image-2.5'},undefined,()=>{},()=>{},opts());ok((await checkOutput(alpha,alphaOut,{operation:'outpaint',direction:'horizontal',pixels:32,modelId:'offline::gpt-image-2.5'})).every(r=>r.passed),'透明扩图原图矩形RGBA精确保留');
 reset();q.w=128;q.h=96;q.mode='unchanged';const unchanged=await run(src,{operation:'textEdit',rect,oldText:'春日',newText:'秋日',modelId:'offline::gpt-image-2.5'},undefined,()=>{},()=>{},opts());ok((await checkOutput(src,unchanged,{operation:'textEdit',rect,oldText:'春日',newText:'秋日',modelId:'offline::gpt-image-2.5'})).some(r=>r.rule==='derived-edit-change'&&!r.passed),'同图无实际改字不能自动通过');
 reset();q.card={id:'different',model:'fallback',name:'禁止备用',protocol:'openai'};let switched=false;try{await run(src,{operation:'inpaint',rect,modelId:'offline::gpt-image-2.5'},undefined,()=>{},()=>{},opts());}catch(e){switched=/失效/.test(String(e));}ok(switched&&q.posts===0,'冻结模型失效不能换服务商');
 reset();q.card={id:'offline',model:'member-image',name:'会员',protocol:'codex'};q.w=128;q.h=96;const subData={operation:'inpaint',rect,modelId:'offline::member-image'};let subBlocked=false;try{await run(src,subData);}catch(e){subBlocked=/授权/.test(String(e));}ok(subBlocked&&q.posts===0,'会员仍需父意图授权');const sub=await run(src,subData,undefined,()=>{},()=>{},{subscriptionAuthorized:true});ok(q.posts===1&&(await checkOutput(src,sub,subData)).every(r=>r.passed),'会员沿授权父意图单次编辑');
 ok(elementTextPrompt('旧','新').includes('纯白'),'人工元素改字默认提示词不变');ok(elementTextPrompt('旧','新','preserve').includes('保留原图背景'),'整图局部改字保留背景');
 const maskData=new Uint8ClampedArray(128*96*4);for(let y=24;y<72;y++)for(let x=32;x<96;x++)maskData.fill(255,(y*128+x)*4,(y*128+x+1)*4);const mask=await pixelsPng({width:128,height:96,data:maskData});const request=await buildInpaintEditRequest(src,mask,'只改选区',{id:'g',model:'banana',name:'g',protocol:'gemini'},{w:128,h:96});ok(request.refImages.length===2&&!request.mask,'指令式仍给原图与标注图');let invalidChannel=false;try{await buildInpaintEditRequest(src,mask,'修改',{id:'g',model:'banana',name:'g',protocol:'gemini'},{w:128,h:96},'mask');}catch(e){invalidChannel=/没有蒙版/.test(String(e));}ok(invalidChannel,'不支持mask的协议仍拒绝，不偷偷换通道');
 qa.done=true;
}catch(e){qa.error=e.stack??String(e);qa.done=true;}
`;
const stubs = {
  settings: "export const resolveModelCard=()=>globalThis.__paid.card;",
  // 字段、配字与像素实现仍为真；仅拒绝本专项未授权的原生字体读取。
  nativeFonts: "export const posterFonts=()=>{throw Error('本图片编辑测试禁止读取本机字体')};",
  usage: "export const useUsage={getState:()=>({loaded:true,init:async()=>{},record:(_card,opts)=>globalThis.__paid.usage.push(opts)})};",
  generation: String.raw`import {createImageRequestError} from 'agent-real-image-request-outcome';export async function generateImage(card,req){const q=globalThis.__paid;q.calls.push(req);let id;
if(req.imageRequests){id=await req.imageRequests.beforeRequest({protocol:card.protocol,requestSha256:'a'.repeat(64),requestedImages:1});req.imageRequests.assertCurrent();}q.posts++;
if(q.mode==='unknown'){await req.imageRequests?.failed(id,'request-error');throw Error('network timeout after submitted');}
if(q.mode==='refused'){const error=createImageRequestError(400,JSON.stringify({error:{type:'invalid_request_error',code:'content_policy_violation',message:'content policy rejected'}}),'content_policy rejected');await req.imageRequests?.failed(id,'provider-rejected',error);throw error;}
const c=document.createElement('canvas');c.width=q.w;c.height=q.h;const ctx=c.getContext('2d');ctx.fillStyle='#32bbdf';ctx.fillRect(0,0,c.width,c.height);let image=c.toDataURL('image/png');if(q.mode==='unchanged')image=req.refImages[0];
if(req.imageRequests){await req.imageRequests.received(id,1);await req.onRequestImages(id,[image]);}return [image];}`,
  assets: "export const fetchBytes=()=>{throw Error('离线测试不读资产或外网')};",
};
const bundle = await build({ stdin: { contents: browserCode, resolveDir: root, sourcefile: 'paid-edits-browser.ts', loader: 'ts' }, bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent', plugins: [{ name: '收费服务离线边界', setup(b) { b.onResolve({filter:/^agent-real-image-request-outcome$/},()=>({path:path.join(root,'src/core/imageRequestOutcome.ts')})); b.onResolve({ filter: /(?:stores\/settingsStore|stores\/usageStore|imageGeneration|services\/assetFiles|services\/posterLocal)$/ }, a => ({ path: a.path.endsWith('posterLocal') ? 'nativeFonts' : a.path.endsWith('settingsStore') ? 'settings' : a.path.endsWith('usageStore') ? 'usage' : a.path.endsWith('imageGeneration') ? 'generation' : 'assets', namespace: 'offline' })); b.onLoad({ filter: /.*/, namespace: 'offline' }, a => ({ contents: stubs[a.path], loader: 'js' })); } }] });
await fs.writeFile(path.join(cache, 'browser.js'), bundle.outputFiles[0].text);
const port = Number(process.env.MOMO_QA_PORT ?? 2181); assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && (port < 1761 || port > 1860), 'paid edits须使用合法整数QA端口，并避开系统保留段');
const origin = 'http://127.0.0.1:' + port, server = http.createServer((req, res) => { res.setHeader('Content-Type', req.url === '/browser.js' ? 'application/javascript' : 'text/html'); res.end(req.url === '/browser.js' ? bundle.outputFiles[0].text : '<!doctype html><meta charset="utf-8"><script type="module" src="/browser.js"></script>'); });
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
let browser; const errors = [], externalRequests = [];
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' }); const page = await browser.newPage(); page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) { externalRequests.push(url.origin); return route.abort(); } return route.continue(); });
  await page.goto(origin, { timeout: 120000 }); await page.waitForFunction(() => globalThis.paidQA?.done, { timeout: 45000 }); const result = await page.evaluate(() => globalThis.paidQA);
  await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify({ nodeChecks: checks, browser: result, errors, externalRequests, modelCalls: 0 }, null, 2) + '\n');
  assert.equal(result.error, undefined, result.error); assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); console.log(`PASS ${checks + result.checks} paid edit schema / strict submit / actual RGBA / inspection assertions`);
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }

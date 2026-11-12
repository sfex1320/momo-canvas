/** GPT Image 2.6 型号/尺寸与标注层：纯请求构造和真实浏览器像素，不调用模型。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/g26-core/model-markup');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? cache);
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const bundle = await build({ entryPoints: ['src/core/modelMeta.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, require);
const meta = mod.exports; let checks = 0;
const ok = (value, name) => { assert(value, name); checks++; };
const card = (model, protocol = 'openai') => ({ id: 'offline', name: '离线模型', role: 'image', model, protocol, baseUrl: 'https://api.grsai.com/v1', apiKey: 'offline' });
for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-relay-alias']) {
  ok(meta.isGptImage26(model), model + '按前缀识别');
  ok(meta.gptQualities(model).length === 6, model + '支持六档质量');
  ok(meta.transparentBackgroundSupport(card(model)).supported, model + '透明背景可用');
  ok(meta.grsaiGptRoute(card(model, 'custom:grsai')).protocol === 'openai', model + '走Grsai OpenAI图片接口');
  ok(meta.gptImage26Features(card(model)).gif && meta.gptImage26Features(card(model)).svg, model + '新格式可用');
}
ok(meta.gptImageVariant('gpt-image-2.6-flare') === 'Flare · 快速创作', 'Flare型号说明');
ok(meta.gptImageVariant('gpt-image-2.6-sunburst') === 'Sunburst · 复杂创作', 'Sunburst型号说明');
for (const model of ['gpt-image-2.5', 'gpt-image-2', 'flux-2', 'gpt-image-2.60-flare']) ok(!meta.isGptImage26(model), model + '不误识别成2.6');
ok(meta.gptQualities('gpt-image-2.5-flare').length === 6 && meta.gptQualities('gpt-image-2').length === 4, '旧型号质量档位保留');
for (const protocol of ['codex', 'gemini', 'custom:relay']) {
  ok(!meta.gptImage26Features(card('gpt-image-2.6-flare', protocol)).gif, protocol + '不发新格式');
  ok(!meta.gptMarkupSupport(card('gpt-image-2.6-flare', protocol)).supported, protocol + '无标注参数');
}
const catalogBundle = await build({ entryPoints: ['src/core/modelCatalog.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '目录离线依赖', setup(b) {
  b.onResolve({ filter: /(?:stores\/settingsStore|services\/http|persist|utils)$/ }, a => ({ path: a.path, namespace: 'offline' }));
  b.onLoad({ filter: /.*/, namespace: 'offline' }, a => ({ contents: a.path.endsWith('settingsStore') ? 'export const useSettings={getState(){throw Error("不读取用户设置")}};' : a.path.endsWith('http') ? 'export function xfetch(){throw Error("不连接网络")}; export const trimBase=s=>s;' : a.path.endsWith('utils') ? 'export const isTauri=false;' : 'export async function loadJSON(){throw Error("不读用户数据")};export async function saveJSON(){throw Error("不写用户数据")};', loader: 'js' }));
} }] });
const catalogMod = { exports: {} }; new Function('module', 'exports', 'require', catalogBundle.outputFiles[0].text)(catalogMod, catalogMod.exports, require);
const provider = { id: 'p', models: { image: { protocol: 'openai', models: ['gpt-image-2.5'] } } };
const appended = catalogMod.exports.appendImageModels(provider, ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.5', 'other', 'gpt-image-2']);
assert.deepEqual(appended.models.image.models, ['gpt-image-2.5', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']); checks++;
const ts = require('typescript'), nodeEdit = await fs.readFile('src/core/nodeEdit.ts', 'utf8');
const ast = ts.createSourceFile('nodeEdit.ts', nodeEdit, ts.ScriptTarget.Latest, true);
const inpaint = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'applyInpaintInner');
assert(inpaint, '实际局部重绘入口存在');
const applyBody = ts.transpileModule(inpaint.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const browserCode = String.raw`
import { buildInpaintEditRequest, buildOutpaintEditRequest } from './src/core/paidImageEditCore';
import { readImagePixels, pixelsPng } from './src/core/imagePixels';
import { maskCoverage } from './src/core/maskCanvas';
import { imageDims } from './src/core/imageInfo';
globalThis.markupQA={done:false,checks:0};const qa=globalThis.markupQA;
const ok=(v,name)=>{if(!v)throw Error(name);qa.checks++;};
const card=(model,protocol='openai')=>({id:'offline',name:'离线模型',model,protocol,role:'image',baseUrl:'https://offline.invalid',apiKey:'offline'});
(async()=>{try{
 const w=96,h=64,raw=new Uint8ClampedArray(w*h*4);for(let i=0;i<raw.length;i+=4){raw[i]=20;raw[i+1]=70;raw[i+2]=180;raw[i+3]=255;}
 const src=await pixelsPng({width:w,height:h,data:raw}),maskData=new Uint8ClampedArray(w*h*4);
 for(let y=16;y<48;y++)for(let x=24;x<72;x++){const i=(y*w+x)*4;maskData[i]=maskData[i+1]=maskData[i+2]=maskData[i+3]=255;}
 const mask=await pixelsPng({width:w,height:h,data:maskData});
 for(const model of ['gpt-image-2.5-flare','gpt-image-2.6-flare','gpt-image-2.6-sunburst']){
  const req=await buildInpaintEditRequest(src,mask,'把红色圈内的杯子改为蓝色',card(model),{w,h},'markup');
  ok(req.markup?.startsWith('data:image/png;base64,'),'真实PNG标注层');ok(req.refImages?.length===1&&req.refImages[0]===src&&!req.mask,'只传原图与markup，不带mask');
  ok(req.prompt.includes('按图上标注修改'),'提示词指明标注引导');const pixels=await readImagePixels(req.markup);ok(pixels.width===w&&pixels.height===h,'标注与原图同尺寸');
  let transparent=0,painted=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,inside=x>=24&&x<72&&y>=16&&y<48;if(!inside){ok(pixels.data[i+3]===0,'笔迹外完全透明');transparent++;}else{ok(pixels.data[i+3]===255,'笔迹区域保留Alpha');ok(pixels.data[i]>200&&pixels.data[i+1]<100&&pixels.data[i+2]<150,'白色蒙版转换为显示层红色笔迹');painted++;}}
  ok(transparent>0&&painted>0,'既有笔迹也有透明像素');
 }
 for(const c of [card('gpt-image-2'),card('gpt-image-2.6-flare','codex'),card('gpt-image-2.6-flare','gemini'),card('gpt-image-2.6-flare','custom:relay')]){
  let error='';try{await buildInpaintEditRequest(src,mask,'修改',c,{w,h},'markup');}catch(e){error=String(e);}ok(/标注/.test(error),'不支持的型号或协议中文报错');
 }
 for(const invalid of [new Uint8ClampedArray(w*h*4),new Uint8ClampedArray(w*h*4).fill(255)]){
  let error='';try{await buildInpaintEditRequest(src,await pixelsPng({width:w,height:h,data:invalid}),'修改',card('gpt-image-2.6-flare'),{w,h},'markup');}catch(e){error=String(e);}ok(/透明|标注|笔迹/.test(error),'空白或无透明像素的标注层拒绝');
 }
 const regular=await buildInpaintEditRequest(src,mask,'只改选区',card('gpt-image-2.5'),{w,h},'auto');ok(regular.mask&&!regular.markup&&regular.refImages.length===1,'旧蒙版通道不变');
 const oldOut=await buildOutpaintEditRequest(src,{left:0,right:.5,up:0,down:0},'扩展',card('gpt-image-2.5'),{w:1024,h:1024},'instruct');
 const newOut=await buildOutpaintEditRequest(src,{left:0,right:.5,up:0,down:0},'扩展',card('gpt-image-2.6-flare'),{w:1024,h:1024},'instruct');ok(newOut.size===oldOut.size,'2.6扩图沿用2.5尺寸规则');
 let invalidOut=false;try{await buildOutpaintEditRequest(src,{left:0,right:4,up:0,down:0},'扩展',card('gpt-image-2.6-flare'),{w:1024,h:1024},'instruct');}catch(e){invalidOut=/2\.5.*2\.6.*1:3/.test(String(e));}ok(invalidOut,'2.6扩图比例越界中文错误');
 const useUi={getState:()=>({mediaEdit:me,closeMediaEdit(){}})},useBoard={getState:()=>({nodes:[{id:'n',data:{}}]})};let me={nodeId:'n',mode:'inpaint',mask,channel:'markup',preserveInpaint:true,prompt:'修改'},finish;
 const nodeMainImage=()=>src,setStatus=()=>{},toast=()=>{},resolveModelCard=()=>card('gpt-image-2.6-flare'),mediaRequest=()=>({}),generateImage=async()=>[src],finishResolutionEdit=async(...args)=>{finish=args;},errMsg=String,isAbortError=()=>false,pushError=(...args)=>{throw Error(args.join(' '));};
 __APPLY_INPAINT__
 await applyInpaintInner('n');ok(finish?.[7]===false,'标注引导不把笔迹当成蒙版裁回原图');
 me={...me,channel:'mask'};await applyInpaintInner('n');ok(finish?.[7]===true,'蒙版通道仍遵守保持原图设置');
 qa.done=true;
}catch(e){qa.error=e.stack??String(e);qa.done=true;}})();
`.replace('__APPLY_INPAINT__', applyBody);
const browserBundle = await build({ stdin: { contents: browserCode, resolveDir: root, sourcefile: 'gpt26-markup-browser.ts', loader: 'ts' }, bundle: true, platform: 'browser', format: 'iife', write: false, logLevel: 'silent' });
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try{
 const page=await browser.newPage(),errors=[],external=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('**/*',route=>{external.push(route.request().url());return route.abort();});
 await page.setContent('<!doctype html><meta charset="utf-8">');await page.addScriptTag({content:browserBundle.outputFiles[0].text});await page.waitForFunction(()=>globalThis.markupQA?.done,{timeout:45000});
 const result=await page.evaluate(()=>globalThis.markupQA);await fs.writeFile(path.join(evidence,'markup-summary.json'),JSON.stringify({nodeChecks:checks,browser:result,errors,external,modelCalls:0},null,2)+'\n');
 assert.equal(result.error,undefined,result.error);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(`PASS ${checks+result.checks} GPT Image 2.6 metadata / catalog / markup pixel / actual entry assertions`);
}finally{await browser.close();}

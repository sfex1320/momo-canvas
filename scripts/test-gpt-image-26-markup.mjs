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
import { maskCoverage, maskToMarkup } from './src/core/maskCanvas';
import { imageDims } from './src/core/imageInfo';
import { imageAlpha } from './src/core/imageAlpha';
globalThis.markupQA={done:false,checks:0};const qa=globalThis.markupQA;
const ok=(v,name)=>{if(!v)throw Error(name);qa.checks++;};
const card=(model,protocol='openai')=>({id:'offline',name:'离线模型',model,protocol,role:'image',baseUrl:'https://offline.invalid',apiKey:'offline'});
(async()=>{try{
 const w=96,h=64,raw=new Uint8ClampedArray(w*h*4);for(let i=0;i<raw.length;i+=4){raw[i]=20;raw[i+1]=70;raw[i+2]=180;raw[i+3]=255;}
 const src=await pixelsPng({width:w,height:h,data:raw}),maskData=new Uint8ClampedArray(w*h*4);
 for(let y=16;y<48;y++)for(let x=54;x<86;x++){const i=(y*w+x)*4;maskData[i]=maskData[i+1]=maskData[i+2]=maskData[i+3]=255;}
 const mask=await pixelsPng({width:w,height:h,data:maskData});
 for(const model of ['gpt-image-2.5-flare','gpt-image-2.6-flare','gpt-image-2.6-sunburst']){
  const req=await buildInpaintEditRequest(src,mask,'把红色圈内的杯子改为蓝色',card(model),{w,h},'markup');
  ok(req.markup?.startsWith('data:image/png;base64,'),'真实PNG标注层');ok(req.refImages?.length===1&&req.refImages[0]===src&&!req.mask,'只传原图与markup，不带mask');
  ok(req.prompt.includes('按图上标注修改'),'提示词指明标注引导');const pixels=await readImagePixels(req.markup);ok(pixels.width===w&&pixels.height===h,'标注与原图同尺寸');
  let transparent=0,painted=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,alpha=pixels.data[i+3];
   if(alpha===0){transparent++;continue;}
   ok(alpha===255&&pixels.data[i]===255&&pixels.data[i+1]===0&&pixels.data[i+2]===0,'轮廓为不透明红色');painted++;
   const distance=Math.min(Math.abs(x-54),Math.abs(x-85),Math.abs(y-16),Math.abs(y-47));
   ok(x>=51&&x<=88&&y>=13&&y<=50&&distance<=3,'描边紧贴右侧涂抹边界，不镜像、不移位');
  }
  ok(pixels.data[(32*w+70)*4+3]===0,'选区内部透明，保留目标可见');
  ok(pixels.data[(32*w+54)*4+3]===255&&pixels.data[(16*w+70)*4+3]===255,'水平和垂直外轮廓均保留');
  ok(pixels.data[(32*w+26)*4+3]===0,'左侧镜像位置没有标注');
  ok(painted>300&&painted<650&&transparent>0,'4px外轮廓有完整厚度且不填满选区');
 }
 for(const c of [card('gpt-image-2'),card('gpt-image-2.6-flare','codex'),card('gpt-image-2.6-flare','gemini'),card('gpt-image-2.6-flare','custom:relay')]){
  let error='';try{await buildInpaintEditRequest(src,mask,'修改',c,{w,h},'markup');}catch(e){error=String(e);}ok(/标注/.test(error),'不支持的型号或协议中文报错');
 }
 for(const invalid of [new Uint8ClampedArray(w*h*4),new Uint8ClampedArray(w*h*4).fill(255)]){
  let error='';try{await buildInpaintEditRequest(src,await pixelsPng({width:w,height:h,data:invalid}),'修改',card('gpt-image-2.6-flare'),{w,h},'markup');}catch(e){error=String(e);}ok(/透明|标注|笔迹/.test(error),'空白或无透明像素的标注层拒绝');
 }
 // 已画成圆圈的输入只保留外轮廓，内圈不能再盖住目标。
 const ring=maskData.slice();for(let y=22;y<42;y++)for(let x=60;x<80;x++)ring[(y*w+x)*4+3]=0;
 const ringReq=await buildInpaintEditRequest(src,await pixelsPng({width:w,height:h,data:ring}),'修改',card('gpt-image-2.6-flare'),{w,h},'markup');
 const ringPixels=await readImagePixels(ringReq.markup);ok(ringPixels.data[(32*w+60)*4+3]===0,'圈画的内缘也保持透明');
 const bigWidth=1000,bigHeight=600,bigMask=new Uint8ClampedArray(bigWidth*bigHeight*4);
 for(let y=150;y<450;y++)for(let x=600;x<900;x++)bigMask[(y*bigWidth+x)*4+3]=255;
 const bigOutline=await readImagePixels(await maskToMarkup(await pixelsPng({width:bigWidth,height:bigHeight,data:bigMask}),bigWidth,bigHeight));
 let leftWidth=0,rightWidth=0;for(let x=590;x<610;x++)if(bigOutline.data[(300*bigWidth+x)*4+3]===255)leftWidth++;for(let x=890;x<910;x++)if(bigOutline.data[(300*bigWidth+x)*4+3]===255)rightWidth++;
 ok(leftWidth===6&&rightWidth===6,'长边1000像素时描边为0.6%即6像素，位置不变');
 ok(bigOutline.data[(300*bigWidth+750)*4+3]===0,'大图目标内部透明');
 const real='__REAL_ALPHA_PNG__';
 const legacy=await imageAlpha(real),diagnostic=await imageAlpha(real,250);
 qa.alpha={legacy,diagnostic};ok(legacy?.transparentFraction===1,'默认Alpha规则保持原有行为');
 const realPixels=await readImagePixels(real);let zero=0,under250=0;
 for(let i=3;i<realPixels.data.length;i+=4){if(realPixels.data[i]===0)zero++;if(realPixels.data[i]<250)under250++;}
 const total=realPixels.width*realPixels.height;qa.alpha.fullResolution={fullyTransparent:zero/total,under250:under250/total};
 ok(zero/total>.44&&zero/total<.445,'真实PNG完全透明像素约44%');
 ok(diagnostic?.hasAlpha&&Math.abs(diagnostic.transparentFraction-under250/total)<.001,'诊断与全尺寸Alpha<250独立统计误差小于0.1个百分点，不能报100%');
 const thresholdPixels=new Uint8ClampedArray([0,0,0,249,0,0,0,250,0,0,0,254,0,0,0,255]);
 const thresholdPng=await pixelsPng({width:4,height:1,data:thresholdPixels});
 ok((await imageAlpha(thresholdPng,250)).transparentFraction===.25,'诊断严格按Alpha<250统计');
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
`.replace('__APPLY_INPAINT__', applyBody).replace('__REAL_ALPHA_PNG__', 'data:image/png;base64,' + (await fs.readFile(path.join(root, 'work/build-cache/g26-fixtures/g26-transparent.png'))).toString('base64'));
const browserBundle = await build({ stdin: { contents: browserCode, resolveDir: root, sourcefile: 'gpt26-markup-browser.ts', loader: 'ts' }, bundle: true, platform: 'browser', format: 'iife', write: false, logLevel: 'silent' });
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', downloadsPath: path.join(cache, 'downloads'), args: ['--disk-cache-dir=' + path.join(cache, 'chrome-cache')] });
try{
 const page=await browser.newPage(),errors=[],external=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('**/*',route=>{external.push(route.request().url());return route.abort();});
 await page.setContent('<!doctype html><meta charset="utf-8">');await page.addScriptTag({content:browserBundle.outputFiles[0].text});await page.waitForFunction(()=>globalThis.markupQA?.done,{timeout:45000});
 const result=await page.evaluate(()=>globalThis.markupQA);await fs.writeFile(path.join(evidence,'markup-summary.json'),JSON.stringify({nodeChecks:checks,browser:result,errors,external,modelCalls:0},null,2)+'\n');
 assert.equal(result.error,undefined,result.error);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(`PASS ${checks+result.checks} GPT Image 2.6 metadata / catalog / markup pixel / actual entry assertions`);
}finally{await browser.close();}

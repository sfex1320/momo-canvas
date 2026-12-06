import {guardPageRoutes,installBrowserCleanup} from './qa/test-lifecycle.mjs';
/** P7 真实①组件；本地模型响应与 Codex 桩，无外部生成请求。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'请设置 MOMO_QA_NODE_MODULES');
const {chromium}=require(join(runtime,'playwright')),{createCanvas}=require(join(runtime,'@napi-rs/canvas'));
const out=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-planar-step-runtime");await mkdir(out,{recursive:true});
installBrowserCleanup({browser:()=>browser});
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1497}`,browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}});
const checks=[],errors=[],shots=[];let calls=[],outputSize;
const check=async(name,fn)=>{await fn();checks.push(name);console.log(`通过：${name}`);};
page.on('pageerror',e=>errors.push(e.message));page.setDefaultNavigationTimeout(120000);
await page.addInitScript(()=>{window.__p7Confirm=0;window.__p7Ask=0;window.__p7Codex=0;window.confirm=()=>{window.__p7Confirm++;return false;};});
await guardPageRoutes(page).route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('http://127.0.0.1:1494/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
await guardPageRoutes(page).route('**/@tauri-apps_plugin-dialog*',r=>r.fulfill({contentType:'text/javascript',body:'export async function ask(){window.__p7Ask++;return false;} export const confirm=ask, message=ask;export const open=async()=>null,save=async()=>null;'}));
await guardPageRoutes(page).route('**/src/core/imageGeneration.ts*',async r=>{
 const response=await r.fetch(),body=await response.text(),marker='function generateImage(card, req) {';assert.ok(body.includes(marker));
 await r.fulfill({response,body:body.replace(marker,marker+' if(card.protocol === "codex"){window.__p7Codex++; return Promise.resolve([window.qeQA.source]);}')});
});
await guardPageRoutes(page).route('http://127.0.0.1:1494/**',async r=>{
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
 const body=r.request().postDataBuffer().toString('utf8');calls.push(body);
 const size=body.match(/name="size"\r\n\r\n(\d+)x(\d+)/),c=createCanvas(outputSize?.[0]??(size?+size[1]:1024),outputSize?.[1]??(size?+size[2]:1024)),ctx=c.getContext('2d');ctx.fillStyle='#358452';ctx.fillRect(20,20,c.width-40,c.height-40);
 const b64=c.toBuffer('image/png').toString('base64');
 await r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:r.request().url().includes('generateContent')?{candidates:[{content:{parts:[{inlineData:{data:b64,mimeType:'image/png'}}]}}]}:{data:[{b64_json:b64}]}});
});
const width=()=>page.getByRole('spinbutton',{name:'目标宽 px',exact:true}),height=()=>page.getByRole('spinbutton',{name:'目标高 px',exact:true});
const dims=async()=>[+(await width().inputValue()),+(await height().inputValue())];
const choose=async(r,t)=>{await page.getByRole('group',{name:'画面比例',exact:true}).getByRole('button',{name:r,exact:true}).click();await page.getByRole('group',{name:'分辨率',exact:true}).getByRole('button',{name:new RegExp(`^${t}`)}).click();};
const run=()=>page.getByRole('button',{name:/^(生成平面总稿|重新生成)$/});
const confirmation=()=>page.getByRole('region',{name:'确认生成平面总稿',exact:true});
const reset=async(model='gpt-image-2.5-sunburst',protocol='openai')=>{
 await page.evaluate(({model,protocol})=>{
  const q=window.qeQA;q.reset();
  q.useSettings.setState(s=>({settings:{...s.settings,models:{providers:[{id:'p7',name:'测试绘画',baseUrl:'http://127.0.0.1:1494/v1',apiKey:'qa',models:{image:{protocol,models:[model]}}}],defaults:{image:`p7::${model}`}}}}));
 },{model,protocol});await width().waitFor();
};
const edit=async(w,h)=>{await width().fill(String(w));await height().fill(String(h));await height().blur();};
const shot=async kind=>{for(const theme of ['light','dark','black'])for(const w of [1280,1440]){
 await page.setViewportSize({width:w,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
 const name=`${kind}-${theme}-${w}.png`;await page.screenshot({path:join(out,name)});shots.push(name);
 const b=await page.locator('.qe-controls').evaluate(e=>({w:e.clientWidth,scroll:e.scrollWidth}));assert.ok(b.scroll<=b.w+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
}};
try{
 await page.goto(origin+'/scripts/qa/quick-elements.html');await page.waitForFunction(()=>window.qeQA?.job());await reset();
 await check('GPT 比例网格含完整GPT_RATIOS与跟随原图，档位共用gptSize，格子带图标',async()=>{
  const ratios=await page.evaluate(async()=>{const m=await import('/src/core/modelMeta.ts');return m.GPT_RATIOS;});assert.equal(await page.locator('.gp-cell').count(),1+ratios.length);
  assert.equal(await page.locator('.gp-cell .ar-ic').count(),ratios.length);
  assert.equal(await page.getByRole('button',{name:'跟随原效果图',exact:true}).count(),1);
  const expected=await page.evaluate(async()=>{const {gptSize}=await import('/src/core/modelMeta.ts');return gptSize('3:2','4K');});
  await choose('3:2','4K');assert.deepEqual(await dims(),[expected.w,expected.h]);
 });
 await check('等比锁开启时改宽与改高均同步，关闭后只改本边',async()=>{
  await edit(3072,2048);const lock=page.getByRole('button',{name:'锁定宽高比例',exact:true});assert.equal(await lock.getAttribute('aria-pressed'),'false');await lock.click();
  await width().fill('1536');assert.deepEqual(await dims(),[1536,1024]);await height().fill('2048');assert.deepEqual(await dims(),[3072,2048]);
  await page.getByRole('button',{name:'解锁宽高比例',exact:true}).click();await width().fill('3000');assert.deepEqual(await dims(),[3000,2048]);
 });
 await check('失焦对齐 3000×2160，并显示就地提示；4:1 阻止生成',async()=>{
  await edit(3000,2160);assert.deepEqual(await dims(),[3008,2160]);await page.getByText('已对齐为 3008×2160（宽高需为 16 的倍数）',{exact:true}).waitFor();
  await edit(4096,1024);assert.equal(await run().isDisabled(),true);assert.match(await page.locator('.planar-size-error').innerText(),/比例.*1:3.*3:1/);assert.equal(calls.length,0);
  await edit(3000,2160);await shot('size');
 });
 await page.locator('.planar-size-grid').scrollIntoViewIfNeeded();await shot('grid');
 await check('付费先显示面板确认条，取消零提交；三主题尺寸确认截图',async()=>{
  await run().click();await confirmation().waitFor();assert.match(await confirmation().innerText(),/将生成 1 张平面总稿.*gpt-image-2.5-sunburst.*3008×2160.*预估 ¥/);
  assert.equal(calls.length,0);await shot('confirm');await confirmation().getByRole('button',{name:'取消',exact:true}).click();assert.equal(await confirmation().count(),0);assert.equal(calls.length,0);
 });
 await check('宽高、提示词和默认模型变化立即清掉旧报价',async()=>{
  await run().click();await width().fill('3024');await width().blur();assert.equal(await confirmation().count(),0);
  await run().click();await page.locator('.planar-prompt summary').click();await page.getByRole('textbox',{name:'平面化提示词',exact:true}).fill('新要求');assert.equal(await confirmation().count(),0);
  await run().click();await page.evaluate(()=>{const q=window.qeQA;q.useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,defaults:{image:'p7::missing'}}}}));});assert.equal(await confirmation().count(),0);assert.equal(calls.length,0);
 });
 await reset();await edit(3000,2160);
 await check('确认后仅提交一次，使用实际合法尺寸并保存总稿规格',async()=>{
  await run().click();await confirmation().getByRole('button',{name:'确认生成',exact:true}).click();await page.getByRole('button',{name:'用此总稿继续',exact:true}).waitFor();assert.equal(calls.length,1);assert.match(calls[0],/name="size"\r\n\r\n3008x2160/);
  const meta=await page.evaluate(()=>window.qeQA.useBoard.getState().nodes.at(-1).data.planarSheet);assert.deepEqual([meta.width,meta.height],[3008,2160]);
 });
 await check('重开读取最新总稿的宽高',async()=>{
  await page.getByRole('button',{name:'关闭拆件重绘',exact:true}).click();await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));await page.getByRole('button',{name:'1 平面总稿',exact:true}).click();await width().waitFor();assert.deepEqual(await dims(),[3008,2160]);
 });
 await page.evaluate(()=>{const q=window.qeQA;q.useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,providers:[...s.settings.models.providers,{id:'banana',name:'Banana 测试',baseUrl:'http://127.0.0.1:1494/v1',apiKey:'qa',models:{image:{protocol:'gemini',models:['gemini-3-pro-image-preview']}}}]}}}));});
 await page.locator('.planar-settings .model-picker .pop-trigger').click();await page.getByText('gemini-3-pro-image-preview',{exact:true}).click();
 await check('同一面板切换模型后 Banana 比例格与档位完整，并发送所选语义',async()=>{
  const aspects=await page.evaluate(async()=>{const m=await import('/src/core/modelMeta.ts');return m.BANANA_ASPECTS;});
  assert.equal(await page.locator('.gp-cell').count(),1+aspects.length);assert.equal(await page.getByRole('group',{name:'分辨率',exact:true}).getByRole('button').count(),3);
  await choose('16:9','4K');await run().click();assert.match(await confirmation().innerText(),/16:9.*4K/);
  await confirmation().getByRole('button',{name:'确认生成',exact:true}).click();await page.getByRole('button',{name:'用此总稿继续',exact:true}).waitFor();const body=JSON.parse(calls.at(-1));assert.deepEqual(body.generationConfig.imageConfig,{aspectRatio:'16:9',imageSize:'4K'});
 });
 await reset('nano-banana','openai');
 await check('OpenAI Banana 2K 横图重开后保留宽高和档位，不把长边超过2560误当4K',async()=>{
  await choose('16:9','2K');await run().click();await confirmation().getByRole('button',{name:'确认生成',exact:true}).click();await page.getByRole('button',{name:'用此总稿继续',exact:true}).waitFor();
  const saved=await page.evaluate(()=>window.qeQA.useBoard.getState().nodes.at(-1).data.planarSheet);
  await page.getByRole('button',{name:'关闭拆件重绘',exact:true}).click();await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));await page.getByRole('button',{name:'1 平面总稿',exact:true}).click();await width().waitFor();assert.deepEqual(await dims(),[saved.width,saved.height]);
  await page.getByRole('button',{name:'重新生成',exact:true}).click();assert.match(await confirmation().innerText(),new RegExp(`${saved.width}×${saved.height}`));await confirmation().getByRole('button',{name:'取消',exact:true}).click();
 });
 await reset();
 await check('P9a 64倍数、1K档位和比例写入最新总稿，重开精确恢复并使旧报价失效',async()=>{
  await choose('4:3','1K');await page.getByRole('button',{name:'64',exact:true}).click();const expected=await dims();assert.ok(expected.every(v=>v%64===0));await run().click();await confirmation().getByRole('button',{name:'确认生成',exact:true}).click();await page.getByRole('button',{name:'用此总稿继续',exact:true}).waitFor();
  const saved=await page.evaluate(()=>window.qeQA.useBoard.getState().nodes.at(-1).data.planarSheet);assert.deepEqual([saved.width,saved.height],expected);assert.equal(saved.multiple,64);assert.equal(saved.resolution,'1K');assert.equal(saved.ratio,'4:3');
  await page.getByRole('button',{name:'关闭拆件重绘',exact:true}).click();await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));await page.getByRole('button',{name:'1 平面总稿',exact:true}).click();await width().waitFor();assert.deepEqual(await dims(),expected);assert.equal(await page.getByRole('button',{name:'64',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await page.getByRole('group',{name:'分辨率',exact:true}).getByRole('button',{name:/^1K/}).getAttribute('aria-pressed'),'true');
  await run().click();await page.getByRole('button',{name:'32',exact:true}).click();assert.equal(await confirmation().count(),0);
 });
 await reset('gpt-image-2.5','codex');
 await check('Codex 直接生成，浏览器 confirm 和桌面 ask 调用均为零',async()=>{
  const before=calls.length;await run().click();await page.getByRole('button',{name:'用此总稿继续',exact:true}).waitFor();assert.equal(await confirmation().count(),0);assert.equal(calls.length,before);
  assert.deepEqual(await page.evaluate(()=>[window.__p7Codex,window.__p7Confirm,window.__p7Ask]),[1,0,0]);
 });
 await reset();
 await check('跟随局部原尺寸 287×193 按实际发送的 384×256 核验，原像素回包不能误判达标',async()=>{
  const runItem=()=>page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,['A']);return q.engine.runQuickElements(j,['A'],'redraw',()=>{},quote);});
  // 使用无前景的均匀总稿，单独验证尺寸合法化；P8 紧框比例由其专门用例覆盖。
  await page.evaluate(async()=>{const q=window.qeQA,seed=await q.seed(),c=document.createElement('canvas');c.width=300;c.height=200;c.getContext('2d').fillRect(0,0,300,200);const src=c.toDataURL();q.useBoard.getState().updateData('qa-source',{src,quickElementJob:undefined});const j=await q.engine.newQuickElements('qa-source',src,new AbortController().signal);q.engine.editQuickElements(j,{config:{...j.config,resolution:'original'},items:[{...seed.items[0],box:[0,0,287/300,193/200]}]});});
  let out=await runItem();assert.equal(out.items[0].result.requestedSize,'384x256');assert.equal(out.items[0].result.meetsTarget,true);assert.match(calls.at(-1),/name="size"\r\n\r\n384x256/);
  outputSize=[287,193];out=await runItem();outputSize=undefined;assert.equal(out.items[0].result.meetsTarget,false);assert.match(out.items[0].result.notice,/384x256/);
 });
 await check('超大局部 5000×3000 缩小后按实际发送规格达标，不能拿原始大尺寸误判',async()=>{
  const out=await page.evaluate(async()=>{const q=window.qeQA,c=document.createElement('canvas');c.width=5000;c.height=3000;c.getContext('2d').fillRect(0,0,c.width,c.height);const src=c.toDataURL();q.useBoard.getState().updateData('qa-source',{src,quickElementJob:undefined});const j=await q.engine.newQuickElements('qa-source',src,new AbortController().signal),job=q.engine.editQuickElements(j,{config:{...j.config,resolution:'original'},items:[{id:'A',name:'大件',description:'保留外形',role:'subject',box:[0,0,1,1],selected:true,status:'idle'}]}),quote=q.engine.quoteQuickElements(job,['A']);return q.engine.runQuickElements(job,['A'],'redraw',()=>{},quote);});
  const r=out.items[0].result;assert.equal(r.meetsTarget,true);assert.equal(r.requestedSize,`${r.width}x${r.height}`);assert.ok(r.width<5000&&r.height<3000);assert.ok(r.width*r.height<=8_294_400);assert.match(calls.at(-1),new RegExp(`name="size"\\r\\n\\r\\n${r.requestedSize}`));
 });
 await check('生产总稿执行器无系统弹窗导入与调用；浏览器无未捕获异常',async()=>{
  const text=await readFile('src/core/planarSheet.ts','utf8');assert.doesNotMatch(text,/plugin-dialog|window\.confirm/);assert.deepEqual(errors,[]);assert.equal(shots.length,18);
 });
}finally{await writeFile(join(out,'results.json'),JSON.stringify({passed:checks.length,checks,errors,shots},null,2));await browser.close();}
console.log(`P7 平面总稿运行时 ${checks.length} 项通过`);

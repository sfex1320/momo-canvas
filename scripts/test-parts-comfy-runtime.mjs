/** P11-W5：隔离真实浮层，ComfyUI 状态仅内存注入，禁止真实生成。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-comfy-runtime"),cache=resolve('work/build-cache/p11-w5/comfy-ui');await mkdir(dir,{recursive:true});await mkdir(cache,{recursive:true});
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1432}`,server=await createServer({configLoader:'runner',cacheDir:join(cache,'vite'),server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1432),strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
let browser;const checks=[],errors=[],screenshots=[],check=async(name,fn)=>{await fn();checks.push(name);console.log('通过：'+name);};
try{
 await server.listen();browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(10000);page.setDefaultNavigationTimeout(180000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
 await page.route('**/src/core/imageGeneration.ts*',r=>r.fulfill({contentType:'text/javascript',body:`export const generateImage=()=>{throw Error('禁止真实模型请求');};`}));
 await page.goto(origin+'/scripts/qa/quick-elements.html');await page.waitForFunction(()=>window.qeQA?.job());
 await page.evaluate(async()=>{const q=window.qeQA;await q.seed();const {useComfy}=await import('/src/core/stores/comfyStore.ts');q.useComfy=useComfy;const tpl={id:'local-edit',name:'本机图生图',createdAt:1,params:[],workflow:{1:{class_type:'LoadImage',inputs:{image:''}},2:{class_type:'CLIPTextEncode',inputs:{text:'模板原文'}},3:{class_type:'SaveImage',inputs:{images:['1',0]}}},outputNodeId:'3'};useComfy.setState({loaded:true,online:'ok',onlineInfo:'隔离在线',templates:[tpl,{...tpl,id:'managed',name:'源工作流不应出现',workflowId:'source'},{...tpl,id:'text-only',name:'纯文生图不应出现',workflow:{2:tpl.workflow[2],3:tpl.workflow[3]}}]});q.useSettings.setState(s=>({settings:{...s.settings,comfy:{...s.settings.comfy,host:'http://stub.invalid'}}}));q.useUi.setState({quickElementStep:3});});
 const popup=()=>page.getByRole('dialog',{name:/构件设置/}),batch=()=>page.getByRole('dialog',{name:'总体批量设置',exact:true}),menu=()=>page.locator('body>.pop-layer').last();
 const picker=scope=>scope.locator('label').filter({hasText:/^绘画模型/}).locator('.pop-trigger');
 const group=()=>menu().getByRole('button',{name:'ComfyUI 工作流',exact:true});
 const openGroup=async scope=>{await picker(scope).click();await group().click();};
 const close=async()=>{while(await page.locator('body>.pop-layer').count())await page.keyboard.press('Escape');};
 await page.getByRole('button',{name:'设置构件：元素A',exact:true}).click();
 await check('单独设置保留云端模型，新增带图标的独立图生图模板分组',async()=>{await picker(popup()).click();assert.equal(await menu().getByText('gpt-image-2.5',{exact:true}).count(),1);assert.ok(await group().locator('svg').count());await group().click();const local=page.getByRole('button',{name:/^本机图生图/});await local.waitFor();assert.ok(await local.locator('svg').count());assert.equal(await page.getByText('源工作流不应出现',{exact:true}).count(),0);assert.equal(await page.getByText('纯文生图不应出现',{exact:true}).count(),0);await local.click();assert.equal(await page.evaluate(()=>window.qeQA.job().items[0].config.modelId),'comfy-template:local-edit');await popup().getByText('本地 ComfyUI 生成纯色底后在本地抠底',{exact:true}).waitFor();assert.equal(await popup().getByRole('button',{name:'重绘本件',exact:true}).isEnabled(),true);});
 await check('离线禁用本件重绘与工作流选项，保留已选引擎且提示原因',async()=>{await page.evaluate(()=>window.qeQA.useComfy.setState({online:'down',onlineInfo:'桩离线'}));await popup().getByText(/ComfyUI.*离线/).waitFor();assert.equal(await popup().getByRole('button',{name:'重绘本件',exact:true}).isDisabled(),true);await openGroup(popup());assert.equal(await page.getByRole('button',{name:/^本机图生图/}).isDisabled(),true);await close();});
 await check('批量设置同样显示图标分组，离线与未配置均阻止重绘',async()=>{await page.getByRole('button',{name:'批量设置',exact:true}).click();await picker(batch()).click();await group().click();await page.getByRole('button',{name:/^本机图生图/}).waitFor();assert.ok(await page.getByRole('button',{name:/^本机图生图/}).locator('svg').count());assert.equal(await page.getByRole('button',{name:/^本机图生图/}).isDisabled(),true);await page.keyboard.press('Escape');await page.keyboard.press('Escape');await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{config:{...j.config,modelId:'comfy-template:local-edit'}});});assert.equal(await batch().getByRole('button',{name:'批量重绘已选',exact:true}).isDisabled(),true);await page.evaluate(()=>window.qeQA.useSettings.setState(s=>({settings:{...s.settings,comfy:{...s.settings.comfy,host:''}}})));await batch().getByText(/ComfyUI.*服务地址/).waitFor();});
 await close();
 for(const [n,theme]of ['light','dark','black'].entries()){
  await page.evaluate(t=>{document.documentElement.dataset.theme=t;window.qeQA.useComfy.setState({online:'ok'});window.qeQA.useSettings.setState(s=>({settings:{...s.settings,comfy:{...s.settings.comfy,host:'http://stub.invalid'}}}));},theme);
  if(n===1)await page.getByRole('button',{name:'批量设置',exact:true}).click();else await page.getByRole('button',{name:'设置构件：元素A',exact:true}).click();
  await openGroup(n===1?batch():popup());await page.waitForTimeout(250);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const name=`comfy-${theme}.png`;await page.screenshot({path:join(dir,name)});screenshots.push(name);await close();
 }
 assert.deepEqual(errors,[]);
}finally{await writeFile(join(dir,'comfy-ui-results.json'),JSON.stringify({passed:checks.length,checks,errors,screenshots},null,2));await browser?.close();await server.close();}

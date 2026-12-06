/** G26：真实编辑/型号维护组件；所有执行边界均为拒绝执行桩。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/g26-ui/edit');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/g26-ui/edit/evidence');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'通过 MOMO_QA_PORT 提供合法端口');
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const origin=`http://127.0.0.1:${port}`,checks=[],errors=[],blocked=[],screenshots=[];
const noExecute=`const stop=()=>{throw Error('禁止界面测试调用执行边界')};export const applyCropToNewNode=stop,applyDenoiseLocal=stop,applyGridSplitFractional=stop,applyInpaint=stop,applyMark=stop,applyOutpaint=stop,applyResize=stop,createStoryboardGroup=stop,redrawElementImage=stop,retouchElementText=stop,saveNodeImageToAssets=stop,spawnAiPresetNode=stop;export const nodeMainImage=n=>n?.data?.src??n?.data?.results?.[n?.data?.picked??0];`;
const server=await createServer({root,configFile:false,cacheDir:join(cache,'vite'),logLevel:'error',esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/g26-edit.html']},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},plugins:[{name:'g26-edit-boundaries',enforce:'pre',resolveId(id){if(id.startsWith('g26-edit:'))return '\0'+id;},load(id){if(id==='\0g26-edit:node-edit')return noExecute;if(id==='\0g26-edit:runner')return `export const collectUpstreamParts=()=>({images:[],texts:[]});`;if(id==='\0g26-edit:catalog')return `export const refreshGptProviders=async()=>[{id:'qa',name:'测试绘画服务',models:['gpt-image-2.5-flare','gpt-image-2.6-flare'],note:'本地测试，无网络请求'}];`;if(id==='\0g26-edit:external')return `export const openExternal=()=>{throw Error('禁止打开外部链接')};`;},transform(source,id){const file=id.replaceAll('\\','/').split('?')[0];if(file.endsWith('/src/modules/canvas/NodeEditMenu.tsx'))return source.replace('"../../core/nodeEdit"','"g26-edit:node-edit"').replace('"../../core/runner"','"g26-edit:runner"');if(file.endsWith('/src/modules/settings/ModelCatalogTools.tsx'))return source.replace('"../../core/modelCatalog"','"g26-edit:catalog"').replace('"../../core/external"','"g26-edit:external"');}}]});
let browser,page;
const check=async(name,run)=>{try{await run();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.stack});console.error('FAIL '+name+': '+e.message);}};
const settle=()=>page.evaluate(async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);});
const channel=()=>page.locator('.ne-edit-session .pop-trigger').last();
const option=()=>page.getByRole('button',{name:/标注引导（GPT 2\.5\/2\.6）/});
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',downloadsPath:join(cache,'downloads'),args:['--disk-cache-dir='+join(cache,'chrome-cache')]});
 page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(5000);
 page.on('pageerror',e=>errors.push(e.stack??e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(blocked.push(r.request().url()),r.abort()));
 await page.goto(origin+'/scripts/qa/g26-edit.html',{waitUntil:'domcontentloaded',timeout:120000});await page.waitForFunction(()=>window.g26Edit);await page.locator('.ne-edit-session').waitFor();
 await check('2.6 提供带图标的标注通道，选择写入 markup 并解释画笔用途',async()=>{await channel().click();await option().waitFor();assert.equal(await option().locator('svg').count(),1);await option().click();assert.equal(await page.evaluate(()=>window.g26Edit.current().channel),'markup');assert.equal(await page.getByText('在要改的东西周围圈一圈，模型按圈出的位置修改',{exact:true}).isVisible(),true);});
 await check('2.5 支持标注通道；较旧型号与其他协议隐藏此选项',async()=>{for(const [model,other,supported] of [['gpt-image-2.5-flare',false,true],['gpt-image-1',false,false],['nano-banana',false,false],['gpt-image-2.6-flare',true,false]]){await page.evaluate(({model,other})=>window.g26Edit.model(model,other),{model,other});await settle();await channel().click();assert.equal(await option().count(),supported?1:0);await page.keyboard.press('Escape');}});
 await check('已保存 markup 遇不支持型号：回退自动，保留可见原因',async()=>{await page.evaluate(()=>{window.g26Edit.model('gpt-image-1');window.g26Edit.channel('markup');});await settle();assert.equal(await page.evaluate(()=>window.g26Edit.current().channel),'auto');assert.equal(await page.getByText(/标注引导.*已改为自动/).isVisible(),true);});
 await check('型号维护说明覆盖 2.5/2.6 与四项新能力，查询桩不更改型号配置',async()=>{const card=page.locator('.model-catalog-tools');const before=await page.evaluate(()=>window.g26Edit.settings());assert.match(await card.innerText(),/2\.5.*2\.6/);for(const text of ['Flare','Sunburst','GIF','SVG','复杂度','标注引导'])assert.ok((await card.innerText()).includes(text));await card.getByRole('button',{name:'更新模型列表'}).click();await card.getByText('测试绘画服务 · 已同步 2 个型号').waitFor();assert.deepEqual(await page.evaluate(()=>window.g26Edit.settings()),before);});
 await check('模型说明沿用 gptImageVariant：默认、平铺、服务商分组均显示已支持的型号说明',async()=>{
  const picker=page.locator('.ne-edit-session .model-picker .pop-trigger');
  await page.evaluate(()=>{window.g26Edit.defaultModel('gpt-image-2.5-flare');window.g26Edit.pickerMode(false);});await settle();await picker.click();
  assert.match(await page.locator('.pop-item').first().locator('.pi-desc').innerText(),/Flare · 快速创作/);
  const entry=page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:/^gpt-image-2\.5-flare$/})}).first();assert.match(await entry.locator('.pi-desc').innerText(),/Flare · 快速创作/);await page.keyboard.press('Escape');
  await page.evaluate(()=>window.g26Edit.pickerMode(true));await settle();await picker.click();await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:/^测试绘画服务$/})}).click();
  assert.match(await page.locator('.pop-item').filter({has:page.locator('.pi-label',{hasText:/^gpt-image-2\.5-flare$/})}).locator('.pi-desc').innerText(),/Flare · 快速创作/);await page.keyboard.press('Escape');await page.keyboard.press('Escape');await page.evaluate(()=>{window.g26Edit.pickerMode(false);window.g26Edit.defaultModel('gpt-image-2.6-flare');});
 });
 if(!process.env.MOMO_QA_SKIP_SHOTS)for(const theme of ['light','dark','black'])for(const width of [1280,760]){await page.setViewportSize({width,height:960});await page.evaluate(theme=>{window.g26Edit.theme(theme);window.g26Edit.model('gpt-image-2.6-flare');window.g26Edit.channel('markup');},theme);await settle();const file=`markup-settings-${theme}-${width}.png`;await page.screenshot({path:join(evidence,file),animations:'disabled'});screenshots.push(file);await channel().click();await option().waitFor();const menu=`markup-channel-${theme}-${width}.png`;await page.screenshot({path:join(evidence,menu),animations:'disabled'});screenshots.push(menu);await page.keyboard.press('Escape');}
 await check('无未处理页面异常与外部请求',()=>{assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);});
}finally{await writeFile(join(evidence,'results.json'),JSON.stringify({checks,errors,blocked,screenshots},null,2));await browser?.close();await server.close();}
console.log(JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length}));process.exitCode=checks.some(c=>!c.passed)||errors.length?1:0;

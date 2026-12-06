/** P18-W9：真实 UI + 假 runFlow，验收交互、调度和账本，无付费或原生调用。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {createServer} from "./qa/p13-integ-vite.mjs";
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w9/browser'),out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p18-w9/browser-evidence');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=process.env.TEMP??cache;
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const port=Number(process.env.MOMO_QA_PORT??1710),checks=[],screenshots=[],errors=[],remote=[],transformed=[];
const onlyAssets=process.argv.includes('--assets-only');
if(onlyAssets){for(const file of ['command.json','command.log'])await fs.copyFile(join(out,file),join(out,file.replace('command.','command-full.'))).catch(()=>{});}
let server,browser,page,failure;
async function test(name,fn){if(onlyAssets&&!name.startsWith('资产库'))return;await fn();checks.push(name);console.log('PASS '+name);}
async function shot(name){await page.mouse.move(0,0);await page.screenshot({path:join(out,name),animations:'disabled'});screenshots.push(name);}
async function reset(count=3){await page.evaluate(count=>{window.batchQA.setup(count);window.batchQA.flow.fitView({duration:0,padding:0.2});},count);await page.waitForTimeout(150);}
async function selectImages(){
 for(let i=0;i<3;i++)await page.locator(`.react-flow__node[data-id="source-${i}"]`).click({modifiers:i?['Control']:[]});
 assert.equal(await page.evaluate(()=>window.batchQA.useBoard.getState().nodes.filter(n=>n.selected).length),3);
}
async function openCanvasBatch(){await selectImages();await page.locator('.react-flow__node[data-id="source-0"]').click({button:'right'});await page.getByRole('button',{name:'批量放大…',exact:true}).click();await page.getByRole('dialog',{name:'批量放大设置'}).waitFor();}
async function chooseEngine(label){await page.getByRole('button',{name:'批量放大方式',exact:true}).click();await page.getByRole('button',{name:new RegExp('^'+label)}).last().click();}
const created=()=>page.evaluate(()=>window.batchQA.useBoard.getState().nodes.filter(n=>!n.id.startsWith('source-')).map(n=>n.id));
const waitIdle=()=>page.waitForFunction(()=>!Object.keys(window.batchQA.control.useRunTasks.getState().tasks).length);
try{
 server=await createServer({root,configFile:false,cacheDir:join(cache,'vite'),logLevel:'error',esbuild:{jsx:'automatic'},
  plugins:[{name:'batch-offline-runner',enforce:'pre',transform(source,id){
   const file=id.replaceAll('\\','/').split('?')[0];
   if(file.endsWith('/src/core/enhanceBatchRuntime.ts')){
    assert.ok(source.includes("import { runFlow } from './runner';"));transformed.push('runFlow');
    return source.replace("import { runFlow } from './runner';","import { runFlow } from '/scripts/qa/enhance-batch-runner';").replace("if (!isTauri && settings.engine !== 'model')","if (false)");
   }
   if(file.endsWith('/src/modules/canvas/SysMonitor.tsx'))return source.replace(/if \(!isTauri\) return (?:null|<div className="sysmon-wrap sysmon-browser-runs">[\s\S]*?<\/div>);/,'');
  }}],optimizeDeps:{entries:['scripts/qa/enhance-batch.html'],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/react/shallow','zustand/shallow','@xyflow/react','nanoid','ag-psd','jszip','pdfjs-dist','pdf-lib','opencc-js','opencc-js/t2cn','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-opener','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag']},
  server:{host:'127.0.0.1',port,strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
 await server.listen();browser=await chromium.launch({headless:true});page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(120000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>route.request().url().startsWith(`http://127.0.0.1:${port}/`)||/^(data:|blob:)/.test(route.request().url())?route.continue():(remote.push(route.request().url()),route.abort()));
 await page.goto(`http://127.0.0.1:${port}/scripts/qa/enhance-batch.html`);await page.waitForFunction(()=>window.batchQA?.ready&&document.querySelector('.react-flow__node'));await reset();
 await test('画布多选真实图片/生成/放大结果打开共用浮层，三主题与窄窗口',async()=>{
  await openCanvasBatch();assert.equal(await page.getByRole('checkbox',{name:'创建后立即运行'}).isChecked(),true);
  await page.getByRole('button',{name:'批量放大方式',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:/SeedVR2/}).count(),0,'下架的图片方式不进入批量选项');
  await page.keyboard.press('Escape');
  for(const theme of ['light','dark','black']){await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await shot(`popover-${theme}.png`);}
  await page.setViewportSize({width:640,height:860});
  // resize 后浮层在下一帧重新锚定，先等真实边界稳定再检查。
  await page.waitForFunction(()=>{const box=document.querySelector('.batch-enhance-pop')?.getBoundingClientRect();return box&&box.x>=0&&box.right<=innerWidth&&box.y>=0&&box.bottom<=innerHeight;});
  const box=await page.locator('.batch-enhance-pop').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=640&&box.y>=0&&box.y+box.height<=860);await shot('popover-narrow.png');
  await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>document.documentElement.dataset.theme='light');
  await page.getByRole('button',{name:'批量目标尺寸',exact:true}).click();await page.getByRole('button',{name:/自定义像素/}).click();await page.getByLabel('批量目标长边',{exact:true}).fill('2048');
 });
 await test('付费方式默认只创建，张数与计费提示明确，一步撤销',async()=>{
  await chooseEngine('模型重绘');assert.equal(await page.getByRole('checkbox',{name:'创建后立即运行'}).isChecked(),false);assert.match(await page.getByRole('dialog').innerText(),/共 3 张，每张按次计费/);
  await page.getByRole('button',{name:'创建 3 个放大节点',exact:true}).click();await page.getByRole('dialog',{name:'批量放大设置'}).waitFor({state:'hidden'});const ids=await created();assert.equal(ids.length,3);
  const data=await page.evaluate(()=>window.batchQA.useBoard.getState().nodes.filter(n=>!n.id.startsWith('source-')).map(n=>n.data));assert.ok(data.every(d=>d.engine==='model'&&d.target.longEdge===2048));assert.equal(await page.evaluate(()=>window.batchQA.calls.length),0);
  await page.evaluate(()=>window.batchQA.useBoard.getState().undo());assert.equal((await created()).length,0);assert.equal(await page.evaluate(()=>window.batchQA.useBoard.getState().edges.length),0);
 });
 await test('矢量批次最多并行 2 张，进度、单张失败后继续、结果分组和失败定位',async()=>{
  await reset();await openCanvasBatch();await chooseEngine('矢量放大');await page.getByRole('button',{name:'创建并运行 3 张',exact:true}).click();await page.waitForFunction(()=>window.batchQA.calls.length===2);
  const ids=await created();await page.evaluate(id=>window.batchQA.failures.add(id),ids[1]);assert.equal(await page.evaluate(()=>window.batchQA.maximum),2);await page.evaluate(()=>window.batchQA.flow.fitView({duration:0,padding:0.15}));await shot('created.png');
  await page.evaluate(id=>window.batchQA.release(id),ids[0]);await page.waitForFunction(()=>Object.values(window.batchQA.control.useRunTasks.getState().tasks).some(t=>t.batchProgress?.completed===1));
  assert.ok((await page.locator('.run-chip').allTextContents()).some(text=>/批量放大.*1\/3/.test(text)));await shot('progress.png');
  await page.getByRole('button',{name:/^运行中节点 \d+/}).click();await page.locator('.running-list').waitFor();assert.match(await page.locator('.running-list').innerText(),/已完成 1\/3/);await shot('task-center.png');await page.keyboard.press('Escape');
  await page.evaluate(()=>window.batchQA.release());await waitIdle();await page.getByText('批量放大完成：成功 2，失败 1',{exact:true}).waitFor();await shot('complete.png');
  const groups=await page.evaluate(()=>window.batchQA.useAssets.getState().items.filter(a=>a.nodeId&&!a.nodeId.startsWith('source-')));assert.equal(groups.length,2);assert.equal(new Set(groups.map(a=>a.groupId)).size,1);assert.ok(groups[0].groupId.startsWith('enhance-batch:'));assert.equal(new Set(groups.map(a=>a.groupSlot)).size,2);
  await page.getByRole('button',{name:'查看首个失败',exact:true}).click();await page.waitForFunction(id=>window.batchQA.useBoard.getState().nodes.find(n=>n.id===id)?.selected,ids[1]);
 });
 await test('现有运行窗口取消整批，本地只启动一张，排队项有取消说明',async()=>{
  await reset();await openCanvasBatch();await page.getByRole('button',{name:'创建并运行 3 张',exact:true}).click();await page.waitForFunction(()=>window.batchQA.calls.length===1);
  await page.getByRole('button',{name:/^运行中节点 \d+/}).click();await page.getByRole('button',{name:'取消 批量放大',exact:true}).click();await waitIdle();assert.equal(await page.evaluate(()=>window.batchQA.calls.length),1);
  await page.getByText('批量放大已取消：成功 0，失败 0，取消 3',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.batchQA.useBoard.getState().nodes.filter(n=>!n.id.startsWith('source-')&&n.data.progress?.includes('尚未运行')).length),2);await page.keyboard.press('Escape');
 });
 await test('VOSR显示在共用下拉且浏览器禁用，桌面批量策略最多同时运行一张',async()=>{
  await reset();await openCanvasBatch();await page.getByRole('button',{name:'批量放大方式',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:/^VOSR 超分/}).last().isDisabled(),true);
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'关闭批量放大',exact:true}).click();
  // 浏览器保留真实桌面限制；通过宿主已有的替身运行器核对批量创建/调度。
  await page.evaluate(()=>{const q=window.batchQA,b=q.useBoard.getState();q.createEnhanceBatch({boardId:b.activeId,sources:q.batchCanvasSources(b.nodes,b.nodes.map(n=>n.id)),settings:{engine:'vosr',target:'4k'},runImmediately:true});});
  await page.waitForFunction(()=>window.batchQA.calls.length===1);
  assert.equal(await page.evaluate(()=>window.batchQA.maximum),1);
  const data=await page.evaluate(()=>window.batchQA.useBoard.getState().nodes.filter(n=>!n.id.startsWith('source-')).map(n=>({type:n.type,engine:n.data.engine,status:n.data.status})));
  assert.equal(data.length,3);assert.ok(data.every(n=>n.type==='enhanceLocal'&&n.engine==='vosr'));
  await page.evaluate(()=>window.batchQA.control.abortAll());await waitIdle();
  assert.equal(await page.evaluate(()=>window.batchQA.calls.length),1);
 });
 await test('付费按张经过真实 budgetGate，日预算拦截后仍统计余下各张',async()=>{
  await reset();await page.evaluate(()=>{const q=window.batchQA;q.hold=false;q.useSettings.getState().update('budget',{dailyCap:3,perRunCap:0,confirmOverCost:0});const b=q.useBoard.getState();q.createEnhanceBatch({boardId:b.activeId,sources:q.batchCanvasSources(b.nodes,b.nodes.map(n=>n.id)),settings:{engine:'model',target:'4k'},runImmediately:true});});
  await waitIdle();assert.equal(await page.evaluate(()=>window.batchQA.maximum),1);assert.equal(await page.evaluate(()=>window.batchQA.calls.length),3);assert.equal(await page.evaluate(()=>window.batchQA.spent),2);
  const failed=await page.evaluate(()=>window.batchQA.useBoard.getState().nodes.filter(n=>!n.id.startsWith('source-')&&n.data.status==='error').map(n=>n.data.error));assert.equal(failed.length,2);assert.ok(failed.every(e=>/日预算上限/.test(e)));await page.getByText('批量放大完成：成功 1，失败 2',{exact:true}).waitFor();
 });
 await test('八图批次显示批量放大 3/8，整体停止清空后续队列',async()=>{
  await reset(8);await page.evaluate(()=>{const q=window.batchQA;q.hold=true;const b=q.useBoard.getState();q.createEnhanceBatch({boardId:b.activeId,sources:q.batchCanvasSources(b.nodes,b.nodes.map(n=>n.id)),settings:{engine:'vector',target:'4k'},runImmediately:true});});
  await page.waitForFunction(()=>window.batchQA.calls.length===2);await page.evaluate(()=>window.batchQA.release());await page.waitForFunction(()=>window.batchQA.calls.length===4);await page.evaluate(()=>window.batchQA.release(window.batchQA.calls[2]));await page.waitForFunction(()=>Object.values(window.batchQA.control.useRunTasks.getState().tasks).some(t=>t.batchProgress?.completed===3));
  assert.ok((await page.locator('.run-chip').allTextContents()).some(text=>/批量放大.*3\/8/.test(text)));await shot('progress-3-of-8.png');await page.evaluate(()=>window.batchQA.control.abortAll());await waitIdle();assert.equal(await page.evaluate(()=>window.batchQA.calls.length),5);
 });
 await test('资产库多选入口，图片网格和放大节点整体插入、整体撤销',async()=>{
  await reset();await page.evaluate(()=>window.batchQA.useAssets.getState().setOpen(true));await page.locator('.al-view-head').waitFor();
  await page.getByRole('button',{name:'进入多选模式',exact:true}).click();await page.getByText('素材 3',{exact:true}).click();await page.getByRole('button',{name:'批量放大…',exact:true}).waitFor();
  await page.getByRole('button',{name:'自动整理',exact:true}).click();await page.getByText('素材 1',{exact:true}).click();await page.getByRole('button',{name:'全选',exact:true}).click();await page.getByRole('button',{name:'批量放大…',exact:true}).waitFor();await shot('asset-entry.png');await page.getByRole('button',{name:'批量放大…',exact:true}).click();await page.getByRole('checkbox',{name:'创建后立即运行'}).uncheck();await page.getByRole('button',{name:'创建 3 个放大节点',exact:true}).click();await page.waitForFunction(()=>!window.batchQA.useAssets.getState().open);
  const snapshot=await page.evaluate(()=>({nodes:window.batchQA.useBoard.getState().nodes,edges:window.batchQA.useBoard.getState().edges,open:window.batchQA.useAssets.getState().open}));assert.equal(snapshot.open,false);assert.equal(snapshot.nodes.length,9);assert.equal(snapshot.edges.length,3);
  const inputs=snapshot.nodes.filter(n=>n.type==='image'&&!n.id.startsWith('source-'));assert.equal(inputs.length,3);assert.ok(new Set(inputs.map(n=>n.position.x)).size>=2);assert.ok(new Set(inputs.map(n=>n.position.y)).size>=2);
  for(const edge of snapshot.edges){assert.ok(inputs.some(n=>n.id===edge.source));assert.equal(snapshot.nodes.find(n=>n.id===edge.target).type,'enhanceLocal');}
  await page.waitForTimeout(300);
  for(const node of snapshot.nodes.filter(n=>!n.id.startsWith('source-'))){const box=await page.locator(`.react-flow__node[data-id="${node.id}"]`).boundingBox();assert.ok(box&&box.x>=0&&box.y>=45&&box.x+box.width<=1440&&box.y+box.height<=1000,'新建节点应在自动定位后的视口内');}
  await shot('asset-created.png');await page.evaluate(()=>window.batchQA.useBoard.getState().undo());assert.equal(await page.evaluate(()=>window.batchQA.useBoard.getState().nodes.length),3);
 });
 assert.ok(transformed.includes('runFlow'));assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
}catch(error){failure=error;console.error(error);if(page)await shot('failure.png').catch(()=>{});}
finally{
 await fs.writeFile(join(out,onlyAssets?'browser-assets.json':'browser.json'),JSON.stringify({checks,passed:checks.length,screenshots,errors,remote,argv:process.argv.slice(1),runner:'fake runFlow；真实 UI、账本与预算闸，无模型调用',exitCode:failure?1:0,error:failure?String(failure):undefined},null,2));
 await browser?.close();await server?.close();
}
if(failure)process.exitCode=1;

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]='G:/Project/momo智能画布/work/build-cache/tmp';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out=process.env.MOMO_QA_EVIDENCE??'docs/qa/background-run-20261103';await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[],checks=[],requests=[];
page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
let held=true,pending=[],responseImage='';
await page.route('http://127.0.0.1:1494/**',async route=>{
 if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return;}
 requests.push({url:route.request().url(),body:route.request().postData()?.slice(0,250)});
 if(held)await new Promise(resolve=>pending.push(resolve));
 const headers={'Access-Control-Allow-Origin':'*'};
 try{if(route.request().url().includes('/chat/completions')){
  const content=JSON.stringify({elements:[{name:'小黄鸭',role:'subject',description:'完整主体',box:[.05,.05,.9,.9]}]});
  await route.fulfill({headers,contentType:'text/event-stream',body:`data: ${JSON.stringify({choices:[{delta:{content}}]})}\n\ndata: [DONE]\n\n`});
 }else await route.fulfill({headers,json:{data:[{b64_json:responseImage}]}});}catch{}
});
const release=()=>{held=false;pending.splice(0).forEach(fn=>fn());};
const nav=()=>page.getByRole('button',{name:/^运行中节点 \d+$/});
const tasks=()=>page.evaluate(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks));
const openVector=async()=>{await page.evaluate(()=>window.backgroundQA.prepareVector());await page.locator('[data-vr-step="3"] > summary').click();};
const startVector=async()=>{await page.evaluate(()=>window.backgroundQA.gate.hold());await page.locator('[data-vr-run]').click();await page.waitForFunction(()=>window.backgroundQA.gate.waiting()>0);};
const closeVector=()=>page.getByRole('button',{name:'关闭矢量重建',exact:true}).click();
try{
 await page.goto('http://[::1]:1430/scripts/qa/background-run.html', { timeout: 120000 });await page.waitForFunction(()=>window.backgroundQA);
 responseImage=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=96;const x=c.getContext('2d');x.fillStyle='#3b78b6';x.fillRect(0,0,96,96);return c.toDataURL().split(',')[1];});
 assert.equal(await nav().count(),0);checks.push('无运行任务时隐藏入口');
 await openVector();await startVector();const starts=await page.evaluate(()=>window.backgroundQA.gate.workerStarts());
 await closeVector();await page.locator('[data-id="vector"] .node-running-badge').waitFor();assert.equal((await tasks()).filter(t=>t.nodeId==='vector').length,2);
 await page.evaluate(()=>window.backgroundQA.useUi.getState().setLayerEditorNodeId('quick'));
 await page.getByRole('button',{name:'已是平面图，直接拆件',exact:true}).click();await page.getByRole('button',{name:'AI 识别框选',exact:true}).click();await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.nodeId==='quick'));
 await page.getByRole('button',{name:'关闭拆件重绘'}).click();await page.locator('[data-id="quick"] .node-running-badge').waitFor();
 await page.evaluate(()=>{void window.backgroundQA.startEdit();});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('media:edit'));
 await page.evaluate(()=>window.backgroundQA.useUi.getState().closeMediaEdit());await page.locator('[data-id="edit"] .node-running-badge').waitFor();
 assert.equal(await nav().getAttribute('aria-label'),'运行中节点 3');
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
  await page.setViewportSize({width,height:900});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);await nav().click();
  const box=await page.locator('.running-list').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);
  await page.locator(".running-list").evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished));});await page.screenshot({path:`${out}/running-${theme}-${width}.png`});await page.keyboard.press('Escape');
 }
 checks.push('矢量、快速拆件、局部重绘关闭后继续；三节点计数，三主题×三宽度截图');
 await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard(window.backgroundQA.other));
 assert.equal((await tasks()).some(t=>t.nodeId==='vector'),true);await nav().click();await page.locator('.running-active .running-target').filter({hasText:'矢量小黄鸭'}).click();
 await page.getByRole('dialog',{name:'矢量重建',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().activeId),'background-A');
 assert.equal(await page.evaluate(()=>window.backgroundQA.gate.workerStarts()),starts);assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='vector').selected),true);const focused=await page.locator('[data-id="vector"]').boundingBox();assert.ok(focused.x+focused.width/2>0&&focused.x+focused.width/2<1440&&focused.y+focused.height/2>40&&focused.y+focused.height/2<900);await page.locator('[data-vr-running]').first().waitFor();
 checks.push('切到其他画布后导航切回、选中并重开矢量进度，Worker 未重复启动');
 await closeVector();await page.evaluate(()=>{const q=window.backgroundQA;q.useBoard.getState().switchBoard(q.other);q.gate.release();});await page.waitForFunction(()=>window.backgroundQA.useBoard.getState().boards['background-A'].nodes.find(n=>n.id==='vector').data.vectorRebuild.execution==='done');assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.length),0);checks.push('矢量完成时仍在其他画布，结果只写回原画布草稿');
 await nav().click();await page.locator('.running-active .running-target').filter({hasText:'快速拆件'}).click();await page.getByRole('dialog',{name:'拆件重绘',exact:true}).waitFor();await page.getByRole('button',{name:'停止任务',exact:true}).waitFor();
 assert.match(await page.locator('.qe-footer').innerText(),/正在识别/);await page.getByRole('button',{name:'关闭拆件重绘'}).click();
 await nav().click();await page.locator('.running-active .running-target').filter({hasText:'局部重绘'}).click();await page.waitForFunction(()=>window.backgroundQA.useUi.getState().mediaEdit?.mask);
 assert.equal(await page.evaluate(()=>window.backgroundQA.useUi.getState().mediaEdit.prompt),'变为蓝色');await page.evaluate(()=>window.backgroundQA.useUi.getState().closeMediaEdit());
 release();await page.waitForFunction(()=>Object.keys(window.backgroundQA.runControl.useRunTasks.getState().tasks).length===0);
 assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='quick').data.quickElementJob.items.length),1);
 assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='edit').data.lastEditReport?.op),'inpaint');
 checks.push('三个面板接回原进度/蒙版；完成后真实候选、拆件草稿、局部合成报告写回');
 // 部件调节关闭再重开，原计时与取消通道保持。
 await page.evaluate(()=>window.backgroundQA.useUi.getState().setVectorRebuildNodeId('vector'));await page.locator('[data-vr-part] .vr-part-name').first().click();
 await page.evaluate(()=>window.backgroundQA.gate.hold());const before=await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='vector').data.vectorRebuild.candidates[0].svg);
 await page.getByRole('slider',{name:'部件点数',exact:true}).fill('35');await page.waitForFunction(()=>window.backgroundQA.gate.waiting()>0);
 const adjustment=(await tasks()).find(t=>t.kind==='部件调节');assert.ok(adjustment);await closeVector();await nav().click();await page.locator('.running-active .running-target').click();await page.locator('[data-vr-adjustment-status]').waitFor();
 assert.equal((await tasks()).find(t=>t.kind==='部件调节').startedAt,adjustment.startedAt);await closeVector();await nav().click();await page.locator('.running-row').getByRole('button',{name:/^取消 /}).click();await page.evaluate(()=>window.backgroundQA.gate.release());
 await page.waitForFunction(()=>Object.keys(window.backgroundQA.runControl.useRunTasks.getState().tasks).length===0);assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='vector').data.vectorRebuild.candidates[0].svg),before);
 checks.push('部件调节关闭/重开接回同一开始时间；在列表取消后不改候选');
 // 删除在途矢量：保存信号，删除后撤销也不能认领迟到结果。
 await page.keyboard.press('Escape');await page.evaluate(()=>window.backgroundQA.useUi.getState().setVectorRebuildNodeId('vector'));await startVector();await closeVector();
 await page.evaluate(()=>{const q=window.backgroundQA;window.deletedSignal=q.runControl.taskSignal('vectorRebuild:vector');q.useBoard.getState().removeNode('vector');});
 assert.equal(await page.evaluate(()=>window.deletedSignal.aborted),true);await page.evaluate(()=>window.backgroundQA.gate.release());await page.waitForFunction(()=>!Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.nodeId==='vector'));
 assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.some(n=>n.id==='vector')),false);checks.push('删除运行节点立即中止 Worker，迟到结果不复活节点');

 // 局部重绘关闭后从全局取消，保留原像素与前一次报告。
 held=true;const originalEdit=await page.evaluate(()=>{const d=window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='edit').data;return {src:d.src,report:JSON.stringify(d.lastEditReport),status:d.status};});
 await page.evaluate(()=>{void window.backgroundQA.startEdit();});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('media:edit'));await page.evaluate(()=>window.backgroundQA.useUi.getState().closeMediaEdit());
 await nav().click();await page.locator('.running-row').getByRole('button',{name:/^取消 /}).click();release();await page.waitForFunction(()=>!window.backgroundQA.runControl.taskSignal('media:edit'));
 assert.equal(await page.evaluate(expected=>{const d=window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='edit').data;return d.src===expected.src&&JSON.stringify(d.lastEditReport)===expected.report&&d.status===expected.status;},originalEdit),true);checks.push('局部重绘关闭后列表取消，保留原像素与前一次报告');
 // 平面总稿：确认后关闭并切板，生成的新节点仍落在原画布。
 held=true;page.once('dialog',d=>d.accept());await page.evaluate(()=>window.backgroundQA.useUi.getState().setPlanarSheetNodeId('planar'));await page.getByRole('button',{name:/^(生成平面总稿|重新生成)$/,exact:true}).click();await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('planar-sheet:planar'));
 await page.getByRole('button',{name:'关闭拆件重绘'}).click();await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard(window.backgroundQA.other));release();await page.waitForFunction(()=>!window.backgroundQA.runControl.taskSignal('planar-sheet:planar'));
 assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.length),0);assert.ok(await page.evaluate(()=>window.backgroundQA.useBoard.getState().boards['background-A'].nodes.some(n=>n.data.planarSheet?.sourceNodeId==='planar')));checks.push('平面稿关闭且切板后仍完成，只在原画布新增结果节点');await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard('background-A'));

 // 本地裁剪/宫格解码期间切板：按冻结归属原子加入原画布。
 const localCount=await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.length);
 await page.evaluate(()=>{const q=window.backgroundQA;void q.nodeEdit.applyCropToNewNode('edit',{x:0,y:0,w:.5,h:.5});q.useBoard.getState().switchBoard(q.other);});
 await page.waitForFunction(()=>!window.backgroundQA.runControl.taskSignal('media:edit'));
 assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.length),0);assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().boards['background-A'].nodes.length),localCount+1);
 await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard('background-A'));
 await page.evaluate(()=>{const q=window.backgroundQA;void q.nodeEdit.createStoryboardGroup('edit',['0-0','0-1'],[.5],[]);q.useBoard.getState().switchBoard(q.other);});await page.waitForFunction(()=>!window.backgroundQA.runControl.taskSignal('media:edit'));
 const group=await page.evaluate(()=>{const nodes=window.backgroundQA.useBoard.getState().boards['background-A'].nodes,g=nodes.find(n=>n.type==='group'&&n.data.storyCols===2);return {exists:!!g,members:nodes.filter(n=>n.parentId===g?.id).length};});assert.deepEqual(group,{exists:true,members:2});assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.length),0);await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard('background-A'));checks.push('本地裁剪与宫格拆组解码时切板，输出与组成员只插入原画布');
 // 普通 runFlow 单节点路径也进入同一列表。
 held=true;await page.evaluate(()=>{void window.backgroundQA.runCurrentNode('flow');});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('flow'));assert.equal(await nav().count(),1);release();await page.waitForFunction(()=>!window.backgroundQA.runControl.taskSignal('flow'));checks.push('普通画布生图共用任务列表并在结束后移除');
 assert.deepEqual(errors,[]);await fs.writeFile(out+'/browser-results.json',JSON.stringify({scope:'浏览器真实组件/Worker/隔离HTTP，非原生GUI、无付费生成',checks,requests,errors},null,2));console.log(checks.map(c=>'PASS '+c).join('\n'));
}catch(e){await page.screenshot({path:out+'/failure.png'});await fs.writeFile(out+'/failure.txt',String(e)+'\n'+await page.locator('body').innerText());throw e;}finally{release();await browser.close();}

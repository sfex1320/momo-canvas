/** R2 真组件/真实 Worker，外部绘画/ComfyUI 仅用隔离协议响应；无付费。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]='G:/Project/momo智能画布/work/build-cache/tmp';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out=process.env.MOMO_QA_EVIDENCE??'docs/qa/run-window-20261103',base=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`;await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),checks=[],errors=[],requests=[];
page.setDefaultTimeout(20000);page.on('pageerror',e=>{errors.push(e.message);console.error('页面错误',e.message);});page.on('dialog',d=>{console.log('隔离确认',d.message().slice(0,80));void d.accept().catch(()=>{});});
let pending=[],held=true,response='',fail=false;
function release(){held=false;pending.splice(0).forEach(f=>f());}
async function gate(){held=true;await page.evaluate(()=>window.backgroundQA.useUi.setState({toasts:[]}));}
const tasks=()=>page.evaluate(()=>window.backgroundQA.runControl.useRunTasks.getState().tasks);
const nav=()=>page.getByRole('button',{name:/^运行中节点 \d+$/});
const recent=()=>page.locator('.running-recent .running-target');
const waitIdle=()=>page.waitForFunction(()=>!Object.keys(window.backgroundQA.runControl.useRunTasks.getState().tasks).length);
await page.route('http://127.0.0.1:1494/**',async r=>{
 const headers={'Access-Control-Allow-Origin':'*'};
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'Access-Control-Allow-Headers':'*'}});
 requests.push(r.request().url());if(held)await new Promise(resolve=>pending.push(resolve));
 try{if(fail)return r.fulfill({status:500,headers,json:{error:{message:'隔离模型故障'}}});
 if(r.request().url().includes('/chat/completions')){
  const body=r.request().postData()??'',content=body.includes('融合提示词')?JSON.stringify({prompt:'保留背景中小黄鸭的身份与实际位置，统一材质光照与接触阴影，保持文字和主体完整。'}):body.includes('layers')?JSON.stringify({layers:[{name:'小黄鸭',role:'subject',description:'完整主体',box:[.05,.05,.9,.9]},{name:'背景',role:'background',description:'背景',box:[0,0,1,1]}]}):JSON.stringify({elements:[{name:'小黄鸭',role:'subject',description:'完整主体',box:[.05,.05,.9,.9]}]});
  return r.fulfill({headers,contentType:'text/event-stream',body:`data: ${JSON.stringify({choices:[{delta:{content}}]})}\n\ndata: [DONE]\n\n`});
 }await r.fulfill({headers,json:{data:[{b64_json:response}]}});}catch{}
});
await page.route('**/__qa_comfy/**',async r=>{
 const u=r.request().url();requests.push(u);
 if(u.includes('/history/')){if(held)await new Promise(resolve=>pending.push(resolve));return r.fulfill({json:{'qa-prompt':{outputs:{'1':{images:[{filename:'qa.png',subfolder:'',type:'output'}]}},status:{status_str:'success',completed:true}}}});}
 if(u.includes('/view?'))return r.fulfill({contentType:'image/png',body:Buffer.from(response,'base64')});
 if(u.endsWith('/prompt'))return r.fulfill({json:{prompt_id:'qa-prompt',number:1,node_errors:{}}});
 if(u.includes('/object_info'))return r.fulfill({json:{SaveImage:{input:{required:{filename_prefix:['STRING',{}]}},output:[],output_node:true}}});
 return r.fulfill({json:u.includes('/queue')?{queue_running:[],queue_pending:[]}:{system:{},devices:[]}});
});
async function closePanels(){await page.evaluate(()=>{const ui=window.backgroundQA.useUi;ui.getState().closeMediaEdit();ui.setState({vectorRebuildNodeId:null,layerEditorNodeId:null,planarSheetNodeId:null,sceneEditorNodeId:null});});await page.locator('.le-overlay,.design-overlay,.sc-editor').count();}
async function away(){await closePanels();await page.evaluate(()=>window.backgroundQA.useBoard.getState().switchBoard(window.backgroundQA.other));}
async function jump(label){await nav().click();await page.locator('.running-active .running-target').filter({hasText:label}).click();await page.waitForFunction(()=>window.backgroundQA.useBoard.getState().activeId===window.backgroundQA.boardId);}
async function viewToast(){await page.locator('.toast-action').last().waitFor();assert.equal(await page.locator('.toast-action').count(),1,'仅一条运行完成提示');await page.locator('.toast-action').click();await page.waitForFunction(()=>window.backgroundQA.useBoard.getState().activeId===window.backgroundQA.boardId&&!window.backgroundQA.useUi.getState().runNavigation);}
async function repeatRecent(label,open){
 // 保留另一项真实在途命令，使已查看后仍能再次打开最近完成。
 await closePanels();await gate();await page.evaluate(()=>{void window.backgroundQA.runCurrentNode('flow');});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('flow'));
 await nav().click();await recent().filter({hasText:label}).first().click();await open();await closePanels();await page.evaluate(()=>window.backgroundQA.runControl.abortNode('flow'));release();await waitIdle();
}
try{
 await page.goto(base+'/scripts/qa/run-window.html', { timeout: 120000 });await page.waitForFunction(()=>window.backgroundQA?.openPoster);response=await page.evaluate(()=>window.backgroundQA.source.split(',')[1]);
 const ownership=await page.evaluate(calls=>window.backgroundQA.checkOwnership(calls),JSON.parse(await fs.readFile('docs/qa/run-window-20261103/begin-task-calls.json','utf8')));await fs.writeFile(out+'/ownership-results.json',JSON.stringify(ownership,null,2));checks.push(`${ownership.length} 个实际 beginTask 表达式经真实 boardStore 桥接解析归属、标题、二级界面元数据`);
 assert.equal(await nav().count(),0);
 // 重点路径：从原图入口真实启动，收起、切板、导航接回、结束通知、结果与历史。
 await page.evaluate(()=>window.backgroundQA.useUi.getState().setPlanarSheetNodeId('planar'));await page.getByRole('button',{name:/^(生成平面总稿|重新生成)$/,exact:true}).click();await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('planar-sheet:planar'));const start=(await tasks())['planar-sheet:planar'].startedAt;
 await away();await jump('平面总稿');await page.locator('.planar-progress').waitFor();assert.equal((await tasks())['planar-sheet:planar'].startedAt,start);await away();release();await waitIdle();await viewToast();await page.locator('.planar-previews figure').nth(1).locator('img').waitFor();assert.equal(await page.locator('.qe-dialog').getAttribute('data-parts-step'),'1');
 assert.equal(await page.locator('.planar-progress').count(),0);await repeatRecent('平面总稿',()=>page.locator('.planar-previews figure').nth(1).locator('img').waitFor());checks.push('平面稿完整用户路径；接回开始时间不变，完成查看与最近完成均打开真实结果');
 // 正在查看完成的面板：历史照常保留，通知省略。
 await gate();await page.evaluate(()=>window.backgroundQA.useUi.getState().setPlanarSheetNodeId('planar'));await page.getByRole('button',{name:/^(生成平面总稿|重新生成)$/,exact:true}).click();await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('planar-sheet:planar'));release();await waitIdle();await page.waitForTimeout(850);assert.equal(await page.locator('.toast-action').count(),0);checks.push('当前正打开对应二级界面时完成不另弹提示，最近完成仍记录');await closePanels();
 // 矢量真实 Worker：重开不重跑。
 await page.evaluate(async()=>{const q=window.backgroundQA;await q.prepareVector();q.gate.hold();});await page.locator('[data-vr-step="3"] > summary').click();await page.locator('[data-vr-run]').click();await page.waitForFunction(()=>window.backgroundQA.gate.waiting()>0);const workers=await page.evaluate(()=>window.backgroundQA.vectorStarts());await away();await jump('矢量小黄鸭');await page.locator('[data-vr-running]').first().waitFor();assert.equal(await page.evaluate(()=>window.backgroundQA.vectorStarts()),workers);await away();await page.evaluate(()=>window.backgroundQA.gate.release());await waitIdle();await viewToast();await page.locator('[data-vr-part]').first().waitFor();await repeatRecent('矢量小黄鸭',()=>page.getByRole('dialog',{name:'矢量重建',exact:true}).waitFor());checks.push('矢量重建：后台真实Worker、同进度、通知结果、最近完成重开');
 // 快速拆件：真实识图清单持久化。
 await gate();await page.evaluate(()=>window.backgroundQA.useUi.getState().setLayerEditorNodeId('quick'));await page.getByRole('button',{name:'已是平面图，直接拆件',exact:true}).click();await page.getByRole('button',{name:'AI 识别框选',exact:true}).click();await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.nodeId==='quick'));await away();await jump('快速拆件');await page.getByRole('button',{name:'停止任务',exact:true}).waitFor();await away();release();await waitIdle();await viewToast();await page.getByRole('dialog',{name:'拆件重绘',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='quick').data.quickElementJob.items.length),1);await repeatRecent('快速拆件',()=>page.getByRole('dialog',{name:'拆件重绘',exact:true}).waitFor());checks.push('快速拆件：后台清单识别、接回、通知与持久清单结果');
 // 高清重绘后台继续，完成查看直接定位③，不重复提交。
 await gate();await page.evaluate(()=>{const q=window.backgroundQA,j=q.useBoard.getState().nodes.find(n=>n.id==='quick').data.quickElementJob;q.quick.editQuickElements(j,{config:{...j.config,modelId:'qa::gpt-image-2.5'}});q.useUi.setState({layerEditorMode:'quick',quickElementStep:3});q.useUi.getState().setLayerEditorNodeId('quick');});
 await page.getByRole('button',{name:'批量重绘',exact:true}).click();await page.getByRole('button',{name:'确认重绘',exact:true}).click();
 await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.nodeId==='quick'));
 await away();release();await waitIdle();await viewToast();assert.equal(await page.locator('.qe-dialog').getAttribute('data-parts-step'),'3');
 assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='quick').data.quickElementJob.items[0].status),'done');
 await closePanels();checks.push('高清重绘关闭后继续，完成通知查看回到③并保留真实结果');
 // 海报的视觉规划，真实面板与 core planner，不调用原生OCR。
 await gate();await page.evaluate(()=>window.backgroundQA.openPoster());await page.locator('.poster-step-heading').nth(1).click();await page.getByRole('button',{name:'识别元素（可能计费）',exact:true}).first().click();await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.nodeId==='poster'));await away();await jump('海报精修');await page.getByRole('dialog',{name:'可编辑海报',exact:true}).waitFor();await away();release();await waitIdle();await viewToast();await page.getByRole('dialog',{name:'可编辑海报',exact:true}).waitFor();assert.ok(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='poster').data.posterDraft.recognition));await repeatRecent('海报精修',()=>page.getByRole('dialog',{name:'可编辑海报',exact:true}).waitFor());checks.push('海报：视觉规划后台继续、接回、通知与候选持久化；未冒充原生OCR');
 // 智能合成真实渲染，最终说明使用隔离视觉响应。
 await gate();await page.evaluate(()=>window.backgroundQA.useUi.setState({sceneEditorNodeId:'scene'}));await page.getByRole('button',{name:'输出图片',exact:true}).click();await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.nodeId==='scene'));await away();await jump('智能合成');await page.locator('.sc-editor').waitFor();await away();release();await waitIdle();await viewToast();await page.locator('.sc-editor').waitFor();assert.ok(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='scene').data.result));await repeatRecent('智能合成',()=>page.locator('.sc-editor').waitFor());checks.push('智能合成：真实合成渲染、接回、通知与真实输出');
 // 原位编辑；完成查看用当前主图和原入口。
 await gate();await page.evaluate(()=>{void window.backgroundQA.startEdit();});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('media:edit'));await away();await jump('局部重绘');await page.waitForFunction(()=>!!window.backgroundQA.useUi.getState().mediaEdit?.mask);await away();release();await waitIdle();await viewToast();assert.equal(await page.evaluate(()=>window.backgroundQA.useUi.getState().mediaEdit?.mode),'inpaint');assert.equal(await page.evaluate(()=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id==='edit').data.lastEditReport.op),'inpaint');await repeatRecent('局部重绘',()=>page.waitForFunction(()=>window.backgroundQA.useUi.getState().mediaEdit?.mode==='inpaint'));checks.push('局部重绘：蒙版接回、原像素合成、通知与最近完成');
 // 无二级界面的节点仅定位选中：多角度、打光、普通生成和ComfyUI。
 for(const [id,label] of [['angle','多角度'],['light','打光'],['flow','生图'],['comfy','ComfyUI']]){
  await gate();await page.evaluate(id=>{void window.backgroundQA.runCurrentNode(id);},id);await page.waitForFunction(id=>!!window.backgroundQA.runControl.taskSignal(id),id);await away();await jump(label);assert.equal(await page.evaluate(id=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id===id).selected,id),true);await away();release();await waitIdle();await viewToast();assert.equal(await page.evaluate(id=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id===id).data.status,id),'done');
  await repeatRecent(label,()=>page.waitForFunction(id=>window.backgroundQA.useBoard.getState().nodes.find(n=>n.id===id).selected,id));checks.push(label+'：运行窗口计数、跨板定位选中、完成通知、最近完成再次定位（本身是参数节点，无独立二级界面）');
 }
 // 失败一条红通知和错误中心；取消没有终态通知。
 await gate();fail=true;await page.evaluate(()=>{void window.backgroundQA.runCurrentNode('flow');});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('flow'));await away();release();await waitIdle();await page.locator('.toast-action').waitFor();assert.equal(await page.locator('.toast.err').count(),1);assert.ok(await page.evaluate(()=>window.backgroundQA.useUi.getState().errlog.some(e=>e.message.includes('隔离模型故障'))));await viewToast();fail=false;checks.push('失败：一条含错误摘要和查看的红通知，同时进入pushError报错中心');
 await gate();const before=await page.evaluate(()=>window.backgroundQA.runControl.useRunTasks.getState().recent.length);await page.evaluate(()=>{void window.backgroundQA.runCurrentNode('flow');});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('flow'));await page.evaluate(()=>window.backgroundQA.runControl.abortNode('flow'));release();await waitIdle();await page.waitForTimeout(850);assert.equal(await page.locator('.toast-action').count(),0);assert.equal(await page.evaluate(()=>window.backgroundQA.runControl.useRunTasks.getState().recent.length),before);checks.push('用户显式取消：无完成或失败提示、无成功历史');
 // 真正的runAllFlows，只保留两个生成节点作为本轮批量可执行目标。
 await page.evaluate(()=>{const q=window.backgroundQA,s=q.useBoard.getState();s.updateData('flow',{status:'idle'});q.useBoard.setState({nodes:s.nodes.map(n=>({...n,data:{...n.data,ignored:!['flow','light','planar'].includes(n.id)}}))});});await gate();await page.evaluate(()=>{void window.backgroundQA.runAllFlows();});await page.waitForFunction(()=>Object.values(window.backgroundQA.runControl.useRunTasks.getState().tasks).some(t=>t.batchNodes));await away();release();await waitIdle();await page.locator('.toast-action').waitFor();assert.equal(await page.locator('.toast-action').count(),1);assert.match(await page.locator('.toast:has(.toast-action)').innerText(),/2 项任务结束/);await page.evaluate(()=>window.actualBatchToast=window.backgroundQA.useUi.getState().toasts.find(t=>t.action));await page.locator('.toast-action').click();await page.locator('.running-recent').waitFor();await page.keyboard.press('Escape');checks.push('真实runAllFlows两节点整批结束：合并一条提示，查看打开最近完成');
 // 截图同时含在途任务、最近完成和完成提示；用真实生图在途，不造任务状态。
 await page.evaluate(()=>{const q=window.backgroundQA;q.useBoard.getState().switchBoard(q.boardId);q.useBoard.getState().updateData('flow',{ignored:false});});await gate();await page.evaluate(()=>{void window.backgroundQA.runCurrentNode('flow');});await page.waitForFunction(()=>!!window.backgroundQA.runControl.taskSignal('flow'));
 for(const theme of ['light','dark','black'])for(const width of [1024,1280,1440]){
  await page.setViewportSize({width,height:900});await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;const q=window.backgroundQA;q.useUi.setState({toasts:[window.actualBatchToast]});},theme);await nav().click();const box=await page.locator('.running-list').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1);await page.locator('.running-list').evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished));});await page.screenshot({path:`${out}/running-recent-${theme}-${width}.png`});await page.keyboard.press('Escape');await page.evaluate(()=>window.backgroundQA.useUi.setState({toasts:[]}));
 }checks.push('三主题×1024/1280/1440：运行窗口、最近完成、完成提示和徽标截图');
 await page.evaluate(()=>window.backgroundQA.runControl.abortNode('flow'));release();await waitIdle();assert.deepEqual(errors,[]);
 await fs.writeFile(out+'/browser-results.json',JSON.stringify({scope:'浏览器真实组件/Worker/合成，外部HTTP隔离；无付费、非原生GUI',checks,requests,errors},null,2));console.log(checks.map(c=>'PASS '+c).join('\n'));
}catch(error){await page.screenshot({path:out+'/failure.png'});await fs.writeFile(out+'/failure.txt',String(error)+'\n'+await page.locator('body').innerText());throw error;}finally{release();await browser.close();}

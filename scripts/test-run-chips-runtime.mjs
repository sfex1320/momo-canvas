/** P13-W7：真实任务账本、组件、画布导航与布局；不发送付费请求。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';

const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-run-chips-runtime"),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-runchips');
await mkdir(out,{recursive:true});await mkdir(cache,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=process.env.TEMP??cache;
const checks=[],metrics={};
const ok=(name,fn)=>{fn();checks.push(name);console.log('PASS '+name);};
// 从基线实际执行同一条长任务，记录原问题；不改当前功能断言。
const beforeBundle=await build({stdin:{contents:execFileSync('git',['show','2f6083e:src/core/runControl.ts'],{encoding:'utf8'}),resolveDir:resolve('src/core'),loader:'ts'},bundle:true,write:false,platform:'node',format:'cjs'});
const beforeModule={exports:{}};new Function('module','exports','require',beforeBundle.outputFiles[0].text)(beforeModule,beforeModule.exports,require);
const beforeRun=beforeModule.exports,beforeNotices=[],beforeNow=Date.now;
beforeRun.configureRunTaskNotifications({isViewing:()=>true,onComplete:rows=>beforeNotices.push(rows)});
try{let now=100000;Date.now=()=>now;const signal=beforeRun.beginTask('baseline-viewing','vectorRebuild',{nodeId:'n1',boardId:'A',editor:'vector'});now+=48000;beforeRun.endTask('baseline-viewing',signal);beforeRun.flushRunNotifications();metrics.baseline={commit:'2f6083e',viewingDurationMs:48000,notices:beforeNotices.length,viewed:beforeRun.useRunTasks.getState().recent[0].viewed};assert.equal(beforeNotices.length,0);}finally{Date.now=beforeNow;}
const bundle=await build({stdin:{contents:'export * from "./src/core/runControl";',resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs'});
const module={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,require);
const r=module.exports,notices=[];let viewing=true,time=100000;
ok('共用合并按画布和节点区分、排除批次占位并保留进度',()=>{
 const tasks={panel:{nodeId:'same',boardId:'A',kind:'vectorRebuild',startedAt:20,editor:'vector',progress:'校验'},engine:{nodeId:'same',boardId:'A',kind:'vectorRebuild',startedAt:10,percent:37},other:{nodeId:'same',boardId:'B',kind:'imageGen',startedAt:30},batch:{kind:'批次',startedAt:0,batchNodes:['same']}};
 const entries=r.mergeRunTasks(tasks);assert.equal(entries.length,2);assert.equal(entries[0].startedAt,10);assert.equal(entries[0].percent,37);assert.equal(entries[0].progress,'校验');assert.equal(entries[0].editor,'vector');assert.equal(entries[1].boardId,'B');
});
r.configureRunTaskContext((id,kind,details)=>({nodeId:id,boardId:'A',...details}));
r.configureRunTaskNotifications({isViewing:()=>viewing,onComplete:rows=>notices.push(rows)});
const originalNow=Date.now;
try{
 Date.now=()=>time;
 const finish=(id,duration,outcome)=>{const signal=r.beginTask(id,'vectorRebuild',{editor:'vector'});time+=duration;r.endTask(id,signal,outcome);r.flushRunNotifications();};
 finish('short',4999);ok('面板内不足 5 秒不提示，历史已查看',()=>{assert.equal(notices.length,0);assert.equal(r.useRunTasks.getState().recent[0].viewed,true);});
 finish('long',5000);ok('面板内满 5 秒完成也通知，历史仍已查看',()=>{assert.equal(notices.length,1);assert.equal(notices[0][0].viewed,true);assert.equal(notices[0][0].status,'succeeded');});
 finish('failed',6000,{error:'本地失败'});ok('面板内失败不重复完成提示',()=>assert.equal(notices.length,1));
 const signal=r.beginTask('cancel','vectorRebuild',{editor:'vector'});time+=6000;r.abortNode('cancel');r.endTask('cancel',signal);r.flushRunNotifications();ok('取消不提示',()=>assert.equal(notices.length,1));
 viewing=false;finish('away',1);ok('面板外短任务沿用未查看通知',()=>{assert.equal(notices.length,2);assert.equal(notices[1][0].viewed,false);});
 viewing=true;
 const batch=r.beginTask('batch','批次',{boardId:'A',scope:'global',batchNodes:['one','two']});
 for(const id of ['one','two']){finish(id,6000);assert.equal(notices.length,2);}
 r.endTask('batch',batch);r.flushRunNotifications();ok('面板内长任务仍按显式批次合并',()=>{assert.equal(notices.length,3);assert.equal(notices[2].length,2);});
 for(const [editor,prefix,panelKind,enginePrefix,engineKind,label] of [['vector','vector-editor:','矢量操作','vectorRebuild:','vectorRebuild','矢量重建'],['quick','quick-panel:','高清重绘','quick-elements:','元素快速拆件','高清重绘']]){
  for(const isViewing of [true,false]){
   viewing=isViewing;
   const nodeId=`nested-${editor}-${isViewing}`,panelId=prefix+nodeId,engineId=enginePrefix+nodeId,details={nodeId,editor};
   const noticeCount=notices.length,recentCount=r.useRunTasks.getState().recent.length;
   const panel=r.beginTask(panelId,panelKind,details),runId=r.useRunTasks.getState().tasks[panelId].runId;time+=1000;
   const engine=r.beginTask(engineId,engineKind,details);assert.equal(r.useRunTasks.getState().tasks[engineId].runId,runId);time+=46000;
   r.endTask(engineId,engine);r.flushRunNotifications();assert.equal(notices.length,noticeCount);assert.equal(r.useRunTasks.getState().recent.length,recentCount);time+=1000;
   r.endTask(panelId,panel);r.flushRunNotifications();r.endTask(panelId,panel);r.flushRunNotifications();
   ok(`${label}嵌套任务${isViewing?'面板内':'面板外'}：引擎先结束、面板后结束，只发布一条可读记录`,()=>{
    assert.equal(notices.length,noticeCount+1);assert.equal(notices.at(-1).length,1);
    const row=notices.at(-1)[0];assert.equal(row.id,runId);assert.equal(row.kind,panelKind);assert.equal(r.runTaskLabel(row.kind),label);assert.equal(row.viewed,isViewing);assert.equal(row.finishedAt-row.startedAt,48000);
    assert.equal(r.useRunTasks.getState().recent.length,recentCount+1);assert.equal(r.useRunTasks.getState().recent[0].id,runId);
   });
  }
 }
}finally{Date.now=originalNow;}
await writeFile(join(out,'unit-results.json'),JSON.stringify({measuredAt:new Date().toISOString(),baseline:metrics.baseline,checks},null,2));
if(process.argv.includes('--unit-only'))process.exit(0);

const runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'请设置 MOMO_QA_NODE_MODULES');
const {chromium}=require(join(runtime,'playwright')),{createServer}=await import('./qa/p13-integ-vite.mjs');
const port=Number(process.env.MOMO_QA_PORT??1467);
assert.ok(Number.isInteger(port)&&port>=1&&port<=65535,'QA 端口必须是 1–65535 的整数');
const baseline=process.argv.includes('--baseline'),baselineSources=new Map();
const server=await createServer({configFile:false,root:process.cwd(),cacheDir:join(cache,'vite'),plugins:[{name:'run-chips-observation',enforce:'pre',transform(source,id){
 // 本轮在原隔离画布里挂载真实拆件面板，验证第三步的查看判定；不修改夹具文件。
 if(id.replaceAll('\\','/').endsWith('/scripts/qa/run-chips.tsx'))source='import {LayerEditor} from "../../src/modules/canvas/LayerEditor";\n'+source.replace('<SmartCanvas/><Surfaces/>','<SmartCanvas/><Surfaces/><LayerEditor/>');
 if(baseline){const file=id.replaceAll('\\','/').split('/src/')[1]?.split('?')[0];if(file&&['core/runControl.ts','core/stores/uiStore.ts','core/quickElements.ts','modules/shell/Titlebar.tsx','modules/canvas/SysMonitor.tsx','modules/canvas/canvas.css'].includes(file)){if(!baselineSources.has(file))baselineSources.set(file,execFileSync('git',['show',`2f6083e:src/${file}`],{encoding:'utf8'}));source=baselineSources.get(file);}}
 if(id.replaceAll('\\','/').endsWith('/src/modules/canvas/SysMonitor.tsx'))source=source.replace(/if \(!isTauri\) return (?:null|<div className="sysmon-wrap sysmon-browser-runs">[\s\S]*?<\/div>);/,'');
 for(const [file,signature,key] of [['SmartCanvas.tsx',/export function SmartCanvas\([^)]*\)\s*\{/,'canvasRenders'],['SysMonitor.tsx',/export function SysMonitor\([^)]*\)\s*\{/,'monitorRenders'],['RunChips.tsx',/export function RunChips\([^)]*\)\s*\{/,'chipsRenders'],['RunChips.tsx','const RunChip=memo(function RunChip({taskKey}:{taskKey:string}){','chipRenders']]){
  if(id.replaceAll('\\','/').endsWith('/src/modules/canvas/'+file))source=source.replace(signature,match=>match+`(window as any).${key}=((window as any).${key}??0)+1;`);
 }
 return source;
}}],optimizeDeps:{entries:['scripts/qa/run-chips.html','scripts/qa/run-window.html','scripts/qa/quick-elements.html'],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom/client','react-dom','zustand','zustand/react/shallow','@xyflow/react','nanoid','ag-psd','jszip','pdfjs-dist','opencc-js','opencc-js/t2cn','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag']},server:{host:'::1',port,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
await server.listen();
if(process.argv.includes('--serve')){console.log(`QA_SERVER http://[::1]:${port}`);await new Promise(()=>{});}
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(120000);
page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>{const original=window.setInterval,clear=window.clearInterval,ids=new Set();window.setInterval=function(fn,delay,...args){const id=original(fn,delay,...args);if(new Error().stack?.includes('RunChips'))ids.add(id);return id;};window.clearInterval=function(id){ids.delete(id);return clear(id);};window.chipTimerCount=()=>ids.size;});
await page.route('**/*',route=>route.request().url().startsWith(`http://[::1]:${port}/`)?route.continue():route.abort());
const settle=()=>page.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));});
try{
 await page.goto(`http://[::1]:${port}/scripts/qa/run-chips.html`);await page.waitForFunction(()=>window.chipsQA&&document.querySelector('.sysmon-toggle'));await settle();
 const originalButton=await page.locator('.sysmon-toggle').boundingBox();
 assert.equal(await page.locator('.run-chips').count(),0);assert.equal(await page.evaluate(()=>window.chipTimerCount()),0);
 for(const [count,want,more] of [[1,1,null],[3,3,null],[5,3,'+2']]){
  await page.evaluate(count=>window.chipsQA.seed(count),count);await settle();
  ok(`${count} 个运行节点显示 ${want} 个小窗${more?' 和 '+more:''}`,()=>{});
  assert.equal(await page.locator('.run-chip').count(),want);assert.equal(await page.locator('.run-chips-more').count(),more?1:0);if(more)assert.equal(await page.locator('.run-chips-more').innerText(),more);
 }
 await page.locator('.run-chips-more').click();await page.locator('.running-list').waitFor();assert.equal(await page.locator('.running-active').count(),5);await page.keyboard.press('Escape');ok('+N 打开标题栏完整运行列表',()=>{});
 await page.evaluate(()=>{const q=window.chipsQA;q.seed(1);q.run.beginTask('vector-editor:n1','vectorRebuild',{nodeId:'n1',boardId:q.boardId,editor:'vector',progress:'最后校验'});});await settle();
 assert.equal(await page.locator('.run-chip').count(),1);assert.match(await page.locator('.run-chip').innerText(),/20%/);assert.match(await page.locator('.run-chip').getAttribute('title'),/很长很长.*\n.*最后校验/);ok('同节点面板与引擎合并，保留有效百分比和完整阶段',()=>{});
 await page.evaluate(()=>{const q=window.chipsQA;q.reset();q.run.beginTask('clock','识别元素',{nodeId:'n2',boardId:q.boardId});q.run.useRunTasks.setState(s=>({tasks:{...s.tasks,clock:{...s.tasks.clock,startedAt:Date.now()-133000}}}));});await settle();
 assert.match(await page.locator('.run-chip-value').innerText(),/^02:13$/);assert.equal(await page.evaluate(()=>window.chipTimerCount()),1);await page.waitForTimeout(1100);assert.match(await page.locator('.run-chip-value').innerText(),/^02:14$/);ok('无百分比只显示真实已用时间，计时器只属于活动小窗',()=>{});
 await page.evaluate(()=>window.chipsQA.seed(3));await settle();assert.equal(await page.evaluate(()=>window.chipTimerCount()),0);
 const before=await page.evaluate(()=>({canvas:window.canvasRenders,monitor:window.monitorRenders,list:window.chipsRenders,rows:window.chipRenders}));
 await page.evaluate(async()=>{for(let i=1;i<=100;i++){window.chipsQA.run.updateTask('chips:0',{percent:i,progress:`阶段 ${i}`});await new Promise(r=>requestAnimationFrame(r));}});
 const after=await page.evaluate(()=>({canvas:window.canvasRenders,monitor:window.monitorRenders,list:window.chipsRenders,rows:window.chipRenders}));
 metrics.progressUpdates={count:100,canvasRenders:after.canvas-before.canvas,monitorRenders:after.monitor-before.monitor,listRenders:after.list-before.list,chipRenders:after.rows-before.rows};
 ok('100 次进度更新不重渲染 SmartCanvas、监控容器或其他小窗',()=>{assert.equal(after.canvas-before.canvas,0);assert.equal(after.monitor-before.monitor,0);assert.equal(after.list-before.list,0);assert.equal(after.rows-before.rows,100);});
 await page.locator('.run-chip').first().click();await page.waitForFunction(()=>window.chipsQA.useUi.getState().vectorRebuildNodeId==='n1'&&!window.chipsQA.useUi.getState().runNavigation);assert.equal(await page.evaluate(()=>window.chipsQA.useBoard.getState().nodes.find(n=>n.id==='n1').selected),true);ok('点击小窗经真实 navigateRun 选中聚焦并打开二级界面',()=>{});
 await page.evaluate(()=>{const q=window.chipsQA;q.reset();q.run.beginTask('remote','vectorRebuild',{nodeId:'remote',boardId:q.other,editor:'vector',percent:61});});await settle();await page.locator('.run-chip').click();await page.waitForFunction(()=>window.chipsQA.useBoard.getState().activeId==='chips-B'&&window.chipsQA.useUi.getState().vectorRebuildNodeId==='remote'&&!window.chipsQA.useUi.getState().runNavigation);ok('其他画布任务也能切板、定位并打开',()=>{});

 metrics.navigation=[];
 for(const [agent,gallery,remote,fromToast] of [[false,false,false,false],[true,false,false,false],[false,true,false,false],[false,true,true,false],[false,false,true,true]]){
  await page.evaluate(({agent,gallery,remote,fromToast})=>{const q=window.chipsQA;q.reset();q.useUi.setState({agentOpen:agent,galleryOpen:gallery,genPanelSuppressed:true});const nodeId=remote?'remote':'n1',boardId=remote?q.other:q.boardId;const signal=q.run.beginTask('navigation-prompt','提示词工具',{nodeId,boardId});if(fromToast){q.run.endTask('navigation-prompt',signal);q.run.flushRunNotifications();}},{agent,gallery,remote,fromToast});
  await settle();await page.locator(fromToast?'.toast-action':'.run-chip').click();
  await page.waitForFunction(({remote})=>{const q=window.chipsQA;return !q.useUi.getState().runNavigation&&q.useBoard.getState().activeId===(remote?q.other:q.boardId)&&q.useBoard.getState().nodes.some(n=>n.id===(remote?'remote':'n1')&&n.selected);},{remote});
  const state=await page.evaluate(()=>{const ui=window.chipsQA.useUi.getState();return {agent:ui.agentOpen,gallery:ui.galleryOpen,suppressed:ui.genPanelSuppressed};});
  assert.deepEqual(state,{agent,gallery,suppressed:false});metrics.navigation.push({agent,gallery,remote,fromToast,...state});
 }
 ok('节点运行条与完成查看保持助手和生成记录状态，跨画布定位后恢复底部参数面板',()=>{});
 metrics.nodeReopens=[];
 for(const agent of [false,true]){
  await page.evaluate(agent=>{const q=window.chipsQA;q.reset();q.useUi.setState({agentOpen:agent,galleryOpen:false,genPanelSuppressed:true});window.navigationReopens=0;window.reopenTarget=null;q.run.beginTask('precision:n1','精细蒙版',{nodeId:'n1',boardId:q.boardId,editor:'quick',reopen:()=>{window.navigationReopens++;const ui=q.useUi.getState();window.reopenTarget={editor:ui.layerEditorNodeId,selected:q.useBoard.getState().nodes.some(n=>n.id==='n1'&&n.selected),itemId:'mask-layer'};}});},agent);
  await settle();await page.locator('.run-chip').click();
  await page.waitForFunction(()=>!window.chipsQA.useUi.getState().runNavigation);
  await settle();
  const state=await page.evaluate(()=>{const ui=window.chipsQA.useUi.getState();return {agent:ui.agentOpen,gallery:ui.galleryOpen,suppressed:ui.genPanelSuppressed,reopens:window.navigationReopens,target:window.reopenTarget};});
  assert.deepEqual(state,{agent,gallery:false,suppressed:false,reopens:1,target:{editor:'n1',selected:true,itemId:'mask-layer'}});
  metrics.nodeReopens.push(state);
 }
 ok('精细蒙版节点定位并打开编辑器后只执行一次目标图层回调，保持助手状态',()=>{});
 await page.evaluate(()=>{const q=window.chipsQA;q.reset();q.useUi.getState().setGalleryOpen(true);q.run.beginTask('assistant-only','助手对话',{scope:'global',editView:'assistant',reopen:()=>q.useUi.getState().setAgentOpen(true)});});await settle();
 await page.locator('.run-chip').click();assert.deepEqual(await page.evaluate(()=>{const ui=window.chipsQA.useUi.getState();return {agent:ui.agentOpen,gallery:ui.galleryOpen};}),{agent:true,gallery:false});
 ok('没有画布节点的真实助手任务仍从运行条打开助手',()=>{});

 // 真实拆件执行器，零网络的两件原像素提取；观察账本实际发送的进度。
 const progress=await page.evaluate(async()=>{const q=window.chipsQA;q.reset();let job=await q.quick.newQuickElements('n1',q.source,new AbortController().signal);job=q.quick.editQuickElements(job,{items:[{id:'a',name:'左侧',role:'subject',description:'左侧色块',box:[.08,.08,.3,.84],selected:true,status:'idle'},{id:'b',name:'右侧',role:'subject',description:'右侧色块',box:[.6,.08,.3,.84],selected:true,status:'idle'}]});const values=[],fingerprints=job.items.map(i=>q.quickElementFingerprint(job,i)),unsub=q.run.useRunTasks.subscribe(s=>{const task=Object.values(s.tasks).find(t=>t.nodeId==='n1');if(task?.percent!==undefined&&values.at(-1)!==task.percent)values.push(task.percent);});try{const done=await q.quick.runQuickElements(job,['a','b'],'crop',()=>{});return {values,status:done.items.map(i=>i.status),unchanged:done.items.every((i,index)=>q.quickElementFingerprint(done,i)===fingerprints[index])};}finally{unsub();q.reset();}});
 metrics.quickPercent=progress;ok('两件真实本地提取按 0→50→100 更新百分比，结果指纹输入不变',()=>{assert.deepEqual(progress.values,[0,50,100]);assert.deepEqual(progress.status,['done','done']);assert.equal(progress.unchanged,true);});

 const complete=async({viewing,duration,cancelled=false,error})=>page.evaluate(({viewing,duration,cancelled,error})=>{const q=window.chipsQA;q.reset();q.useUi.setState({vectorRebuildNodeId:viewing?'n1':null});const original=Date.now,now=original();Date.now=()=>now;try{const signal=q.run.beginTask('notice','vectorRebuild',{nodeId:'n1',boardId:q.boardId,editor:'vector',title:''});q.run.useRunTasks.setState(s=>({tasks:{...s.tasks,notice:{...s.tasks.notice,startedAt:now-duration}}}));if(cancelled)q.run.abortNode('notice');q.run.endTask('notice',signal,error?{error}:undefined);q.run.flushRunNotifications();return {toasts:q.useUi.getState().toasts.map(t=>({msg:t.msg,action:t.action?.label,type:t.type})),recent:q.run.useRunTasks.getState().recent.map(r=>({viewed:r.viewed,status:r.status}))};}finally{Date.now=original;}},{viewing,duration,cancelled,error});
 const long=await complete({viewing:true,duration:48000});metrics.viewingCompletion={durationMs:48000,...long};ok('面板内长任务完成：可读中文名称、用时、无查看且已查看',()=>{assert.equal(long.toasts.length,1);assert.equal(long.toasts[0].msg,'矢量重建已完成 · 用时 48 秒');assert.equal(long.toasts[0].action,undefined);assert.equal(long.recent[0].viewed,true);});
 await settle();assert.equal(await page.locator('.toast-action').count(),0);await page.getByText('矢量重建已完成 · 用时 48 秒',{exact:true}).waitFor();await page.screenshot({path:join(out,'chips-completed.png')});
 for(const [duration,count] of [[4999,0],[5000,1]])assert.equal((await complete({viewing:true,duration})).toasts.length,count);
 const away=await complete({viewing:false,duration:100});assert.equal(away.toasts[0].action,'查看');assert.equal(away.recent[0].viewed,false);
 assert.equal((await complete({viewing:true,duration:6000,cancelled:true})).toasts.length,0);assert.equal((await complete({viewing:true,duration:6000,error:'已有错误提示'})).toasts.length,0);ok('4999/5000ms 边界、面板外查看、取消和面板内失败提示规则',()=>{});

 metrics.nestedCompletions=[];
 for(const [editor,panelKind,engineKind,label] of [['vector','矢量操作','vectorRebuild','矢量重建'],['quick','高清重绘','元素快速拆件','高清重绘']]){
  for(const viewing of [true,false]){
   await page.evaluate(({editor,viewing})=>{const q=window.chipsQA;q.reset();q.useUi.setState({vectorRebuildNodeId:editor==='vector'&&viewing?'n1':null,layerEditorNodeId:editor==='quick'&&viewing?'n1':null,layerEditorMode:'quick',quickElementStep:3});},{editor,viewing});
   if(editor==='quick'&&viewing)await page.locator('.qe-dialog[data-parts-step="3"]').waitFor();
   else await page.waitForFunction(()=>!document.querySelector('.qe-dialog'));
   const nested=await page.evaluate(({editor,panelKind,engineKind})=>{
    const q=window.chipsQA,details={nodeId:'n1',boardId:q.boardId,editor,title:''};
    const panelId=editor==='vector'?'vector-editor:n1':'quick-panel:n1';
    const engineId=editor==='vector'?'vectorRebuild:n1':`quick-elements:${q.useBoard.getState().nodes.find(n=>n.id==='n1').data.quickElementJob.id}`;
    const snapshot=()=>({toasts:q.useUi.getState().toasts.map(t=>({msg:t.msg,action:t.action?.label,type:t.type})),recent:q.run.useRunTasks.getState().recent.map(row=>({id:row.id,kind:row.kind,viewed:row.viewed,status:row.status,duration:row.finishedAt-row.startedAt}))});
    const original=Date.now;let now=original();Date.now=()=>now;
    try{
     const panel=q.run.beginTask(panelId,panelKind,details),runId=q.run.useRunTasks.getState().tasks[panelId].runId;now+=1000;
     const engine=q.run.beginTask(engineId,engineKind,details),engineRunId=q.run.useRunTasks.getState().tasks[engineId].runId;now+=46000;
     q.run.endTask(engineId,engine);q.run.flushRunNotifications();const afterEngine=snapshot();now+=1000;
     q.run.endTask(panelId,panel);q.run.flushRunNotifications();q.run.endTask(panelId,panel);q.run.flushRunNotifications();
     return {runId,engineRunId,afterEngine,...snapshot()};
    }finally{Date.now=original;}
   },{editor,panelKind,engineKind});
   metrics.nestedCompletions.push({editor,viewing,...nested});
   assert.equal(nested.engineRunId,nested.runId);assert.deepEqual(nested.afterEngine,{toasts:[],recent:[]});
   assert.equal(nested.toasts.length,1);assert.equal(nested.toasts[0].msg,viewing?`${label}已完成 · 用时 48 秒`:`${label}已完成`);assert.equal(nested.toasts[0].action,viewing?undefined:'查看');assert.equal(nested.toasts[0].type,'ok');
   assert.deepEqual(nested.recent,[{id:nested.runId,kind:panelKind,viewed:viewing,status:'succeeded',duration:48000}]);
   await settle();await page.getByText(nested.toasts[0].msg,{exact:true}).waitFor();assert.equal(await page.locator('.toast-action').count(),viewing?0:1);
   await page.evaluate(()=>window.chipsQA.useUi.setState({layerEditorNodeId:null,vectorRebuildNodeId:null}));await settle();
   await page.evaluate(()=>window.chipsQA.useUi.setState(s=>({runWindowRequest:s.runWindowRequest+1})));await page.locator('.running-recent').waitFor();
   assert.equal(await page.locator('.running-recent .running-row').count(),1);assert.equal(await page.locator('.running-recent .running-result > b').innerText(),label);assert.equal(await page.locator('.running-recent .running-target > small').innerText(),label);
   await page.screenshot({path:join(out,`chips-nested-${editor}-${viewing?'viewing':'away'}.png`)});await page.keyboard.press('Escape');
   ok(`${label}真实嵌套${viewing?'面板内':'面板外'}：提示可读、${viewing?'无':'带'}查看、仅一次，最近完成名称可读`,()=>{});
  }
 }

 metrics.layouts=[];
 for(const [width,height,opened,gallery,agent] of [[1280,900,false,false,false],[1280,900,true,false,false],[1024,768,true,false,false],[1024,768,true,true,false],[1024,768,true,false,true],[1024,768,true,true,true],[800,700,true,true,false],[800,700,true,false,true],[640,700,true,false,false],[640,700,true,true,false],[640,700,true,false,true],[640,700,true,true,true]]){
  await page.setViewportSize({width,height});await page.evaluate(({gallery,agent})=>{const q=window.chipsQA;q.seed(5);q.useUi.getState().setGalleryOpen(gallery);q.useUi.getState().setAgentOpen(agent);q.useUi.setState({genPanelSuppressed:false});q.useBoard.getState().onNodesChange(q.useBoard.getState().nodes.map(n=>({id:n.id,type:'select',selected:n.id==='gen'})));},{gallery,agent});await settle();
  const isOpen=await page.locator('.sysmon').count();if(!!isOpen!==opened)await page.locator('.sysmon-toggle').click();await page.waitForTimeout(300);await settle();
  const layout=await page.evaluate(()=>{const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};const canvas=document.querySelector('.canvas-wrap');return {canvas:rect(canvas),canvasBorderRight:parseFloat(getComputedStyle(canvas).borderRightWidth),layout:document.querySelector('.workspace').dataset.layout,button:rect(document.querySelector('.sysmon-toggle')),chips:[...document.querySelectorAll('.run-chip,.run-chips-more')].map(rect),gauge:document.querySelector('.sysmon')?rect(document.querySelector('.sysmon')):null,obstacles:[...document.querySelectorAll('.gen-panel,.dock,.view-ctrl')].map(rect),panels:[...document.querySelectorAll('.agent-panel,.gallery-dock')].map(rect)};});
  const intersects=(a,b)=>a.left<b.right-.5&&a.right>b.left+.5&&a.top<b.bottom-.5&&a.bottom>b.top+.5;
  assert.equal(layout.panels.length,gallery||agent?1:0,'生成记录和创作助手必须互斥');
  for(const [i,chip] of layout.chips.entries()){
   assert.ok(chip.left>=layout.canvas.left-.5&&chip.right<=layout.canvas.right+.5,'运行条必须在画布卡片左右边界内');
   assert.ok(chip.top>=layout.canvas.top&&chip.bottom<=layout.canvas.bottom+.5,'运行条必须在画布卡片上下边界内');
   assert.ok(chip.right<=layout.button.left+.5,'小窗始终在按钮左侧');assert.equal(intersects(chip,layout.button),false);
   if(layout.gauge)assert.equal(intersects(chip,layout.gauge),false);
   for(const obstacle of layout.obstacles)assert.equal(intersects(chip,obstacle),false,JSON.stringify({width,opened,gallery,agent,chip,obstacle}));
   if(layout.layout==='split')for(const panel of layout.panels)assert.equal(intersects(chip,panel),false,'并排侧栏不得盖住运行条');
   for(const peer of layout.chips.slice(i+1))assert.equal(intersects(chip,peer),false);
  }
  assert.equal(Math.round(layout.button.right),Math.round(layout.canvas.right-layout.canvasBorderRight-16),'监控按钮始终距画布卡片右缘16px');metrics.layouts.push({width,height,opened,gallery,agent,...layout});
  if(width===640&&gallery&&agent)await page.screenshot({path:join(out,'chips-narrow.png')});
 }
 ok('展开表盘、窄窗口、右侧面板、生成栏和添加坞实测无重叠，按钮原位',()=>{});
 await page.setViewportSize({width:1280,height:900});await page.evaluate(()=>{window.chipsQA.seed(5);window.chipsQA.useUi.setState({toasts:[]});});await settle();
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:join(out,`chips-${theme}.png`)});}
 const finalButton=await page.locator('.sysmon-toggle').boundingBox();assert.equal(finalButton.x,originalButton.x);assert.equal(finalButton.y,originalButton.y);
 await page.evaluate(()=>window.chipsQA.useUi.setState({zen:true}));await settle();assert.equal(await page.locator('.run-chips').count(),0);assert.equal(await page.locator('.sysmon-wrap').count(),0);await page.evaluate(()=>window.chipsQA.reset());await settle();assert.equal(await page.locator('.run-chips').count(),0);assert.equal(await page.evaluate(()=>window.chipTimerCount()),0);ok('三主题截图、禅模式隐藏、清空任务后小窗与计时器退出',()=>{});
 assert.deepEqual(errors,[]);await writeFile(join(out,'runtime-results.json'),JSON.stringify({measuredAt:new Date().toISOString(),scope:'真实React组件/SmartCanvas/任务账本/本地Pixel Worker；浏览器仅移除SysMonitor原生环境显示门槛，不启动MOMO',checks,metrics,errors},null,2));
}catch(error){await page.screenshot({path:join(cache,'run-chips-failure.png')});await writeFile(join(cache,'run-chips-failure.txt'),String(error)+'\n'+await page.locator('body').innerText());throw error;}
finally{await browser.close();await server.close();}

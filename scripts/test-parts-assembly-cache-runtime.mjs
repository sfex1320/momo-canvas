/** P11-W1：4K 十件组装缓存、真实输入工作帧与 P10 旧文字故障证据。 */
import assert from 'node:assert/strict';
import {harness,report,evidence} from './p11-runtime-harness.mjs';
import {join} from 'node:path';
const result={scenario:{width:3840,height:2160,parts:10},checks:[],counts:{}};let h;
const check=(name,fn)=>{fn();result.checks.push(name);console.log('通过：'+name);};
try {
 h=await harness('assembly-cache');const {page}=h;
 await page.evaluate(()=>window.p11.render());
 const ready=()=>page.waitForFunction(()=>window.p11.prepared?.revision===window.p11.job().revision&&document.querySelectorAll('.qe-assembly-stage .poster-plan-box').length===10&&!/正在准备对位预览|正在更新预览/.test(document.querySelector('.qe-assemble')?.textContent??''));
 await ready();await page.waitForTimeout(150);const cold=await page.evaluate(()=>window.p11.stats);result.counts.cold=cold;
 check('冷启动真实 references 与 bounds 已执行',()=>{assert.ok(cold.tasks.some(t=>t.type==='references'));assert.equal(cold.tasks.filter(t=>t.type==='bounds').length,10);});
 await page.evaluate(()=>{const q=window.p11;q.resetStats();q.render('third');});await page.getByRole('button',{name:'回到④'}).click();await ready();await page.waitForTimeout(100);
 const warm=await page.evaluate(()=>window.p11.stats);result.counts.reentry=warm;
 check('④→③→④ 不触发 Worker 或整幅合成',()=>{assert.equal(warm.tasks.length,0);assert.equal(warm.composes.length,0);});
 const lockedBox=await page.evaluate(()=>{const q=window.p11,j=q.job(),before=j.items[3].box;q.resetStats();try{q.patch({items:j.items.map((i,n)=>n===3?{...i,box:[i.box[0]+.001,...i.box.slice(1)]}:i)});return {error:'',same:false};}catch(e){return {error:e.message,same:JSON.stringify(q.job().items[3].box)===JSON.stringify(before),tasks:q.stats.tasks.length};}});
 check('已完成部件识别框默认锁定，拒绝改框且不触发像素任务',()=>{assert.match(lockedBox.error,/先解锁/);assert.equal(lockedBox.same,true);assert.equal(lockedBox.tasks,0);});
 await page.evaluate(()=>{window.p11.resetStats();window.p11.changeBox(3);});await ready();await page.waitForTimeout(100);
 const box=await page.evaluate(()=>window.p11.stats);result.counts.changedBox=box;
 check('显式解锁后改一件原图框只重新计算该件 reference',()=>{assert.equal(box.tasks.filter(t=>t.type==='references').reduce((n,t)=>n+t.count,0),1);assert.equal(box.tasks.filter(t=>t.type==='bounds').length,0);});
 await page.evaluate(()=>{const q=window.p11,j=q.job();q.resetStats();q.patch({assembly:{...j.assembly,backgroundColor:'#654321'}});});await ready();await page.waitForTimeout(100);
 const background=await page.evaluate(()=>window.p11.stats);result.counts.changedBackground=background;
 check('改背景复用所有参考与 Alpha bounds及透明前景合成',()=>{assert.equal(background.tasks.length,0);assert.ok(background.composes.every(c=>c.layers<=2));});
 const beforeDrag=await page.evaluate(()=>window.p11.prepared.items.map(i=>({id:i.id,placement:i.placement})));
 await page.evaluate(()=>window.p11.resetStats());const overlay=page.getByRole('button',{name:'编辑元素范围：部件 4',exact:true}),b=await overlay.boundingBox();
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+12,b.y+b.height/2+7,{steps:8});await page.mouse.up();await ready();
 const afterDrag=await page.evaluate(()=>({items:window.p11.prepared.items.map(i=>({id:i.id,placement:i.placement})),stats:window.p11.stats}));result.counts.realDrag=afterDrag.stats;
 check('真实拖框仅一件placement变化，其余九件坐标复用且没有像素任务',()=>{assert.equal(afterDrag.stats.tasks.length,0);assert.equal(afterDrag.items.filter((i,n)=>JSON.stringify(i.placement)!==JSON.stringify(beforeDrag[n].placement)).length,1);assert.notDeepEqual(afterDrag.items[3].placement.box,beforeDrag[3].placement.box);});
 // 预热字体、弹层与状态；只统计输入事件至 React 提交和布局的工作时间，不计 vsync 空闲。
 const row=page.locator('.qe-layer').first();await row.waitFor();await row.locator('.qe-task-name').click();
 await page.evaluate(()=>{const q=window.p11;q.resetStats();q.active=true;});
 for(let n=0;n<10;n++){const r=page.locator('.qe-layer[data-layer-id]').nth(n);await r.locator('.qe-task-name').click();await page.getByRole('checkbox',{name:'叠加原总稿'}).click();}
 const eye=page.locator('.qe-layer[data-layer-id="part-4"] .qe-layer-eye');await eye.click();await page.waitForFunction(()=>window.p11.job().assembly.hidden.includes('part-4'));
 const hiddenCount=await page.getByRole('button',{name:'编辑元素范围：部件 5',exact:true}).count();check('eye单击隐藏对应层并移除其overlay',()=>assert.equal(hiddenCount,0));
 await eye.click();await page.waitForFunction(()=>!window.p11.job().assembly.hidden.includes('part-4'));
 await eye.click({modifiers:['Alt']});await page.waitForFunction(()=>window.p11.job().assembly.hidden.length===9);
 const soloCount=await page.locator('.qe-assembly-stage .poster-plan-box').count();check('Alt eye单击仅显示该件',()=>assert.equal(soloCount,1));
 await eye.click({modifiers:['Alt']});await page.waitForFunction(()=>window.p11.job().assembly.hidden.length===0);await ready();
 const restoreCount=await page.locator('.qe-assembly-stage .poster-plan-box').count();check('再次Alt eye恢复先前可见层',()=>assert.equal(restoreCount,10));
 const orderBefore=await page.locator('.qe-layer[data-layer-id]').evaluateAll(es=>es.map(e=>e.dataset.layerId));
 const keyRow=page.locator('.qe-layer[data-layer-id]').nth(1);await keyRow.focus();await keyRow.press('Alt+ArrowUp');
 await page.waitForFunction(id=>document.querySelector('.qe-layer[data-layer-id]')?.getAttribute('data-layer-id')===id,orderBefore[1]);
 const orderKeyboard=await page.locator('.qe-layer[data-layer-id]').evaluateAll(es=>es.map(e=>e.dataset.layerId));
 check('Alt方向键向上移动一个图层且底色固定',()=>{assert.equal(orderKeyboard[0],orderBefore[1]);assert.equal(orderKeyboard[1],orderBefore[0]);});
 const dragged=page.locator('.qe-layer[data-layer-id]').nth(0),dragId=await dragged.getAttribute('data-layer-id');await dragged.locator('.qe-layer-main').scrollIntoViewIfNeeded();
 const a=await dragged.locator('.qe-layer-main').boundingBox(),target=await page.locator('.qe-layer[data-layer-id]').nth(2).boundingBox();
 await page.mouse.move(a.x+a.width*.6,a.y+a.height/2);await page.mouse.down();await page.waitForTimeout(230);await page.mouse.move(target.x+target.width*.6,target.y+target.height-3,{steps:8});await page.mouse.up();
 await page.waitForFunction(id=>document.querySelectorAll('.qe-layer[data-layer-id]')[2]?.getAttribute('data-layer-id')===id,dragId);
 check('长按拖动完成层序更新',()=>assert.ok(dragId));
 // 将两件放到同一区域，只改placement；顶层由当前order决定，Alt须循环选中其下层。
 await page.evaluate(()=>{const q=window.p11,j=q.job(),ids=[...q.assembly.partsAssemblyItems(j)].slice(-2).map(i=>i.id);q.overlapIds=ids;q.patch({items:j.items.map(i=>ids.includes(i.id)?{...i,placement:{...i.placement,box:[.38,.28,.15,.35],manual:true}}:i)});});await ready();
 const ids=await page.evaluate(()=>window.p11.overlapIds),topName=await page.evaluate(id=>window.p11.job().items.find(i=>i.id===id).name,ids[1]);
 const top=page.getByRole('button',{name:'编辑元素范围：'+topName,exact:true});await top.click();
 let selected=await page.locator('.qe-layer[aria-current="true"]').getAttribute('data-layer-id');check('重叠区域默认点击选择最上层',()=>assert.equal(selected,ids[1]));
 await top.click({modifiers:['Alt']});selected=await page.locator('.qe-layer[aria-current="true"]').getAttribute('data-layer-id');check('Alt点击循环到下方重叠层',()=>assert.equal(selected,ids[0]));
 const bb=await top.boundingBox();await page.mouse.move(bb.x+bb.width*.7,bb.y+bb.height*.7);await page.mouse.down();await page.mouse.move(bb.x+bb.width*.7+10,bb.y+bb.height*.7+8,{steps:10});await page.mouse.up();await ready();
 await page.evaluate(()=>window.p11.active=false);
 const events=await page.evaluate(()=>window.p11.stats.events),ms=events.map(e=>e.ms).sort((a,b)=>a-b);result.frames={count:ms.length,p95:ms[Math.ceil(ms.length*.95)-1],max:ms.at(-1),metric:'输入事件至 React 提交及布局的每显示帧工作时长，排除等待 vsync',samples:events};
 check('真实组装选层与参考切换交互 P95 ≤16ms',()=>{assert.ok(ms.length>=20);assert.ok(result.frames.p95<=16,JSON.stringify(result.frames));});
 check('没有浏览器异常、面板错误或外网请求',()=>{assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);});
 result.panelErrors=await page.evaluate(()=>window.p11.errors);assert.deepEqual(result.panelErrors,[]);
 await page.evaluate(()=>window.p11.render('third'));await page.getByRole('button',{name:'回到④'}).waitFor();
 const api=await page.evaluate(async()=>{const q=window.p11,original=q.job(),out={};
 const scale=q.patch({assembly:{...original.assembly,outputScale:2}});q.resetStats();const prepared=await q.assembly.preparePartsAssembly(scale);out.scaleTasks=[...q.stats.tasks];
 q.resetStats();await q.assembly.assembleParts(q.job(),{},prepared);out.assembleTasks=[...q.stats.tasks];
 // 名称属于重绘输入，夹具同步更新已有结果指纹，确保测试cache merge而不是未就绪跳件。
 q.put(original);const latest={...original,revision:original.revision+1,items:original.items.map((i,n)=>n?i:{...i,name:'最新名称'})};latest.items[0].result={...latest.items[0].result,inputFingerprint:q.fingerprint(latest,latest.items[0])};q.put(latest);const merged=await q.assembly.preparePartsAssembly(latest);out.merged={revision:merged.revision,name:merged.items[0].name};out.revision=latest.revision;
 q.put(original);const bad={...original,revision:original.revision+1,items:original.items.map((i,n)=>n?i:{...i,textMode:'editable',textConversion:undefined})};
 // 旧坏稿仍持有当前输入指纹的情形需按当前textMode重建它，fixture不运行生成。
 bad.items[0].result={...bad.items[0].result,inputFingerprint:q.fingerprint(bad,bad.items[0])};q.put(bad);const warning=await q.assembly.preparePartsAssembly(bad);out.warning=warning.assembly.warnings?.['part-0'];out.warningLayers=q.assembly.partsPreviewLayers(warning).length;
 const missing={...bad,revision:bad.revision+1,items:bad.items.map((i,n)=>n?i:{...i,textConversion:{source:'sheet',mode:'editable',baseSrc:bad.sourceSrc,sheetBox:i.box,texts:[{confirmedText:'缺字体',fontPostScriptName:'QA_MissingFont',fontFamily:'QA Missing'}]}})};q.put(missing);const invoke=window.__TAURI_INTERNALS__.invoke;window.__TAURI_INTERNALS__.invoke=async(cmd,args,options)=>cmd==='poster_local'&&args.operation==='fonts'?{fonts:[]}:invoke(cmd,args,options);const missingReady=await q.assembly.preparePartsAssembly(missing);out.missingFontWarning=missingReady.assembly.warnings?.['part-0'];out.missingFontNativeLayers=(await q.assembly.partsExportData(missing)).layers.filter(l=>l.posterText).length;out.missingFontPsd=await q.assembly.exportParts(missing,'psd');window.__TAURI_INTERNALS__.invoke=invoke;
 q.put(original);let persisted=await q.assembly.preparePartsAssembly(original);persisted={...persisted,assembly:{...persisted.assembly,fingerprint:q.assembly.partsAssemblyFingerprint(persisted)}};
 for(let n=0;n<5;n++){const clone={...persisted,id:'p11-lru-'+n,revision:100+n};clone.assembly={...clone.assembly,fingerprint:q.assembly.partsAssemblyFingerprint(clone)};q.put(clone);await q.assembly.preparePartsAssembly(clone);}
 q.put(persisted);q.resetStats();await q.assembly.preparePartsAssembly(persisted);out.evictedTasks=[...q.stats.tasks];q.put(original);
 const raw={...original,id:'p11-evicted-prepared-input',revision:original.revision+20,items:original.items.map(i=>({...i,placement:undefined})),assembly:{...original.assembly,groupId:undefined,fingerprint:''}};q.put(raw);const savedPrepared=await q.assembly.preparePartsAssembly(raw);
 for(let n=0;n<5;n++){const clone={...savedPrepared,id:'p11-evict-third-'+n,revision:200+n};clone.assembly={...clone.assembly,fingerprint:q.assembly.partsAssemblyFingerprint(clone)};q.put(clone);await q.assembly.preparePartsAssembly(clone);}
 q.put(raw);q.resetStats();await q.assembly.assembleParts(raw,{},savedPrepared);out.evictedPreparedTasks=[...q.stats.tasks];q.put(original);
 return out;});result.api=api;
 await page.evaluate(()=>window.p11.render());await ready();
 await page.evaluate(()=>{const q=window.p11,j=q.job(),c=document.createElement('canvas');c.width=270;c.height=400;const ctx=c.getContext('2d');ctx.fillStyle='#247746';ctx.fillRect(65,16,140,368);const src=c.toDataURL();q.patch({items:j.items.map((i,n)=>n?i:{...i,result:{...i.result,src,rawSrc:src}}),assembly:{...j.assembly,backgroundColor:'#f9e2bd',hidden:['part-4']}});});await page.waitForFunction(()=>window.p11.prepared?.revision===window.p11.job().revision&&!document.querySelector('.qe-assemble')?.textContent.includes('正在更新预览'));
 const screenshotDeviation=await page.locator('.qe-deviation').count();check('真实比例不匹配夹具显示偏差提示',()=>assert.ok(screenshotDeviation>0));
 await page.locator('.qe-layer[data-layer-id="part-0"] .qe-task-name').click();await page.locator('.qe-layer[data-layer-id="part-0"] .qe-deviation').scrollIntoViewIfNeeded();
 // 截图回到右栏顶部，保留标题、倍率与可选画布输出，避免上沿控件被滚动裁掉。
 await page.locator('.qe-layer[data-layer-id]').first().locator('.qe-task-name').click();await page.locator('.qe-controls').evaluate(el=>{el.scrollTop=0;});
 result.screenshots=[];for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const path=join(evidence,'test-assembly-'+theme+'.png');await page.locator('.qe-dialog').screenshot({path,animations:'disabled'});result.screenshots.push(path);}
 await h.close();h=undefined;
 // 复用当时真实 AssembleStep + AssemblyPreview，其余依赖相同，排除重建旧仓库和环境漂移。
 h=await harness('assembly-head-text',{baseline:true});await h.page.evaluate(()=>window.p11.render());
 await h.page.waitForFunction(()=>document.querySelectorAll('.qe-assembly-stage .poster-plan-box').length===10);
 const baselineBefore=await h.page.evaluate(()=>window.p11.stats.tasks.length);
 await h.page.evaluate(()=>window.p11.render('panel'));await h.page.locator('.qe-steps button').filter({hasText:'高清重绘'}).click();await h.page.getByRole('button',{name:'设置构件：部件 1',exact:true}).click();
 const textTrigger=h.page.locator('.qe-text-controls .pop-trigger').first();await textTrigger.click();await h.page.getByRole('button',{name:'转为可编辑文字',exact:true}).click();
 await h.page.waitForTimeout(400);await h.page.evaluate(()=>window.p11.render());await h.page.waitForTimeout(400);
 result.headText={baselineRef:process.env.MOMO_QA_ASSEMBLY_BASELINE_REF??'780fb66',isolation:'固定P10 AssembleStep + AssemblyPreview + 同版本partsAssembly，其余依赖当前相同环境',beforeTasks:baselineBefore,afterTasks:await h.page.evaluate(()=>window.p11.stats.tasks.length),readyItems:await h.page.evaluate(()=>window.p11.readyItems()),errors:await h.page.evaluate(()=>window.p11.errors),text:await h.page.locator('.qe-controls').innerText(),boxes:await h.page.locator('.qe-assembly-stage .poster-plan-box').count()};
 check('P10 旧④切换文字后的失败有可复现证据',()=>{assert.ok(result.headText.boxes<10||result.headText.errors.length>0||result.headText.text.includes('要求已变化'),JSON.stringify(result.headText));});
 check('改倍率、prepared直接组装和LRU持久稿恢复均零像素任务',()=>{assert.equal(api.scaleTasks.length,0);assert.equal(api.assembleTasks.length,0);assert.equal(api.evictedTasks.length,0);assert.equal(api.evictedPreparedTasks.length,0,'LRU驱逐后第三参仍复用冷prepared');assert.equal(api.merged.revision,api.revision);assert.equal(api.merged.name,'最新名称');});
 check('旧editable缺合法conversion及缺字体均降级保留位图，PSD无原生字层且不阻断',()=>{assert.ok(api.warning);assert.equal(api.warningLayers,11);assert.match(api.missingFontWarning,/QA Missing/);assert.equal(api.missingFontNativeLayers,0);assert.match(api.missingFontPsd,/\.psd$/);});
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{if(h)await h.close();await report('assembly-cache-runtime',result);}

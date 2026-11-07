import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build,transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const baselineRules=execFileSync('git',['show','2f6083e:src/core/quickElementRules.ts'],{encoding:'utf8'}),baselinePrompt=execFileSync('git',['show','2f6083e:src/core/partsPrompt.ts'],{encoding:'utf8'});
const built=await build({stdin:{contents:baselineRules,resolveDir:resolve('src/core'),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'固定基线提示词',setup(b){b.onLoad({filter:/[\\/]partsPrompt\.ts$/},()=>({contents:baselinePrompt,loader:'ts'}));}}]});
const baseline=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const baselineCore=execFileSync('git',['show','2f6083e:src/core/quickElements.ts'],{encoding:'utf8'}),eligibilityCode=baselineCore.slice(baselineCore.indexOf('function canDescribe('),baselineCore.indexOf('function itemSemantics('));
const eligibility=await import('data:text/javascript;base64,'+Buffer.from((await transform(eligibilityCode+'\nexport {canDescribe};',{loader:'ts',format:'esm'})).code).toString('base64'));
import {recognitionHarness} from './qa/p13-recognition-harness.mjs';
const h=await recognitionHarness('description-stale'),{page,check,dir}=h;
const seed=async fixture=>{await h.seed(fixture);await page.evaluate(()=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{recognitionModelId:'qa::gpt-4o'});});};
const describe=async()=>{const close=page.getByRole('button',{name:'关闭提示',exact:true});if(await close.count())await close.click();await page.getByRole('button',{name:'AI 命名与描述',exact:true}).click();await page.waitForFunction(()=>window.qeQA.idle());return page.evaluate(()=>window.qeQA.job());};
const summary=(message,expected)=>{
  const m=message.match(/已更新 (\d+) 件，跳过 (\d+) 件（手改 (\d+) \/ 已锁定 (\d+)(?: \/ 未过期 (\d+))?）/);
  assert.ok(m,message);const [updated,skipped,manual,locked,fresh]=m.slice(1).map(v=>Number(v??0));
  assert.deepEqual({updated,skipped,manual,locked,fresh},expected);assert.equal(manual+locked+fresh,skipped);
};
try {
  await seed(true);
  await check('真实夹具：改框IoU低于0.9时过期；旧稿不主动标过期',async()=>{const r=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),i=j.items[3],old=q.prompt.partDescriptionStale(i);const changed={...i,describedBox:[...i.box],describedName:i.name,box:[i.box[0],i.box[1],i.box[2],i.box[3]*.6]};return {old,stale:q.prompt.partDescriptionStale(changed)};});assert.equal(r.old,false);assert.equal(r.stale,true);});
  await check('过期请求不带旧名字、外观和旧文字；保留extra；未改框逐字不变',async()=>{const r=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),card={id:'qa',model:'gpt-image-2.5',protocol:'openai'},request=i=>q.rules.quickElementRequest(card,j.config,i,j.sourceSize).prompt;return j.items.map((i,n)=>{const marked={...i,describedBox:[...i.box],describedName:i.name},before=request(i),unchanged=request(marked),changed={...marked,box:[i.box[0],i.box[1],i.box[2]*.5,i.box[3]],spec:{...i.spec,extra:'保留用户补充'}};return {before,unchanged,prompt:request(changed),compose:q.prompt.composeItemPrompt(changed),n,item:i,config:j.config,sourceSize:j.sourceSize};});});for(const r0 of r){assert.equal(r0.before,baseline.quickElementRequest({id:'qa',model:'gpt-image-2.5',protocol:'openai'},r0.config,r0.item,r0.sourceSize).prompt);assert.equal(r0.before,r0.unchanged);assert.match(r0.prompt,/图2|图 2/);assert.match(r0.prompt,/保留用户补充/);assert.doesNotMatch(r0.prompt,/气球|首位灰色数字/);}assert.ok(r[3].before.includes('气球'));assert.ok(r[5].before.includes('首位灰色数字'));Object.assign(h.metrics,{fixtureItems:r.length,unchangedPrompts:r.length,baselineDescriptionEligible:r.filter(c=>eligibility.canDescribe(c.item)).length,staleRequestsWithOldTerms:r.filter(c=>/气球|首位灰色数字/.test(c.prompt)).length});});
  await check('合并汇总描述与P12提示词逐字一致，合并后调框才过期',async()=>{
    await seed(true);const before=await page.evaluate(()=>{const q=window.qeQA,j=q.job();return q.engine.editQuickElements(j,{items:j.items.map(i=>({...i,describedBox:[...i.box],describedName:i.name}))});});
    await page.locator('.qe-task-name').nth(0).click();await page.locator('.qe-task-name').nth(1).click({modifiers:['Control']});await page.getByRole('button',{name:'合并为一件（2）',exact:true}).click();
    const merged=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),i=j.items[0];return {job:j,stale:q.prompt.partDescriptionStale(i),prompt:q.rules.quickElementRequest({id:'qa',model:'gpt-image-2.5',protocol:'openai'},j.config,i,j.sourceSize).prompt};});
    const expected=baseline.mergeQuickItems(before.items,before.items.slice(0,2).map(i=>i.id),before)[0];
    assert.equal(merged.stale,false);assert.equal(merged.job.items[0].describedName,undefined);assert.deepEqual(merged.job.items[0].describedBox,merged.job.items[0].box);
    assert.equal(merged.job.items[0].description,expected.description);assert.deepEqual(merged.job.items[0].spec,expected.spec);
    assert.equal(merged.prompt,baseline.quickElementRequest({id:'qa',model:'gpt-image-2.5',protocol:'openai'},before.config,expected,before.sourceSize).prompt);
    assert.equal(await page.locator('.qe-task').first().getByText('描述待更新',{exact:true}).count(),0);
    const changed=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),i=j.items[0],box=[i.box[0],i.box[1],i.box[2]*.5,i.box[3]];q.engine.editQuickElements(j,{items:[{...i,box},...j.items.slice(1)]});return q.prompt.partDescriptionStale(q.job().items[0]);});
    assert.equal(changed,true);await page.locator('.qe-task').first().getByText('描述待更新',{exact:true}).waitFor();
    const after=await describe();assert.equal(after.items[0].name,'gpt-4o构件1');assert.deepEqual(after.items.slice(1),merged.job.items.slice(1));
    summary(await page.locator('.qe-dialog').innerText(),{updated:1,skipped:4,manual:0,locked:0,fresh:4});h.metrics.mergedPromptMatchesP12=true;
  });
  await check('全部未过期时主动刷新全部AI件，换模型后仍能再次执行',async()=>{
    await seed(true);await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{items:j.items.map(i=>({...i,describedBox:[...i.box],describedName:i.name}))});});
    const first=await describe();assert.ok(first.items.every((i,n)=>i.name==='gpt-4o构件'+(n+1)&&i.description.includes('当前框')));
    await page.evaluate(()=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{recognitionModelId:'qa::gpt-4.1'});});
    const second=await describe();assert.ok(second.items.every((i,n)=>i.name==='gpt-4.1构件'+(n+1)));assert.deepEqual(second.items.map(i=>i.box),first.items.map(i=>i.box));
    summary(await page.locator('.qe-dialog').innerText(),{updated:6,skipped:0,manual:0,locked:0,fresh:0});h.metrics.freshRefreshItems=second.items.length;
  });
  await check('只更新过期件，手改名保留，手改和锁定及未过期数量相加正确',async()=>{
    await seed(true);const before=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),items=j.items.map((i,n)=>({...i,describedBox:n===0?undefined:[...i.box],describedName:i.name,...(n===3||n===5?{box:[i.box[0],i.box[1],i.box[2]*.5,i.box[3]]}:{}),...(n===3?{name:'用户自取的牌名'}:{}),...(n===1?{spec:{...i.spec,source:'user'}}:{})}));const i=items[2];i.result={src:q.source,rawSrc:q.source,width:300,height:200,method:'redraw',meetsTarget:true,alpha:{kind:'opaque'},inputFingerprint:q.rules.quickElementFingerprint(j,i)};return q.engine.editQuickElements(j,{items});});
    const j=await describe();assert.equal(j.items[3].name,'用户自取的牌名');assert.match(j.items[3].description,/当前框/);assert.equal(j.items[5].name,'gpt-4o构件6');for(const n of [0,1,2,4])assert.deepEqual(j.items[n],before.items[n]);
    summary(await page.locator('.qe-dialog').innerText(),{updated:2,skipped:4,manual:1,locked:1,fresh:2});
  });
  await check('有默认名和过期件时只更新这两类，其余AI描述不变',async()=>{
    await seed(true);const before=await page.evaluate(()=>{const q=window.qeQA,j=q.job();return q.engine.editQuickElements(j,{items:j.items.map((i,n)=>({...i,describedBox:[...i.box],describedName:n===0?undefined:i.name,...(n===0?{name:'部件 1',description:'',spec:undefined}:{}),...(n===5?{box:[i.box[0],i.box[1],i.box[2]*.5,i.box[3]]}:{})}))});});
    const after=await describe();for(const n of [0,5])assert.equal(after.items[n].name,'gpt-4o构件'+(n+1));for(const n of [1,2,3,4])assert.deepEqual(after.items[n],before.items[n]);
    summary(await page.locator('.qe-dialog').innerText(),{updated:2,skipped:4,manual:0,locked:0,fresh:4});
  });
  await check('主动全刷新仍跳过手改与锁定件；受保护的过期件不阻塞刷新',async()=>{
    await seed(true);const before=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),items=j.items.map((i,n)=>({...i,describedBox:[...i.box],describedName:i.name,...(n===0?{name:'用户保留名称'}:{}),...(n===1?{box:[i.box[0],i.box[1],i.box[2]*.5,i.box[3]],spec:{...i.spec,source:'user'}}:{}),...(n===2?{name:'部件 3',description:''}:{})}));const i=items[2];i.result={src:q.source,rawSrc:q.source,width:300,height:200,method:'redraw',meetsTarget:true,alpha:{kind:'opaque'},inputFingerprint:q.rules.quickElementFingerprint(j,i)};return q.engine.editQuickElements(j,{items});});
    const after=await describe();for(const n of [1,2])assert.deepEqual(after.items[n],before.items[n]);for(const n of [0,3,4,5])assert.match(after.items[n].description,/当前框/);assert.equal(after.items[0].name,'用户保留名称');
    summary(await page.locator('.qe-dialog').innerText(),{updated:4,skipped:2,manual:1,locked:1,fresh:0});
  });
  await check('仅手改与锁定占满时全部跳过，原因和数量准确且无模型请求',async()=>{
    await seed(true);const r=await page.evaluate(async()=>{const q=window.qeQA;let j=q.job();const items=j.items.map((i,n)=>{const next={...i,describedBox:[0,0,1,1],describedName:i.name,...(n<3?{spec:{...i.spec,source:'user'}}:{})};next.result={src:q.source,rawSrc:q.source,width:300,height:200,method:'redraw',meetsTarget:true,alpha:{kind:'opaque'},inputFingerprint:q.rules.quickElementFingerprint(j,next)};return next;});j=q.engine.editQuickElements(j,{items});const messages=[],count=q.modelCalls.length;await q.engine.describeQuickElements(j,m=>messages.push(m));return {messages,calls:q.modelCalls.length-count,before:j.items,after:q.job().items};});
    assert.equal(r.calls,0);assert.deepEqual(r.after,r.before);summary(r.messages.join('\n'),{updated:0,skipped:6,manual:3,locked:3,fresh:0});assert.doesNotMatch(r.messages.join('\n'),/没有可更新|全部跳过/);
  });
  await check('旧稿手填描述且已锁定时只计入已锁定一次',async()=>{
    await seed(true);const r=await page.evaluate(async()=>{const q=window.qeQA;let j=q.job(),i={...j.items[0],spec:undefined,describedBox:undefined,describedName:undefined};i.result={src:q.source,rawSrc:q.source,width:300,height:200,method:'redraw',meetsTarget:true,alpha:{kind:'opaque'},inputFingerprint:q.rules.quickElementFingerprint(j,i)};j=q.engine.editQuickElements(j,{items:[i]});const messages=[];await q.engine.describeQuickElements(j,m=>messages.push(m));return messages.join('\n');});
    summary(r,{updated:0,skipped:1,manual:0,locked:1,fresh:0});
  });
  await check('模型漏返回目标时保留原描述并报错，不误报成未过期跳过',async()=>{
    await seed(true);const r=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),reply=q.reply,messages=[];q.reply=(...args)=>reply(...args).slice(0,1);let error='';try{await q.engine.describeQuickElements(j,m=>messages.push(m));}catch(e){error=e.message;}finally{q.reply=reply;}return {error,messages,before:j.items,after:q.job().items};});
    assert.match(r.error,/命名结果缺少 5 件.*已有描述已保留/);assert.deepEqual(r.after,r.before);assert.ok(r.messages.every(m=>!m.startsWith('已更新 ')));
  });
  await check('旧AI草稿可刷新，描述基准元数据不改就绪指纹',async()=>{
    await seed(true);const r=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),i=j.items[0];return {f1:q.rules.quickElementFingerprint(j,i),f2:q.rules.quickElementFingerprint(j,{...i,describedBox:[0,0,1,1],describedName:'其他'})};});assert.equal(r.f1,r.f2);
    const after=await describe();assert.ok(after.items.every(i=>i.describedBox&&i.describedName));summary(await page.locator('.qe-dialog').innerText(),{updated:6,skipped:0,manual:0,locked:0,fresh:0});
  });
  await check('列表、详情和进入重绘显示调框后的描述过期',async()=>{await seed(true);await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{items:j.items.map((i,n)=>n!==3?i:{...i,describedBox:[...i.box],describedName:i.name,box:[i.box[0],i.box[1],i.box[2],i.box[3]*.5]})});});await page.locator('.qe-task').nth(3).getByText('描述待更新',{exact:true}).waitFor();await page.locator('.qe-task').nth(3).getByRole('button',{name:/设置构件/}).click();await page.locator('.qe-item-popover').getByText('描述待更新',{exact:true}).waitFor();await page.locator('.qe-item-popover').getByRole('button',{name:'重绘本件',exact:true}).click();await page.locator('.qe-quote-popover').getByText('1 件描述已过期，将只按当前框选重绘',{exact:true}).waitFor();await page.keyboard.press('Escape');await page.keyboard.press('Escape');await page.getByRole('button',{name:'继续高清重绘',exact:true}).click();assert.match(await page.locator('.qe-dialog').innerText(),/1 件描述已过期，将只按当前框选重绘/);});
  await check('合并件已有描述基准仍可主动刷新，不把组合名称当成手改',async()=>{await seed(true);await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{items:j.items.map(i=>({...i,describedBox:[...i.box],describedName:i.name}))});});await page.locator('.qe-task-name').nth(0).click();await page.locator('.qe-task-name').nth(1).click({modifiers:['Control']});await page.getByRole('button',{name:'合并为一件（2）',exact:true}).click();const after=await describe();assert.ok(after.items.every((i,n)=>i.name==='gpt-4o构件'+(n+1)));summary(await page.locator('.qe-dialog').innerText(),{updated:5,skipped:0,manual:0,locked:0,fresh:0});});
  for(const theme of ['light','dark','black'])await check(`删除焦点与按钮描边：${theme}`,async()=>{await seed(true);await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.locator('.qe-task-name').first().click();await page.keyboard.press('Delete');assert.equal(await page.locator('.qe-dialog').evaluate(e=>e===document.activeElement),true);assert.equal(await page.locator('.qe-dialog').evaluate(e=>getComputedStyle(e).outlineStyle),'none');await page.keyboard.press('Tab');const style=await page.evaluate(()=>({tag:document.activeElement.tagName,focus:document.activeElement.matches(':focus-visible'),outline:getComputedStyle(document.activeElement).outlineStyle}));assert.equal(style.tag,'BUTTON');assert.equal(style.focus,true);assert.notEqual(style.outline,'none');await page.screenshot({path:join(dir,`focus-${theme}.png`)});});
  h.metrics.staleIoU=await page.evaluate(()=>window.qeQA.prompt.DESCRIPTION_STALE_IOU);assert.equal(h.metrics.staleIoU,.9);
  assert.deepEqual(h.errors,[]);
} finally {await h.close();}

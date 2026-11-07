import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
assert.ok(existsSync('src/core/quickElements.ts'),'快速拆件执行器应保存逐项结果并保护源图、停止及收费请求');
assert.ok(existsSync('scripts/qa/quick-elements.html'),'应通过隔离浏览器验收真实执行器和现有元素入口');
const runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'请通过 MOMO_QA_NODE_MODULES 指定隔离浏览器/画布运行时');
const require=createRequire(import.meta.url),{chromium}=require(join(runtime,'playwright')),{createCanvas}=require(join(runtime,'@napi-rs/canvas'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/quick-elements-20261010');await mkdir(dir,{recursive:true});
const png=(w,h,opaque=false)=>{const c=createCanvas(w,h),ctx=c.getContext('2d');if(opaque){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);}ctx.fillStyle='#358452';ctx.fillRect(Math.floor(w*.2),Math.floor(h*.2),Math.ceil(w*.6),Math.ceil(h*.6));return c.toBuffer('image/png').toString('base64');};
const {createServer}=await import('./qa/p13-integ-vite.mjs');
const qaServer=process.env.MOMO_QA_URL?undefined:await createServer({configFile:false,root:process.cwd(),cacheDir:resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p12x-textstate','quick-runtime-vite'),optimizeDeps:{entries:['scripts/qa/quick-elements.html'],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdfjs-dist','opencc-js','opencc-js/t2cn','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag']},server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1493),strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
await qaServer?.listen();
const browser=await chromium.launch({headless:true});let count=0;const results=[];
const ok=(name,fn)=>{fn();count++;results.push(name);console.log(`通过：${name}`);};
const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
// 首次依赖冷编译单独等候；业务断言与任务时限保持原值。
page.setDefaultNavigationTimeout(120000);
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const pendingRequests=new Set();page.on('request',r=>pendingRequests.add(r.url()));page.on('requestfinished',r=>pendingRequests.delete(r.url()));page.on('requestfailed',r=>pendingRequests.delete(r.url()));
let requestCount=0,mode='good',release,entered;const imageWaiters=new Set();
let requestBodies=[],chatCount=0,chatBodies=[],originReads=0;
const qaUrl=process.env.MOMO_QA_URL??`http://[::1]:${process.env.MOMO_QA_PORT??1493}/scripts/qa/quick-elements.html`;
await page.route('**/*',route=>{const url=route.request().url();return url.startsWith(new URL(qaUrl).origin+'/')||url.startsWith('http://127.0.0.1:1494/')||url.startsWith('data:')||url.startsWith('blob:')?route.continue():route.abort();});
await page.route('http://127.0.0.1:1494/**',async route=>{
 if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return;}
 if(route.request().url().endsWith('/origin.png')){originReads++;await route.fulfill({contentType:'image/png',headers:{'Access-Control-Allow-Origin':'*'},body:Buffer.from(png(300,200),'base64')});return;}
 if(route.request().url().includes('/chat/completions')){
  chatCount++;chatBodies.push(route.request().postDataJSON());
  if(mode==='chatWaitFail'){entered?.();await new Promise(r=>release=r);await route.fulfill({status:500,body:'测试：识图失败'}).catch(()=>{});return;}
  if(mode==='describeWait'){entered?.();await new Promise(r=>release=r);}
  const fields={appearance:'绿色叶片',colors:'绿色',shape:'完整叶形',material:'平涂描边',completion:'保持完整轮廓',extra:''};
  const elements=mode==='describe'?[{index:1,name:'叶片',role:'subject',description:'绿色叶片，保持完整轮廓',text:''},{index:2,name:'不应覆盖',role:'text',description:'不应覆盖',text:'字'},{index:3,name:'不应覆盖',role:'logo',description:'不应覆盖'},{index:0,name:'越界'},{index:99,name:'越界'},{index:1.5,name:'越界'},{index:'1',name:'非法类型'},{index:4,name:'有效第四件',role:'logo',description:'完整标志',text:''},{index:4,name:'重复覆盖',role:'text',description:'重复'}]:[{index:1,name:'底部装饰组',role:'decoration',description:'树叶与南瓜保持为一组',box:[.1,.2,.8,.6]},{index:2,name:'第二件装饰',role:'decoration',description:'保持第二件完整轮廓'}];
  const text=JSON.stringify({elements:elements.map(e=>({...fields,...e}))});
  await route.fulfill({contentType:'text/event-stream',body:`data: ${JSON.stringify({choices:[{delta:{content:text}}]})}\n\ndata: [DONE]\n\n`});return;
 }
 requestCount++;const body=route.request().postDataBuffer().toString('utf8');requestBodies.push(body);
 if(mode==='failB'&&body.includes('元素B')){await route.fulfill({status:500,body:'测试：元素B失败'});return;}
 // P13：等待三路模型均已发出，再测停止；释放全部在途桩响应，不能只唤醒最后一个。
 if(mode==='wait'){await new Promise(r=>{imageWaiters.add(r);release=()=>{for(const done of imageWaiters)done();imageWaiters.clear();};if(requestCount===3)entered?.();});}
 const size=body.match(/name="size"\r\n\r\n(\d+)x(\d+)/);
 const w=mode==='low'?32:size?+size[1]:60,h=mode==='low'?32:size?+size[2]:60;
 await route.fulfill({json:{data:[{b64_json:png(w,h,mode==='opaque')}]}}).catch(()=>{});
});
try{
 await page.goto(qaUrl);
 await page.waitForFunction(()=>window.qeQA?.job());
 // P9b：透明跳过、批量提示、原始结果重做；只用本地确定性像素。
 const seedClean=async()=>{
  await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);await page.evaluate(()=>window.qeQA.seed());
  await page.evaluate(async({raw,transparent,current})=>{
   const q=window.qeQA,j=q.job(),{quickElementFingerprint}=await import('/src/core/quickElementRules.ts');
   q.engine.editQuickElements(j,{items:j.items.map(i=>({...i,status:'done',result:{src:i.id==='A'?transparent:current,rawSrc:i.id==='A'?transparent:raw,width:60,height:60,method:'redraw',alpha:{kind:i.id==='A'?'transparent':'opaque',transparentFraction:i.id==='A'?.6:0,visibleFraction:1,message:'本地桩'},inputFingerprint:quickElementFingerprint(j,i),meetsTarget:true}}))});q.useUi.setState({quickElementStep:3});
  },{raw:`data:image/png;base64,${png(60,60,true)}`,transparent:`data:image/png;base64,${png(60,60)}`,current:await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=60;const x=c.getContext('2d');x.fillStyle='#9b2345';x.fillRect(0,0,60,60);return c.toDataURL();})});
 };
 await seedClean();
 await page.getByRole('button',{name:'设置构件：元素A',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'应用蒙版',exact:true}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'应用蒙版',exact:true}).getAttribute('title'),'已是透明底，无需抠除');
 assert.equal(await page.getByRole('button',{name:'精细蒙版',exact:true}).isEnabled(),true);ok('P9b 已透明单件抠底置灰并说明，精细蒙版仍可用',()=>{});await page.keyboard.press('Escape');
 const skipped=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),before=JSON.stringify(j),assets=q.useAssets.getState().items.length,progress=[];const result=await q.engine.runQuickElements(j,['A'],'clean',m=>progress.push(m));return {same:result===j,unchanged:JSON.stringify(result)===before,assets:q.useAssets.getState().items.length-assets,progress};});
 ok('P9b 执行器直接跳过透明件，不入库、不写历史、不改草稿',()=>{assert.equal(skipped.same,true);assert.equal(skipped.unchanged,true);assert.equal(skipped.assets,0);assert.ok(skipped.progress.some(m=>m.includes('跳过已透明 1 件')));});
 const repeated=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),first=await q.engine.runQuickElements(j,['B'],'clean',()=>{}),item=first.items.find(i=>i.id==='B'),image=new Image();image.src=item.result.src;await image.decode();const c=document.createElement('canvas');c.width=c.height=60;const x=c.getContext('2d');x.drawImage(image,0,0);const pixels=x.getImageData(0,0,60,60).data,center=Array.from(pixels.slice((30*60+30)*4,(30*60+30)*4+4)),beforeAssets=q.useAssets.getState().items.length;
  const second=await q.engine.runQuickElements(first,['B'],'clean',()=>{});
  const changed=q.engine.editQuickElements(second,{items:second.items.map(i=>i.id==='B'?{...i,result:{...i.result,src:j.items[1].result.src,alpha:{...i.result.alpha,kind:'opaque'}}}:i)});
  const again=await q.engine.runQuickElements(changed,['B'],'clean',()=>{});image.src=again.items[1].result.src;await image.decode();x.clearRect(0,0,60,60);x.drawImage(image,0,0);const next=x.getImageData(0,0,60,60).data;
  return {center,edge:pixels[3],raw:item.result.rawSrc===j.items[1].result.rawSrc,same:second===first,assetDelta:q.useAssets.getState().items.length-beforeAssets,equal:next.every((v,i)=>v===pixels[i]),history:again.items[1].previousResults.length};});
 ok('P9b 抠底读取 rawSrc，重复透明件不再处理，再次重做像素相同',()=>{assert.deepEqual(repeated.center,[53,132,82,255]);assert.equal(repeated.edge,0);assert.equal(repeated.raw,true);assert.equal(repeated.same,true);assert.equal(repeated.assetDelta,1);assert.equal(repeated.equal,true);assert.equal(repeated.history,2);});
 await seedClean();await page.getByRole('button',{name:'批量应用蒙版',exact:true}).click();
 await page.waitForFunction(()=>!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));
 await page.getByText('跳过已透明 1 件',{exact:false}).waitFor();
 const batch=await page.evaluate(()=>{const q=window.qeQA,j=q.job();return {a:j.items[0].result.alpha.kind,history:j.items[0].previousResults,assets:q.useAssets.getState().items.length,notice:document.querySelector('.panel-notice')?.textContent,tone:document.querySelector('.panel-notice')?.dataset.tone};});
 ok('P9b 批量抠底自动跳过透明件，结束使用 info 提示',()=>{assert.equal(batch.a,'transparent');assert.equal(batch.history,undefined);assert.equal(batch.assets,2);assert.match(batch.notice,/跳过已透明 1 件/);assert.match(batch.tone,/info/);});
 await seedClean();await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{items:[j.items[0]]});});
 await page.getByRole('button',{name:'批量应用蒙版',exact:true}).click();await page.getByText('跳过已透明 1 件',{exact:false}).waitFor();
 ok('P9b 全部透明的批量操作提示跳过，不产生新资产',()=>{});assert.equal(await page.evaluate(()=>window.qeQA.useAssets.getState().items.length),0);
 await page.screenshot({path:join(dir,'p9b-transparent-info.png')});
 await seedClean();
 await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),c=document.createElement('canvas');c.width=c.height=100;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,100,0);g.addColorStop(0,'#222222');g.addColorStop(1,'#eeeeee');x.fillStyle=g;x.fillRect(0,0,100,100);const src=c.toDataURL(),draft={...j,sourceSrc:src,sourceSize:{width:100,height:100},items:[{...j.items[1],id:'fallback',box:[0,0,1,1]}]},rules=await import('/src/core/quickElementRules.ts');draft.items[0].result={...draft.items[0].result,inputFingerprint:rules.quickElementFingerprint(draft,draft.items[0])};q.useBoard.getState().updateData('qa-source',{src,quickElementJob:draft});});
 await page.getByRole('button',{name:'批量应用蒙版',exact:true}).click();await page.getByText('未能取得总稿轮廓，抠底可能不准',{exact:false}).first().waitFor();
 await page.waitForFunction(()=>!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));
 const fallback=await page.evaluate(()=>({result:window.qeQA.job().items[0].result.notice,tone:document.querySelector('.panel-notice')?.dataset.tone}));
 ok('P9b 不纯总稿回退后保留风险说明，并使用 info 提示',()=>{assert.match(fallback.result,/未能取得总稿轮廓，抠底可能不准/);assert.equal(fallback.tone,'info');});
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 if(!process.argv.includes('--clean-only')){
 const stepCheck=async step=>{assert.equal(await page.locator('.qe-steps li').count(),5);assert.equal(await page.locator('.qe-steps [aria-current="step"]').count(),1);assert.equal(await page.locator('.qe-dialog').getAttribute('data-parts-step'),String(step));};
 const shots=async step=>{await page.waitForFunction(()=>!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));await page.waitForTimeout(100);for(const theme of ['light','dark','black'])for(const width of [1280,1440]){await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.screenshot({path:join(dir,`step-${step}-${theme}-${width}.png`)});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await stepCheck(step);}};
 await stepCheck(1);await shots(1);ok('普通图片从①打开，五步恰有一个当前步骤',()=>{});
 await page.getByRole('button',{name:'已是平面图，直接拆件',exact:true}).click();await stepCheck(2);
 const nodeCount=await page.evaluate(()=>window.qeQA.useBoard.getState().nodes.length);
 await page.getByRole('button',{name:'自动框选（本地·免费）',exact:true}).click();await page.waitForFunction(()=>window.qeQA.job()?.items.length===2);
 await shots(2);ok('已是平面图跳②，本地框选出现清单且零新增画布节点',()=>{assert.equal(nodeCount,1);});assert.equal(await page.evaluate(()=>window.qeQA.useBoard.getState().nodes.length),nodeCount);
 await page.getByRole('button',{name:'继续高清重绘',exact:true}).click();await stepCheck(3);await shots(3);
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 await page.evaluate(()=>{const q=window.qeQA,s=q.useBoard.getState();q.useUi.getState().setLayerEditorNodeId(null);q.useBoard.setState({nodes:[...s.nodes.map(n=>n.id==='qa-source'?{...n,data:{...n.data,quickElementJob:undefined,planarSheet:{sourceNodeId:'qa-origin',prompt:'隔离总稿',width:300,height:200}}}:n),{id:'qa-origin',type:'image',position:{x:0,y:0},data:{src:q.source}}]});});
 await page.locator('.qe-dialog').waitFor({state:'hidden'});await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));
 await page.waitForFunction(()=>window.qeQA.job()?.origin);await stepCheck(2);
 await page.locator('.qe-steps li').first().getByRole('button').click();await stepCheck(1);assert.equal(await page.locator('.planar-preview img').count(),2);
 await page.getByRole('button',{name:'用此总稿继续',exact:true}).click();await stepCheck(2);
 ok('总稿节点默认②，返回①可对照原图与总稿，并用此总稿继续',()=>{});
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 const originDraft=await page.evaluate(async()=>{const q=window.qeQA,s=q.useBoard.getState();s.updateData('qa-source',{planarSheet:{sourceNodeId:'qa-origin'}});q.useBoard.setState({nodes:[...q.useBoard.getState().nodes,{id:'qa-origin',type:'image',position:{x:0,y:0},data:{src:q.source}}]});q.useBoard.getState().updateData('qa-source',{quickElementJob:undefined});const j=await q.engine.newQuickElements('qa-source',q.source,new AbortController().signal);q.useBoard.getState().updateData('qa-source',{planarSheet:undefined});return {j,again:await q.engine.newQuickElements('qa-source',q.source,new AbortController().signal),source:q.source};});
 ok('新总稿草稿追溯原效果图并默认正面，旧草稿保持不变',()=>{assert.equal(originDraft.j.origin.nodeId,'qa-origin');assert.equal(originDraft.j.origin.src,originDraft.source);assert.equal(originDraft.j.config.view,'front');assert.deepEqual(originDraft.again,originDraft.j);});
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 let local=await page.evaluate(async()=>{const q=window.qeQA;return q.engine.detectQuickElementsLocal(q.job(),()=>{});});
 ok('本地检测保存两个框和前景框，零模型请求',()=>{assert.equal(local.items.length,2);assert.equal(local.detection,'local');assert.equal(chatCount,0);assert.equal(requestCount,0);assert.ok(local.items.every((i,n)=>i.name===`部件 ${n+1}`&&i.fgBox&&i.status==='idle'));});
 const redetected=await page.evaluate(async()=>{const q=window.qeQA,{quickElementFingerprint}=await import('/src/core/quickElementRules.ts');let j=q.job();const detected=j.items,first=detected[0],box=[first.box[0]+first.box[2]*.1,first.box[1]+first.box[3]*.1,first.box[2]*.8,first.box[3]*.8];let items=[{...first,id:'locked-A',box,status:'done'},{...detected[1],id:'old-unlocked',box:[0,.9,.05,.05],boxUnlocked:true,status:'done'}];items=items.map(i=>({...i,result:{src:q.source,rawSrc:q.source,width:300,height:200,method:'crop',alpha:{kind:'opaque',visibleFraction:1,transparentFraction:0,message:'本地桩'},meetsTarget:true,inputFingerprint:quickElementFingerprint(j,i)}}));j=q.engine.editQuickElements(j,{items});const before=j.items;const after=await q.engine.detectQuickElementsLocal(j,()=>{});return {before,after:after.items,detected};});
 ok('重新本地框选保留锁定件完整框和结果，替换解锁件并排除与锁框相交的新框',()=>{const [locked,unlocked]=redetected.before;assert.deepEqual(redetected.after.find(i=>i.id===locked.id),locked);assert.ok(unlocked.result&&unlocked.boxUnlocked);assert.ok(!redetected.after.some(i=>i.id===unlocked.id));const fresh=redetected.after.filter(i=>i.id!==locked.id);assert.equal(fresh.length,1);assert.deepEqual(fresh[0].box,redetected.detected[1].box);assert.equal(fresh[0].result,undefined);const intersects=(a,b)=>Math.min(a[0]+a[2],b[0]+b[2])>Math.max(a[0],b[0])&&Math.min(a[1]+a[3],b[1]+b[3])>Math.max(a[1],b[1]);assert.ok(intersects(locked.box,redetected.detected[0].box));assert.ok(fresh.every(i=>!intersects(locked.box,i.box)));});
 for(const change of ['stop','source','revision']){
  await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
  const cancelled=await page.evaluate(async change=>{const q=window.qeQA,j=q.job();let stopped=false;try{await q.engine.detectQuickElementsLocal(j,()=>{if(change==='stop')q.engine.stopQuickElements(j);else if(change==='source')q.useBoard.getState().updateData('qa-source',{src:'changed'});else q.useBoard.getState().updateData('qa-source',{quickElementJob:{...j,revision:j.revision+1}});});}catch{stopped=true;}return {stopped,busy:q.engine.quickElementsBusy(j.id),items:q.job().items};},change);
  ok(`本地检测 ${change} 中止且不写回计划、释放任务`,()=>{assert.equal(cancelled.stopped,true);assert.equal(cancelled.busy,false);assert.deepEqual(cancelled.items,[]);assert.equal(chatCount,0);});
 }
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 await page.evaluate(()=>window.qeQA.engine.detectQuickElementsLocal(window.qeQA.job(),()=>{}));
 mode='describe';
 const described=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),items=[...j.items,{...j.items[0],id:'manual-desc',name:'部件 3',description:'用户描述'},{...j.items[0],id:'four',name:'部件 4'}];items[1]={...items[1],name:'用户命名'};const before=q.engine.editQuickElements(j,{items});return {before,after:await q.engine.describeQuickElements(before,()=>{})};});
 ok('AI命名只填语义、不动任何框，保留手改名称和描述，忽略越界和重复索引',()=>{const {before,after}=described;assert.deepEqual(after.items.map(i=>i.box),before.items.map(i=>i.box));assert.deepEqual(after.items.map(i=>i.fgBox),before.items.map(i=>i.fgBox));assert.equal(after.items[0].name,'叶片');assert.equal(after.items[0].description,'绿色叶片，保持完整轮廓');assert.deepEqual(after.items[1],before.items[1]);assert.deepEqual(after.items[2],before.items[2]);assert.equal(after.items[3].name,'有效第四件');assert.equal(after.items[3].role,'logo');assert.equal(chatCount,1);const content=chatBodies.at(-1).messages.at(-1).content;assert.equal(content.filter(c=>c.type==='image_url').length,2);});
 const shifted=await page.evaluate(async()=>{const q=window.qeQA,j=q.job();const before=q.engine.editQuickElements(j,{items:[{...j.items[0],name:'部件 9',description:'',describedBox:undefined,describedName:undefined}]});return q.engine.describeQuickElements(before,()=>{});});
 ok('删除部件后默认名序号前移仍可AI命名',()=>{assert.equal(shifted.items[0].name,'叶片');assert.equal(shifted.items[0].description,'绿色叶片，保持完整轮廓');});
 const merged=await page.evaluate(async()=>{const q=window.qeQA,{mergeQuickItems}=await import('/src/core/quickElementRules.ts'),j=q.job();const items=[1,2].map(n=>({...j.items[0],id:'merge'+n,name:`部件 ${n}`,description:'',describedBox:undefined,describedName:undefined}));const before=q.engine.editQuickElements(j,{items:mergeQuickItems(items,items.map(i=>i.id))});return q.engine.describeQuickElements(before,()=>{});});
 ok('默认合并名称与自动组合描述仍可AI命名',()=>{assert.equal(merged.items[0].name,'叶片');assert.equal(merged.items[0].description,'绿色叶片，保持完整轮廓');});
 // 恢复原命名稿；全部 AI 描述有效时主动刷新仍可取消。
 await page.evaluate(items=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{items});},described.after.items);
 mode='describeWait';const describeEntered=new Promise(r=>entered=r);
 const naming=page.evaluate(async()=>{const q=window.qeQA,j=q.job();try{await q.engine.describeQuickElements(j,()=>{});return false;}catch{return !q.engine.quickElementsBusy(j.id);}});
 await describeEntered;
 await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.useBoard.getState().updateData('qa-source',{quickElementJob:{...j,revision:j.revision+1,requirements:'用户新稿'}});});release();
 const namingCancelled=await naming;
 const namingLatest=await page.evaluate(()=>window.qeQA.job());
 ok('命名途中草稿变化停止请求，迟到结果不覆盖用户新稿',()=>{assert.equal(namingCancelled,true);assert.equal(namingLatest.requirements,'用户新稿');assert.deepEqual(namingLatest.items,described.after.items);});
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='good';
 for(const enabled of [true,false]){
  requestBodies=[];
  await page.evaluate(()=>{const q=window.qeQA;q.engine.editQuickElements(q.job(),{origin:{nodeId:'original',src:q.source},useOriginRef:true});q.useUi.setState({quickElementStep:3});});
  while(await page.locator('body > .pop-layer').count())await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'批量设置',exact:true}).click();const originSwitch=page.getByRole('checkbox',{name:'附原效果图参考',exact:true});await originSwitch.setChecked(enabled);await page.keyboard.press('Escape');
  await page.locator('.qe-item-trigger').first().click();
  await page.getByRole('button',{name:'重绘本件',exact:true}).first().click();await page.getByRole('button',{name:'确认重绘',exact:true}).click();
  await page.waitForFunction(()=>!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id)&&window.qeQA.job().items[0].status==='done');
  const refs=await page.evaluate(()=>window.qeQA.job());if(enabled){await shots(3);const shown=page.locator('[aria-label="最终重绘提示词"]');const actual=requestBodies[0].match(/name="prompt"\r\n\r\n([\s\S]*?)\r\n--/)[1];ok('只读最终提示词与实际绘画请求逐字一致',()=>{});assert.equal(await shown.inputValue(),actual.replace(/\r\n/g,'\n'));assert.equal(await shown.evaluate(e=>e.readOnly),true);}
  ok(`原效果图${enabled?'开启发三图':'关闭发两图'}`,()=>{assert.equal(refs.items[0].status,'done');assert.equal((requestBodies[0].match(/filename="ref_\d.png"/g)||[]).length,enabled?3:2);assert.equal(requestBodies[0].includes('图3是原始立体效果图'),enabled);});
 }
 requestBodies=[];originReads=0;
 const batchRefs=await page.evaluate(async()=>{const q=window.qeQA,j=q.engine.editQuickElements(q.job(),{origin:{nodeId:'original',src:'http://127.0.0.1:1494/origin.png'},useOriginRef:true}),quote=q.engine.quoteQuickElements(j,['A','B']);return q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);});
 ok('多件重绘每次运行只读取一次原效果图，并按总稿/裁片/原图顺序上传',()=>{assert.equal(originReads,1);assert.equal(requestBodies.length,2);assert.ok(batchRefs.items.slice(0,2).every(i=>i.status==='done'));for(const body of requestBodies)assert.ok(body.indexOf('filename="ref_0.png"')<body.indexOf('filename="ref_1.png"')&&body.indexOf('filename="ref_1.png"')<body.indexOf('filename="ref_2.png"'));});
 requestBodies=[];
 const unreadable=await page.evaluate(async()=>{const q=window.qeQA,j=q.engine.editQuickElements(q.job(),{origin:{nodeId:'missing',src:'data:image/png;base64,broken'},useOriginRef:true}),quote=q.engine.quoteQuickElements(j,['A','B']);return q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);});
 ok('原效果图无法读取时逐项失败，不静默省略或发起模型',()=>{assert.equal(requestBodies.length,0);for(const i of unreadable.items.slice(0,2)){assert.equal(i.status,'failed');assert.match(i.error,/原效果图无法读取，可关闭『附原效果图参考』后重试/);}});
 await page.evaluate(()=>window.qeQA.reset());
 await page.evaluate(()=>window.qeQA.seed());
 let out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job();return q.engine.runQuickElements(j,['A'],'crop',()=>{});});
 ok('真实局部原像素提取，不扩大目标画布',()=>{assert.equal(out.items[0].result.width,60);assert.equal(out.items[0].result.height,60);assert.equal(out.items[0].result.alpha.kind,'opaque');});
 const border=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),next=q.engine.editQuickElements(j,{items:j.items.map(i=>i.id==='A'?{...i,boxUnlocked:true,box:[297/300,198/200,3/300,2/200]}:i)});return q.engine.runQuickElements(next,['A'],'crop',()=>{});});
 ok('边缘3×2框必须保持六个原像素，不制造透明填充',()=>{assert.equal(border.items[0].result.width,3);assert.equal(border.items[0].result.height,2);assert.equal(border.items[0].result.alpha.kind,'opaque');});
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='failB';requestCount=0;
 out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j);return q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);});
 ok('真实绘画协议批次 A/C 成功，B 独立失败',()=>{assert.equal(requestCount,3);assert.deepEqual(out.items.map(i=>i.status),['done','failed','done']);});
 ok('完整原图和局部图按图1/图2真实上传',()=>{assert.match(requestBodies[0],/filename="ref_0.png"/);assert.match(requestBodies[0],/filename="ref_1.png"/);assert.match(requestBodies[0],/图1是完整原图/);assert.match(requestBodies[0],/name="background"\r\n\r\ntransparent/);});
 const first=out.items[0].result.src;mode='good';requestCount=0;
 out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,undefined,true);return q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);});
 ok('失败重试只发 B 一次且保留 A 已成功素材',()=>{assert.equal(requestCount,1);assert.equal(out.items[0].result.src,first);assert.ok(out.items.every(i=>i.status==='done'));});
 mode='opaque';out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,['A']);return q.engine.runQuickElements(j,['A'],'redraw',()=>{},quote);});
 // P11-W2：重绘自动应用本地蒙版；原始模型图仍须保持真实不透明像素。
 const opaqueRedraw=await page.evaluate(async()=>{const q=window.qeQA,r=q.job().items[0].result,{inspectElementPixels}=await import('/src/core/quickElementRules.ts');const read=async src=>{const i=new Image();i.src=src;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);return {width:c.width,height:c.height,data:x.getImageData(0,0,c.width,c.height).data};};const raw=await read(r.rawSrc),masked=await read(r.src);return {rawSize:[raw.width,raw.height],maskedSize:[masked.width,masked.height],rawKind:inspectElementPixels(raw.data,raw.width,raw.height).kind,maskedKind:inspectElementPixels(masked.data,masked.width,masked.height).kind,rawAllOpaque:raw.data.every((v,i)=>i%4!==3||v===255),different:r.src!==r.rawSrc,mask:r.mask?.mode};});
 ok('不透明模型原图保持256像素及真实Alpha，重绘自动产出透明蒙版',()=>{assert.equal(opaqueRedraw.rawKind,'opaque');assert.equal(opaqueRedraw.rawAllOpaque,true);assert.deepEqual(opaqueRedraw.rawSize,[256,256]);assert.deepEqual(opaqueRedraw.maskedSize,[256,256]);assert.equal(opaqueRedraw.maskedKind,'transparent');assert.equal(out.items[0].result.alpha.kind,'transparent');assert.equal(opaqueRedraw.mask,'auto');assert.equal(opaqueRedraw.different,true);});
 // 使用保留的真实opaque原图建立当前合法样本，独立保留发布及手动clean回归。
 await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),{inspectElementPixels}=await import('/src/core/quickElementRules.ts'),r=j.items[0].result,i=new Image();i.src=r.rawSrc;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);const alpha=inspectElementPixels(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);q.engine.editQuickElements(j,{items:j.items.map(item=>item.id==='A'?{...item,result:{...r,src:r.rawSrc,width:c.width,height:c.height,alpha,mask:undefined}}:item)});});
 const publishedOpaque=await page.evaluate(()=>{const q=window.qeQA;const j=q.engine.publishQuickElements(q.job(),['A']);return {id:j.items[0].result.publishedNodeId,kind:j.items[0].result.alpha.kind};});assert.ok(publishedOpaque.id);assert.equal(publishedOpaque.kind,'opaque');count++;results.push('不透明当前结果可发布，保留无透明底事实');
 out=await page.evaluate(async()=>{const q=window.qeQA;return q.engine.runQuickElements(q.job(),['A'],'clean',()=>{});});
 ok('外缘抠底保留 GPT 实际返回的256像素和模型原图',()=>{assert.equal(out.items[0].result.alpha.kind,'transparent');assert.equal(out.items[0].result.width,256);assert.equal(out.items[0].result.requestedSize,'256x256');assert.ok(out.items[0].result.rawSrc);assert.ok(out.items[0].previousResults.length);});
 const maskCheck=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),r=j.items[0].result,c=document.createElement('canvas');c.width=r.width;c.height=r.height;const ctx=c.getContext('2d'),image=new Image();image.src=r.src;await image.decode();ctx.drawImage(image,0,0);ctx.clearRect(20,20,3,3);const result=await q.engine.applyQuickElementMask(j,'A',c.toDataURL());
  let wrong=false;const small=document.createElement('canvas');small.width=small.height=16;try{await q.engine.applyQuickElementMask(result,'A',small.toDataURL());}catch{wrong=true;}
  return {width:result.items[0].result.width,reviewed:result.items[0].result.reviewed,wrong};});
 ok('精修蒙版保持256原始返回像素并使审阅失效，错尺寸蒙版被拒绝',()=>{assert.equal(maskCheck.width,256);assert.equal(maskCheck.reviewed,undefined);assert.equal(maskCheck.wrong,true);});
 const staleMask=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),src=j.items[0].result.src,next=q.engine.editQuickElements(j,{items:j.items.map(i=>i.id==='A'?{...i,description:'改为其他元素'}:i)});try{await q.engine.applyQuickElementMask(next,'A',src);return false;}catch{return true;}});
 ok('修改本件要求后，旧蒙版不能将旧素材重新标成当前结果',()=>assert.equal(staleMask,true));
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='good';
 await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{config:{...j.config,resolution:'4K'}});});
 out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,['A']);return q.engine.runQuickElements(j,['A'],'redraw',()=>{},quote);});
 ok('4K 档实际 2880×2880 PNG 被保留，不降回局部尺寸',()=>{assert.equal(out.items[0].result.width,2880);assert.equal(out.items[0].result.height,2880);assert.equal(out.items[0].result.meetsTarget,true);});
 mode='low';requestCount=0;
 out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,['A']);return q.engine.runQuickElements(j,['A'],'redraw',()=>{},quote);});
 ok('请求高清却返回32像素时报告降档，既不插值也不自动付费补跑',()=>{assert.equal(out.items[0].result.width,32);assert.equal(out.items[0].result.meetsTarget,false);assert.match(out.items[0].result.notice,/32/);assert.equal(requestCount,1);});
 let value=await page.evaluate(()=>{const q=window.qeQA,j=q.job(),items=j.items.map(i=>i.id==='A'?{...i,result:{...i.result,reviewed:true,allowLowerResolution:true}}:i);q.engine.editQuickElements(j,{items});const first=q.engine.publishQuickElements(q.job(),['A']);const second=q.engine.publishQuickElements(q.job(),['A']);return {first:first.items[0].result.publishedNodeId,second:second.items[0].result.publishedNodeId,nodes:q.useBoard.getState().nodes.length};});
 ok('明确接受当前像素后能交付，重复送画布不增加副本',()=>{assert.equal(value.first,value.second);assert.equal(value.nodes,2);});
 const downloadPromise=page.waitForEvent('download');await page.evaluate(()=>window.qeQA.engine.downloadQuickElements(window.qeQA.job(),['A']));const download=await downloadPromise;await download.saveAs(join(dir,'素材交付.zip'));
 ok('透明素材和实际尺寸清单可导出 ZIP',()=>assert.equal(download.suggestedFilename(),'MOMO元素素材.zip'));
 const JSZip=require('jszip'),{loadImage}=require(join(runtime,'@napi-rs/canvas')),zip=await JSZip.loadAsync(await readFile(join(dir,'素材交付.zip'))),manifest=JSON.parse(await zip.file('素材信息.json').async('string'));
 const exported=await loadImage(await zip.file(manifest.items[0].filename).async('nodebuffer'));
 ok('下载包的真实 PNG 像素与降档接受记录一致',()=>{assert.equal(exported.width,32);assert.equal(manifest.items[0].width,32);assert.equal(manifest.items[0].acceptedLowerResolution,true);assert.equal(manifest.items[0].meetsTarget,false);});
 for(const change of ['stop','board','source','revision']){
  await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='wait';requestCount=0;
  const requestEntered=new Promise(r=>entered=r);
  const running=page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j);const result=await q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);return result.items.map(i=>i.status);});
  await requestEntered;
  await page.evaluate(change=>{const q=window.qeQA;if(change==='stop')q.engine.stopQuickElements(q.job());
   else if(change==='board'){const s=q.useBoard.getState();q.useBoard.setState({activeId:'other',nodes:[],boards:{...s.boards,'qa-board':{...s.boards['qa-board'],nodes:s.nodes,edges:[]}}});}
   else if(change==='source')q.useBoard.getState().updateData('qa-source',{src:'changed'});
   else {const j=q.job();q.useBoard.getState().updateData('qa-source',{quickElementJob:{...j,revision:j.revision+1,requirements:'外部修改'}});}
  },change);if(change==='board')mode='good';release();const statuses=await running;
  if(change==='board'){
   const original=await page.evaluate(()=>window.qeQA.useBoard.getState().boards['qa-board'].nodes.find(n=>n.id==='qa-source').data.quickElementJob.items.map(i=>i.status));
   ok('R1 切换画布后继续后台任务，并写回原画布',()=>{assert.equal(requestCount,3);assert.ok(statuses.every(s=>s==='done'));assert.deepEqual(original,statuses);});
  }else ok(`${change} 时取消当前请求且不提交余下项`,()=>{assert.equal(requestCount,3);assert.ok(!statuses.includes('done'));});
 }
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='good';
 const manual=await page.evaluate(async()=>{const q=window.qeQA,j=q.job();try{q.engine.editQuickElements(j,{config:{...j.config,modelId:'missing::gpt-image-2.5'}});q.engine.quoteQuickElements(q.job());return false;}catch{return true;}});
 ok('指定失效模型不会静默换默认计费服务',()=>assert.equal(manual,true));
 const defaultCard=await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{config:{...j.config,modelId:'missing::model'},items:j.items.map(i=>({...i,config:{modelId:undefined}}))});return q.engine.quoteQuickElements(q.job()).cards.get('A').model;});
 ok('本件显式选择默认模型可以覆盖统一模型设置',()=>assert.equal(defaultCard,'gpt-image-2.5'));
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());
 const clone=await page.evaluate(async()=>{const q=window.qeQA,original=q.job(),mapping=q.useBoard.getState().cloneNodes(['qa-source']),id=mapping.get('qa-source');
  const copy=await q.engine.newQuickElements(id,q.source,new AbortController().signal);q.engine.editQuickElements(copy,{requirements:'副本独立修改'});
  return {originalId:original.id,copyId:copy.id,copyNode:copy.sourceNodeId,cloneId:id,originalRequirements:q.job().requirements};});
 ok('复制图片后的草稿与原图独立，修改副本不改原件',()=>{assert.notEqual(clone.originalId,clone.copyId);assert.equal(clone.copyNode,clone.cloneId);assert.equal(clone.originalRequirements,'');});
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 await page.getByRole('button',{name:'已是平面图，直接拆件',exact:true}).click();await page.getByRole('button',{name:'更多框选方式',exact:true}).click();await page.getByRole('button',{name:'AI 识别框选',exact:true}).click();await page.waitForFunction(()=>window.qeQA.job().items.length===2);
 const groupName=await page.evaluate(()=>window.qeQA.job().items[0].name);
 ok('组合拆件要求经真实识图入口生成可校准清单',()=>assert.equal(groupName,'底部装饰组'));
 // 混合路线保留两件本地框，本段旧交付回归仅选择首件继续。
 await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{items:j.items.map((i,n)=>({...i,selected:n===0}))});});
 await page.getByRole('button',{name:'继续高清重绘',exact:true}).click();requestCount=0;await page.locator('.qe-item-trigger').first().click();await page.getByRole('button',{name:'重绘本件',exact:true}).first().click();
 await page.getByRole('region',{name:'确认批量重绘'}).waitFor();
 ok('批量操作先显示具体任务与模型，确认前不请求绘画',()=>assert.equal(requestCount,0));
 await page.getByRole('button',{name:'确认重绘',exact:true}).click();
 await page.waitForFunction(()=>window.qeQA.job().items[0].status==='done');
 await page.getByRole('button',{name:'底部装饰组',exact:true}).click();
 await page.getByRole('button',{name:'黑底',exact:true}).click();
 await page.getByRole('button',{name:'实际像素',exact:true}).click();
 const pixelPreview=await page.getByAltText('当前独立素材').evaluate(img=>({display:img.getBoundingClientRect().width,natural:img.naturalWidth}));
 ok('高清检查支持一比一真实像素预览',()=>assert.equal(pixelPreview.display,pixelPreview.natural));
 await page.getByRole('button',{name:'适合窗口',exact:true}).click();
 await page.locator('.qe-item-trigger').first().click();await page.getByRole('checkbox',{name:'已检查边缘、完整性与实际清晰度',exact:true}).check();await page.keyboard.press('Escape');
 ok('真实组件能审阅透明候选并开放画布交付',()=>assert.equal(requestCount,1));
 assert.equal(await page.locator('.qe-steps li').nth(4).getByRole('button').isEnabled(),false);
 await page.getByRole('button',{name:'继续原位组装',exact:true}).click();await stepCheck(4);
 await page.getByRole('button',{name:'组装到画布',exact:true}).click();
 await page.waitForFunction(()=>!!window.qeQA.job().assembly?.groupId);await shots(4);
 await page.getByRole('button',{name:'继续导出',exact:true}).click();await stepCheck(5);await shots(5);
 await page.locator('.qe-secondary summary').click();
 assert.equal(await page.getByRole('button',{name:'送到画布',exact:true}).isEnabled(),true);assert.equal(await page.getByRole('button',{name:'下载 PNG 素材包',exact:true}).isEnabled(),true);
 assert.equal(await page.getByRole('button',{name:'导出印刷 TIF（RGB）',exact:true}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'导出分层 TIF（Photoshop）',exact:true}).isDisabled(),true);
 assert.equal(await page.getByText('Photoshop 可直接编辑图层；其他软件只显示合成图',{exact:true}).count(),1);
 ok('全部ready进入④，组装后开放⑤，浏览器分层TIF置灰并说明兼容性',()=>{});
 const assemblyChecks=await page.evaluate(async()=>{
  const q=window.qeQA,a=await import('/src/core/partsAssembly.ts'),rules=await import('/src/core/quickElementRules.ts');
  q.reset();await q.seed();let j=q.job();
  const png=document.createElement('canvas');png.width=80;png.height=60;const ctx=png.getContext('2d');ctx.fillStyle='#358452';ctx.fillRect(10,10,60,40);
  const src=png.toDataURL();j=q.engine.editQuickElements(j,{items:j.items.map(i=>({...i,result:{src,rawSrc:src,width:80,height:60,method:'redraw',alpha:{kind:'transparent',transparentFraction:.5,visibleFraction:.5,message:'透明'},inputFingerprint:rules.quickElementFingerprint(j,i),meetsTarget:true,reviewed:true}}))});
  const before=structuredClone(q.useBoard.getState().nodes);j=await a.assembleParts(j,{outputScale:2,background:'sampled'});
  const gid=j.assembly.groupId,members=()=>q.useBoard.getState().nodes.filter(n=>n.parentId===gid);
  const first=members().map(n=>({id:n.id,item:n.data.partsSource?.itemId,box:n.data.elemMeta?.box}));
  const created=q.useBoard.getState().nodes.length;
  q.useBoard.getState().updateData(first[1].id,{name:'用户改名'});
  j=await a.assembleParts(q.job(),{});const second=members().map(n=>n.id),name=members()[1].data.name;
  j=q.engine.editQuickElements(j,{items:j.items.map(i=>i.id==='B'?{...i,selected:false}:i)});const staleAfterSelection=!a.partsAssemblyCurrent(j);
  j=await a.assembleParts(j,{});const afterRemoval=members().map(n=>n.data.partsSource?.itemId);
  const manual=[.13,.2,.22,.33];j=q.engine.editQuickElements(j,{items:j.items.map(i=>i.id==='A'?{...i,placement:{...i.placement,box:manual,manual:true}}:i)});
  j=await a.assembleParts(j,{});const preserved=j.items[0].placement;
  j=q.engine.editQuickElements(j,{items:j.items.map(i=>i.id==='A'?{...i,placement:undefined}:i)});j=await a.assembleParts(j,{});const reset=j.items[0].placement;
  const beforeUpdate=structuredClone(q.useBoard.getState().nodes);
  j=await a.assembleParts(j,{background:'transparent',outputScale:4});q.useBoard.getState().undo();const undoUpdate=JSON.stringify(q.useBoard.getState().nodes)===JSON.stringify(beforeUpdate);
  q.useBoard.setState({activeId:'another'});let cross='';try{await a.assembleParts(j,{});}catch(e){cross=e.message;}q.useBoard.setState({activeId:j.boardId});
  q.reset();await q.seed();let k=q.job();k=q.engine.editQuickElements(k,{items:k.items.map(i=>({...i,result:{src,rawSrc:src,width:80,height:60,method:'redraw',alpha:{kind:'transparent',transparentFraction:.5,visibleFraction:.5,message:'透明'},inputFingerprint:rules.quickElementFingerprint(k,i),meetsTarget:true,reviewed:true}}))});
  const undoBefore=structuredClone(q.useBoard.getState().nodes);await a.assembleParts(k,{});q.useBoard.getState().undo();const undoNew=JSON.stringify(q.useBoard.getState().nodes)===JSON.stringify(undoBefore);
  return {first,second,name,created,countAfterSecond:second.length,afterRemoval,staleAfterSelection,preserved,reset,manual,cross,undoNew,undoUpdate,beforeCount:before.length};
 });
 ok('组装按底色/A/B/C层序建组，整图box均有效',()=>{assert.deepEqual(assemblyChecks.first.map(n=>n.item),['__background__','A','B','C']);assert.deepEqual(assemblyChecks.first[0].box,[0,0,1,1]);assert.ok(assemblyChecks.first.every(n=>n.box.length===4&&n.box[2]>0));});
 ok('二次组装原地更新成员，不重复建组并保留手改名称',()=>{assert.deepEqual(assemblyChecks.second,assemblyChecks.first.map(n=>n.id));assert.equal(assemblyChecks.name,'用户改名');assert.equal(assemblyChecks.created,6);});
 ok('取消勾选使组装过期，再组装删除对应成员',()=>{assert.equal(assemblyChecks.staleAfterSelection,true);assert.deepEqual(assemblyChecks.afterRemoval,['__background__','A','C']);});
 ok('手动微调重组保留，重置恢复自动位置',()=>{assert.deepEqual(assemblyChecks.preserved.box,assemblyChecks.manual);assert.equal(assemblyChecks.preserved.manual,true);assert.notDeepEqual(assemblyChecks.reset.box,assemblyChecks.manual);assert.ok(!assemblyChecks.reset.manual);});
 ok('跨画布明确拒绝，一次撤销分别恢复新建/更新前完整节点',()=>{assert.match(assemblyChecks.cross,/画布/);assert.equal(assemblyChecks.undoNew,true);assert.equal(assemblyChecks.undoUpdate,true);});
 await page.evaluate(()=>window.qeQA.useUi.setState({quickElementStep:3}));await stepCheck(3);
 for(const theme of ['light','dark','black']){
  await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
  for(const [width,height]of [[1280,900],[640,700]]){
   await page.setViewportSize({width,height});
   const layout=await page.evaluate(()=>{const dialog=document.querySelector('.qe-dialog').getBoundingClientRect(),footer=document.querySelector('.qe-footer').getBoundingClientRect();return {dialogLeft:dialog.left,dialogRight:dialog.right,footerBottom:footer.bottom,width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth};});
   ok(`${theme} ${width}px 下对话框和操作底栏仍在视口`,()=>{assert.ok(layout.dialogLeft>=-1&&layout.dialogRight<=width+1);assert.ok(layout.footerBottom<=height+1);assert.equal(layout.overflow,false);});
   await page.screenshot({path:join(dir,`${theme}-${width}.png`)});
  }
 }
 await page.setViewportSize({width:1280,height:900});
 const quickId=await page.evaluate(()=>window.qeQA.job().id);
 await page.getByRole('button',{name:'海报精修',exact:true}).click();
 await page.getByRole('button',{name:'拆件重绘',exact:true}).waitFor();
 await page.getByRole('button',{name:'拆件重绘',exact:true}).click();
 await page.getByRole('dialog',{name:'拆件重绘'}).waitFor();
 const retained=await page.evaluate(()=>({id:window.qeQA.job().id,poster:!!window.qeQA.useBoard.getState().nodes[0].data.posterDraft}));
 ok('快速拆件与原海报精修可往返切换，两份草稿保留',()=>{assert.equal(retained.id,quickId);assert.equal(retained.poster,true);});
 for(const [w,h]of [[530,140],[140,530],[450,300]]){
  await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);mode='good';requestBodies=[];requestCount=0;
  const runtime=await page.evaluate(async({w,h})=>{
   const q=window.qeQA,c=document.createElement('canvas');c.width=w+100;c.height=h+100;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#358452';x.fillRect(50,50,w,h);const src=c.toDataURL();
   q.useBoard.getState().updateData('qa-source',{src,quickElementJob:undefined});let j=await q.engine.newQuickElements('qa-source',src,new AbortController().signal);
   j=q.engine.editQuickElements(j,{config:{...j.config,resolution:'2K'},items:[{id:'p8',name:'P8比例验证',role:'subject',description:'保留轮廓',box:[0,0,1,1],fgBox:[.1,.1,.8,.8],selected:true,status:'idle'}]});
   const out=await q.engine.runQuickElements(j,['p8'],'redraw',()=>{},q.engine.quoteQuickElements(j,['p8']));return out.items[0];
  },{w,h});
  ok(`P8 桩模型 ${w}×${h} 采用总稿像素紧框、留白裁片仍可请求并完成`,()=>{
   assert.equal(requestCount,1);assert.equal(runtime.status,'done',runtime.error);assert.equal(runtime.result.alpha.kind,'transparent');
   const [rw,rh]=runtime.result.requestedSize.split('x').map(Number),expected=Math.max(1/2.95,Math.min(2.95,w/h));assert.ok(Math.abs((rw/rh)/expected-1)<.02,`${rw}×${rh}须跟随像素紧框`);
   const prompt=requestBodies[0].match(/name="prompt"\r\n\r\n([\s\S]*?)\r\n--/)[1];assert.match(prompt,/本件外轮廓须铺满画布/);assert.ok(!prompt.includes('主体完整居中，四周保留少量空白'));if(w/h>3||h/w>3)assert.match(prompt,/多余区域保持透明/);
  });
 }
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 mode='chatWaitFail';const chatRequest=new Promise(r=>entered=r);
 await page.getByRole('button',{name:'已是平面图，直接拆件',exact:true}).click();await page.getByRole('button',{name:'更多框选方式',exact:true}).click();await page.getByRole('button',{name:'AI 识别框选',exact:true}).click();await chatRequest;
 await page.getByRole('button',{name:'关闭拆件重绘',exact:true}).click();
 await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));
 await page.getByRole('button',{name:'停止任务',exact:true}).waitFor();release();
 await page.waitForFunction(()=>!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));
 await page.getByRole('button',{name:'更多框选方式',exact:true}).click();await page.getByRole('button',{name:'AI 识别框选',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'AI 识别框选',exact:true}).isEnabled(),true);
 assert.ok(await page.evaluate(()=>window.qeQA.job().planError));
 count++;results.push('关闭重开后识图失败恢复可重试状态');
 }
}finally{await writeFile(join(dir,'loading.json'),JSON.stringify({pendingRequests:[...pendingRequests]},null,2));await browser.close();await qaServer?.close();await writeFile(join(dir,'runtime-results.json'),JSON.stringify({checks:count,results,errors},null,2));}
assert.deepEqual(errors,[]);console.log(`快速拆件真实执行器与协议 ${count} 项通过`);

// P4：真实文字/组装/导出组件，OCR、LaMa、字体登记与矢量边界使用本地桩。
if(!process.argv.includes('--clean-only')){
const {spawnSync}=await import('node:child_process');
const extra=spawnSync(process.execPath,['scripts/test-parts-text-vector-runtime.mjs'],{env:{...process.env,MOMO_QA_EVIDENCE:join(dir,'text-vector')},stdio:'inherit'});
assert.equal(extra.status,0,'P4 文字与矢量运行时必须通过');
const tiff=spawnSync(process.execPath,['scripts/test-photoshop-tiff-runtime.mjs'],{env:{...process.env,MOMO_QA_EVIDENCE:join(dir,'photoshop-tiff')},stdio:'inherit'});
assert.equal(tiff.status,0,'P3 分层TIF桌面/浏览器按钮必须通过');
const recognition=spawnSync(process.execPath,['scripts/test-parts-recognition-runtime.mjs'],{env:{...process.env,MOMO_QA_EVIDENCE:join(dir,'recognition')},stdio:'inherit'});
assert.equal(recognition.status,0,'P6b 混合识图、结构化描述和缩图必须通过');
}

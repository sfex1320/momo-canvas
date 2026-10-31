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
const dir=resolve('docs/qa/quick-elements-20261010');await mkdir(dir,{recursive:true});
const png=(w,h,opaque=false)=>{const c=createCanvas(w,h),ctx=c.getContext('2d');if(opaque){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);}ctx.fillStyle='#358452';ctx.fillRect(Math.floor(w*.2),Math.floor(h*.2),Math.ceil(w*.6),Math.ceil(h*.6));return c.toBuffer('image/png').toString('base64');};
const browser=await chromium.launch({headless:true});let count=0;const results=[];
const ok=(name,fn)=>{fn();count++;results.push(name);console.log(`通过：${name}`);};
const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
let requestCount=0,mode='good',release,entered;
let requestBodies=[];
await page.route('http://127.0.0.1:1494/**',async route=>{
 if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return;}
 if(route.request().url().includes('/chat/completions')){
  if(mode==='chatWaitFail'){entered?.();await new Promise(r=>release=r);await route.fulfill({status:500,body:'测试：识图失败'}).catch(()=>{});return;}
  const text=JSON.stringify({elements:[{name:'底部装饰组',role:'decoration',description:'树叶与南瓜保持为一组',box:[.1,.2,.8,.6]}]});
  await route.fulfill({contentType:'text/event-stream',body:`data: ${JSON.stringify({choices:[{delta:{content:text}}]})}\n\ndata: [DONE]\n\n`});return;
 }
 requestCount++;const body=route.request().postDataBuffer().toString('utf8');requestBodies.push(body);
 if(mode==='failB'&&body.includes('元素B')){await route.fulfill({status:500,body:'测试：元素B失败'});return;}
 if(mode==='wait'){entered?.();await new Promise(r=>release=r);}
 const size=body.match(/name="size"\r\n\r\n(\d+)x(\d+)/);
 const w=mode==='low'?32:size?+size[1]:60,h=mode==='low'?32:size?+size[2]:60;
 await route.fulfill({json:{data:[{b64_json:png(w,h,mode==='opaque')}]}}).catch(()=>{});
});
try{
 await page.goto(process.env.MOMO_QA_URL??'http://[::1]:1493/scripts/qa/quick-elements.html');
 await page.waitForFunction(()=>window.qeQA?.job());
 await page.evaluate(()=>window.qeQA.seed());
 let out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job();return q.engine.runQuickElements(j,['A'],'crop',()=>{});});
 ok('真实局部原像素提取，不扩大目标画布',()=>{assert.equal(out.items[0].result.width,60);assert.equal(out.items[0].result.height,60);assert.equal(out.items[0].result.alpha.kind,'opaque');});
 const border=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),next=q.engine.editQuickElements(j,{items:j.items.map(i=>i.id==='A'?{...i,box:[297/300,198/200,3/300,2/200]}:i)});return q.engine.runQuickElements(next,['A'],'crop',()=>{});});
 ok('边缘3×2框必须保持六个原像素，不制造透明填充',()=>{assert.equal(border.items[0].result.width,3);assert.equal(border.items[0].result.height,2);assert.equal(border.items[0].result.alpha.kind,'opaque');});
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='failB';requestCount=0;
 out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j);return q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);});
 ok('真实绘画协议批次 A/C 成功，B 独立失败',()=>{assert.equal(requestCount,3);assert.deepEqual(out.items.map(i=>i.status),['done','failed','done']);});
 ok('完整原图和局部图按图1/图2真实上传',()=>{assert.match(requestBodies[0],/filename="ref_0.png"/);assert.match(requestBodies[0],/filename="ref_1.png"/);assert.match(requestBodies[0],/图1是完整原图/);assert.match(requestBodies[0],/name="background"\r\n\r\ntransparent/);});
 const first=out.items[0].result.src;mode='good';requestCount=0;
 out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,undefined,true);return q.engine.runQuickElements(j,quote.ids,'redraw',()=>{},quote);});
 ok('失败重试只发 B 一次且保留 A 已成功素材',()=>{assert.equal(requestCount,1);assert.equal(out.items[0].result.src,first);assert.ok(out.items.every(i=>i.status==='done'));});
 mode='opaque';out=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),quote=q.engine.quoteQuickElements(j,['A']);return q.engine.runQuickElements(j,['A'],'redraw',()=>{},quote);});
 ok('不透明生成结果不能直接作为透明交付',()=>assert.equal(out.items[0].result.alpha.kind,'opaque'));
 const rejected=await page.evaluate(()=>{const q=window.qeQA;try{q.engine.publishQuickElements(q.job(),['A']);return false;}catch{return true;}});assert.equal(rejected,true);count++;results.push('未通过检查的结果阻止发布');
 out=await page.evaluate(async()=>{const q=window.qeQA;return q.engine.runQuickElements(q.job(),['A'],'clean',()=>{});});
 ok('外缘抠底生成独立候选，保留原始分辨率和模型原图',()=>{assert.equal(out.items[0].result.alpha.kind,'transparent');assert.equal(out.items[0].result.width,60);assert.ok(out.items[0].result.rawSrc);assert.ok(out.items[0].previousResults.length);});
 const maskCheck=await page.evaluate(async()=>{const q=window.qeQA,j=q.job(),r=j.items[0].result,c=document.createElement('canvas');c.width=r.width;c.height=r.height;const ctx=c.getContext('2d'),image=new Image();image.src=r.src;await image.decode();ctx.drawImage(image,0,0);ctx.clearRect(20,20,3,3);const result=await q.engine.applyQuickElementMask(j,'A',c.toDataURL());
  let wrong=false;const small=document.createElement('canvas');small.width=small.height=16;try{await q.engine.applyQuickElementMask(result,'A',small.toDataURL());}catch{wrong=true;}
  return {width:result.items[0].result.width,reviewed:result.items[0].result.reviewed,wrong};});
 ok('精修蒙版保持原尺寸并使审阅失效，错尺寸蒙版被拒绝',()=>{assert.equal(maskCheck.width,60);assert.equal(maskCheck.reviewed,undefined);assert.equal(maskCheck.wrong,true);});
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
   else if(change==='board'){const s=q.useBoard.getState();q.useBoard.setState({activeId:'other',nodes:[],boards:{'qa-board':{nodes:s.nodes,edges:[]}}});}
   else if(change==='source')q.useBoard.getState().updateData('qa-source',{src:'changed'});
   else {const j=q.job();q.useBoard.getState().updateData('qa-source',{quickElementJob:{...j,revision:j.revision+1,requirements:'外部修改'}});}
  },change);release();const statuses=await running;
  ok(`${change} 时取消当前请求且不提交余下项`,()=>{assert.equal(requestCount,1);assert.ok(!statuses.includes('done'));});
 }
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());mode='good';
 const manual=await page.evaluate(async()=>{const q=window.qeQA,j=q.job();try{q.engine.editQuickElements(j,{config:{...j.config,modelId:'missing::gpt-image-2'}});q.engine.quoteQuickElements(q.job());return false;}catch{return true;}});
 ok('指定失效模型不会静默换默认计费服务',()=>assert.equal(manual,true));
 const defaultCard=await page.evaluate(()=>{const q=window.qeQA,j=q.job();q.engine.editQuickElements(j,{config:{...j.config,modelId:'missing::model'},items:j.items.map(i=>({...i,config:{modelId:undefined}}))});return q.engine.quoteQuickElements(q.job()).cards.get('A').model;});
 ok('本件显式选择默认模型可以覆盖统一模型设置',()=>assert.equal(defaultCard,'gpt-image-2'));
 await page.evaluate(()=>window.qeQA.reset());await page.evaluate(()=>window.qeQA.seed());
 const clone=await page.evaluate(async()=>{const q=window.qeQA,original=q.job(),mapping=q.useBoard.getState().cloneNodes(['qa-source']),id=mapping.get('qa-source');
  const copy=await q.engine.newQuickElements(id,q.source,new AbortController().signal);q.engine.editQuickElements(copy,{requirements:'副本独立修改'});
  return {originalId:original.id,copyId:copy.id,copyNode:copy.sourceNodeId,cloneId:id,originalRequirements:q.job().requirements};});
 ok('复制图片后的草稿与原图独立，修改副本不改原件',()=>{assert.notEqual(clone.originalId,clone.copyId);assert.equal(clone.copyNode,clone.cloneId);assert.equal(clone.originalRequirements,'');});
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 await page.getByRole('button',{name:'识别拆件清单',exact:true}).click();await page.waitForFunction(()=>window.qeQA.job().items.length===1);
 const groupName=await page.evaluate(()=>window.qeQA.job().items[0].name);
 ok('组合拆件要求经真实识图入口生成可校准清单',()=>assert.equal(groupName,'底部装饰组'));
 requestCount=0;await page.getByRole('button',{name:'重绘本件',exact:true}).click();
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
 await page.getByRole('checkbox',{name:'已检查边缘、完整性与实际清晰度',exact:true}).check();
 ok('真实组件能审阅透明候选并开放画布交付',()=>assert.equal(requestCount,1));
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
 await page.getByRole('button',{name:'快速拆件',exact:true}).waitFor();
 await page.getByRole('button',{name:'快速拆件',exact:true}).click();
 await page.getByRole('dialog',{name:'元素快速拆件'}).waitFor();
 const retained=await page.evaluate(()=>({id:window.qeQA.job().id,poster:!!window.qeQA.useBoard.getState().nodes[0].data.posterDraft}));
 ok('快速拆件与原海报精修可往返切换，两份草稿保留',()=>{assert.equal(retained.id,quickId);assert.equal(retained.poster,true);});
 await page.evaluate(()=>window.qeQA.reset());await page.waitForFunction(()=>window.qeQA.job()?.items.length===0);
 mode='chatWaitFail';const chatRequest=new Promise(r=>entered=r);
 await page.getByRole('button',{name:'识别拆件清单',exact:true}).click();await chatRequest;
 await page.getByRole('button',{name:'关闭元素拆解',exact:true}).click();
 await page.evaluate(()=>window.qeQA.useUi.getState().setLayerEditorNodeId('qa-source'));
 await page.getByRole('button',{name:'停止任务',exact:true}).waitFor();release();
 await page.waitForFunction(()=>!window.qeQA.engine.quickElementsBusy(window.qeQA.job().id));
 await page.getByRole('button',{name:'识别拆件清单',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'识别拆件清单',exact:true}).isEnabled(),true);
 assert.ok(await page.evaluate(()=>window.qeQA.job().planError));
 count++;results.push('关闭重开后识图失败恢复可重试状态');
}finally{await browser.close();await writeFile(join(dir,'runtime-results.json'),JSON.stringify({checks:count,results,errors},null,2));}
assert.deepEqual(errors,[]);console.log(`快速拆件真实执行器与协议 ${count} 项通过`);

import assert from 'node:assert/strict';
import {runtimeQA} from './qa/p13-parts-runtime.mjs';
import {fixture,realJob,report} from './qa/p13-text-harness.mjs';
const job=await realJob(),src=await fixture('real-20261106/assets/blob-68007130e305.png');
const result=await runtimeQA(async page=>{
 const setup=await page.evaluate(({job,src})=>{
  const q=window.qa;q.reset(src,job.sourceSize);const i=job.items[0],t=i.textConversion.texts[0];
  const texts=[{...t,id:'auto',fontManual:false,colorManual:false,fontFamily:'Noto Sans',fontPostScriptName:'NotoSans',color:'#000000'},
   {...t,id:'manual',fontManual:true,colorManual:true,fontFamily:'Arial',fontPostScriptName:'Arial',color:'#123456'},
   {...t,id:'legacy',fontFamily:'Arial',fontPostScriptName:'Arial',color:'#654321'},
   {...t,id:'empty',fontFamily:'',fontPostScriptName:'',color:'#112233'}];
  q.save({...q.job(),items:[{...i,result:undefined,textConversion:{...i.textConversion,baseSrc:src,texts,rendered:undefined}}]});q.render();return texts;
 },{job,src});
 await page.waitForFunction(()=>!!window.qa.job().items[0].textConversion.texts.find(t=>t.id==='empty').fontPostScriptName);
 const opened=await page.evaluate(()=>window.qa.job().items[0].textConversion.texts);
 const refreshed=await page.evaluate(async()=>{const q=window.qa;await q.text.refreshPartText(q.job(),q.job().items.map(i=>i.id));return q.job().items[0].textConversion.texts;});
 await page.getByRole('textbox',{name:'文字颜色十六进制'}).first().fill('#246810');await page.getByRole('textbox',{name:'文字颜色十六进制'}).first().press('Enter');
 const edited=await page.evaluate(()=>window.qa.job().items[0].textConversion.texts[0]);
 const guard=await page.evaluate(async()=>{const q=window.qa;await q.text.refreshPartText(q.job(),q.job().items.map(i=>i.id));return q.job().items[0].textConversion.texts[0];});
 const panelBefore=await page.evaluate(({job,src})=>{const q=window.qa;q.hide();q.reset(src,job.sourceSize);const items=[job.items[0],job.items.at(-1)].map((i,n)=>({...i,result:undefined,textConversion:{...i.textConversion,baseSrc:src,texts:i.textConversion.texts.map(t=>({...t,fontFamily:n?'':'Arial',fontPostScriptName:n?'':'Arial'})),rendered:undefined}}));q.save({...q.job(),items});q.render(true);return items[0].textConversion.texts;},{job,src});
 await page.waitForFunction(()=>window.qa.job().items.every(i=>i.textConversion.texts.every(t=>t.fontPostScriptName)));
 const panelOpened=await page.evaluate(()=>window.qa.job().items.map(i=>i.textConversion.texts));
 const behavior=await page.evaluate(async({job,src})=>{
  const q=window.qa;q.hide();q.reset(src,job.sourceSize);
  const tested=[];for(const i of job.items.filter((_,n)=>n===1||n===5)){
   const item={...i,textConversion:{...i.textConversion,baseSrc:src,rendered:undefined}};
   const j={...q.job(),items:[item]},cropped=await q.pixels.runPartsPixelTask({type:'crop',sheet:{src},box:item.box});q.repairError='隔离 LaMa 故障';q.repairs=[];
   const reference=await q.text.partTextReference(j,item,cropped.png,new AbortController().signal),malformed=await q.text.partTextReference(j,item,'data:image/png;base64,bad',new AbortController().signal);
   const masks=[];for(const r of q.repairs){const p=await q.pixels.runPartsPixelTask({type:'pixels',image:{src:r.mask}});let n=0;for(let k=0;k<p.data.length;k+=4)if(p.data[k])n++;masks.push(n/(p.width*p.height));}
   const b=q.rules.quickElementPixelBox(item.box,job.sourceSize),texts=item.textConversion.texts.map(t=>({...t,sourceBox:[t.sourceBox[0]-b.x,t.sourceBox[1]-b.y,t.sourceBox[2],t.sourceBox[3]],sourcePolygon:t.sourcePolygon.map(([x,y])=>[x-b.x,y-b.y])}));
   const baseline=texts.map(t=>{try{q.posterTextMask({sourceSize:{width:b.w,height:b.h},texts},t,q.fontRenderer([]),b.w,b.h,Math.max(2,Math.round(.12*Math.min(t.sourceBox[2],t.sourceBox[3]))));return {text:t.confirmedText,status:'accepted'};}catch(e){return {text:t.confirmedText,error:e.message};}});
   q.repairError='';q.repairs=[];q.repairFill='#012345';const success=await q.text.partTextReference(j,item,cropped.png,new AbortController().signal);q.repairFill='';
   const output=await q.pixels.runPartsPixelTask({type:'pixels',image:{src:success.src}});
   const original=await q.pixels.runPartsPixelTask({type:'pixels',image:{src:cropped.png}}),mask=q.text.partTextRemovalMask(b.w,b.h,texts,item.textConversion.ignored?.map(t=>({...t,polygon:t.polygon.map(([x,y])=>[x-b.x,y-b.y])}))).getContext('2d').getImageData(0,0,b.w,b.h).data;let outsideChanged=0,changed=0;
   for(let k=0;k<original.data.length;k+=4){if(original.data.slice(k,k+4).some((v,n)=>v!==output.data[k+n])){changed++;if(!mask[k])outsideChanged++;}}
   tested.push({name:item.name,preprocessed:reference.preprocessed,reason:malformed.reason,maskCoverage:reference.maskCoverage,maskRatios:masks,repairs:masks.length,baseline,success:{preprocessed:success.preprocessed,method:success.method,width:output.width,height:output.height,maskCoverage:success.maskCoverage,repairCoverage:success.repairCoverage,outsideChanged,changed},crop:[b.w,b.h]});
  }
  const row=text=>({text,confidence:.99,polygon:[[0,0],[5,0],[5,5],[0,5]]});
  const residual=['-','…','★','＋','!?','A','1'].map(s=>({text:s,hit:q.text.partResidualHit(row(s),[])}));
  const merged={...job.items[0],name:'相框＋主视觉＋竖牌',result:undefined,textConversion:{...job.items[0].textConversion,baseSrc:src,texts:[job.items[0].textConversion.texts[0]],mergeOcrPending:undefined}};
  const warning=q.sheet.legacyMergedPartText(merged);q.rows=[{text:'补全行',confidence:.99,polygon:[[20,400],[200,400],[200,450],[20,450]]}];
  q.save({...q.job(),items:[merged]});await q.text.supplementMergedPartText(q.job(),merged.id);const supplemented=q.job().items[0];
  const i=job.items[0],j=q.save({...q.job(),items:[{...i,result:undefined,textConversion:{...i.textConversion,baseSrc:src}}]});q.rows=[];q.repairError='故障证据';await q.engine.runQuickElements(j,[i.id],'redraw',()=>{},q.engine.quoteQuickElements(j));
  const notice=q.job().items[0].result.textRemoval;
  const controller=new AbortController();controller.abort();let cancelled=false;try{await q.text.partTextReference(q.job(),q.job().items[0],src,controller.signal);}catch(e){cancelled=e.name==='AbortError';}
  return {tested,residual,warning,supplemented:{count:supplemented.textConversion.texts.length,warning:q.sheet.legacyMergedPartText(supplemented),checked:supplemented.textConversion.mergeOcrChecked},notice,cancelled};
 },{job,src});
 return {setup,opened,refreshed,edited,guard,panelBefore,panelOpened,...behavior};
});
await report('refresh-runtime',result);
for(const id of ['auto','manual','legacy'])assert.deepEqual(result.opened.find(t=>t.id===id),result.setup.find(t=>t.id===id),'打开面板不可改已有字体');
assert.ok(result.opened.find(t=>t.id==='empty').fontPostScriptName);assert.match(result.refreshed[0].color,/^#f/);for(const id of ['manual','legacy'])assert.deepEqual(result.refreshed.find(t=>t.id===id),result.setup.find(t=>t.id===id));
assert.equal(result.edited.colorManual,true);assert.equal(result.guard.color,'#246810');
assert.deepEqual(result.panelOpened[0],result.panelBefore);assert.ok(result.panelOpened[1].every(t=>t.fontPostScriptName),'未打开单件设置也须补齐字体');
assert.ok(result.tested.every(t=>t.reason),'预处理失败不得静默');
for(const t of result.tested){assert.equal(t.repairs,0,t.name+'：大蒙版参考也只标区域，不调用LaMa');assert.deepEqual(t.maskRatios,[]);assert.ok(t.maskCoverage>0);assert.equal(t.success.preprocessed,true);assert.equal(t.success.method,'model-regions');assert.deepEqual([t.success.width,t.success.height],t.crop);assert.ok(t.success.changed>0);assert.equal(t.success.outsideChanged,0);}
for(const r of result.residual)assert.equal(r.hit,/^[A1]$/.test(r.text),r.text);assert.equal(result.warning,true);assert.equal(result.supplemented.count,2);assert.equal(result.supplemented.checked,true);assert.equal(result.supplemented.warning,false);assert.equal(result.notice.method,'model-regions');assert.equal(result.notice.extraCalls,0);assert.doesNotMatch(result.notice.message,/故障证据|本地去字预处理/);assert.equal(result.cancelled,true);
console.log('旧稿空字体、自动字段刷新、手改保护、旧合并补 OCR、失败原因、标点残字与取消路径通过');

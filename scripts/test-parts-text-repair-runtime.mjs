/** P16-T：真实蒙版/合成/执行器，模型与本地服务均为桩。 */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
process.env.MOMO_QA_CACHE??=resolve('work/build-cache/p16-t');
process.env.MOMO_QA_EVIDENCE??=resolve('docs/qa/p16/t');
const {runtimeQA}=await import('./qa/p13-parts-runtime.mjs');
const {report}=await import('./qa/p13-text-harness.mjs');
const result=await runtimeQA(page=>page.evaluate(async()=>{
 const q=window.qa,c=document.createElement('canvas');c.width=400;c.height=240;
 const x=c.getContext('2d');x.fillStyle='#e9b557';x.fillRect(0,0,400,240);x.fillStyle='#111';x.fillRect(50,80,90,20);x.fillRect(250,80,80,20);x.fillRect(170,80,70,20);
 const src=c.toDataURL(),j=q.reset(src,{width:400,height:240});
 const row=(text,left)=>({text,confidence:.99,polygon:[[left,80],[left+80,80],[left+80,100],[left,100]]});
 const texts=q.sheet.sheetTextsFromOcr([row('删除',50),row('误识别',250)],j.sourceSize),dismissed=q.sheet.dismissPartText({texts,mode:'editable',baseSrc:src},texts[1]);
 dismissed.ignored.push({...row('忽略',170),confidence:.4});
 const item={id:'A',name:'底板',description:'保持原样',role:'decoration',box:[0,0,1,1],textMode:'editable',textConversion:{...dismissed,source:'sheet',sourceSize:j.sourceSize,sheetBox:[0,0,1,1]},status:'done',selected:true};
 const ref=await q.text.partTextReference(j,item,src,new AbortController().signal);
 const image=new Image();image.src=ref.src;await image.decode();x.clearRect(0,0,400,240);x.drawImage(image,0,0);
 const pixel=(xx,yy)=>[...x.getImageData(xx,yy,1,1).data];
 return {method:ref.method,repairs:q.repairs.length,marked:pixel(65,90),preserved:pixel(265,90),ignored:pixel(180,90),outside:pixel(10,10),prompt:q.rules.quickElementRequest({protocol:'openai',model:'gpt-image-2.5'},j.config,item,j.sourceSize,{textPreprocessed:ref.preprocessed}).prompt};
}));
await report('repair-runtime',result);
assert.equal(result.repairs,0,'重绘参考不调用LaMa');
assert.equal(result.method,'model-regions');
assert.ok(result.marked[0]>70&&result.marked[1]<40,'图2半透明红色标记');
assert.deepEqual(result.preserved,[17,17,17,255],'删除误识别区域受保护');
assert.deepEqual(result.ignored,[17,17,17,255],'ignored区域受保护');
assert.deepEqual(result.outside,[233,181,87,255]);
assert.match(result.prompt,/标记颜色.*不能|不能.*标记颜色/);
assert.match(result.prompt,/区域以外.*图1/);
assert.match(result.prompt,/保留原样.*误识别/);
console.log('P16-T 标区域参考通过');
const flow=await runtimeQA(page=>page.evaluate(async()=>{
 const q=window.qa,c=document.createElement('canvas');c.width=400;c.height=240;const ctx=c.getContext('2d');ctx.fillStyle='#e9b557';ctx.fillRect(0,0,400,240);const src=c.toDataURL();
 async function run(w,h,{fail=false,cap=0,blur=false}={}){
  const j=q.reset(src,{width:400,height:240}),row={text:'删除',confidence:.99,polygon:[[60,70],[60+w,70],[60+w,70+h],[60,70+h]]},texts=q.sheet.sheetTextsFromOcr([row],j.sourceSize);
  const item={id:'A',name:'底板',description:'保留底纹',role:'decoration',box:[0,0,1,1],selected:true,status:'done',textMode:'editable',textConversion:{baseSrc:src,source:'sheet',sourceSize:j.sourceSize,sheetBox:[0,0,1,1],mode:'editable',texts},result:{src,rawSrc:src,width:400,height:240,alpha:{kind:'opaque',visibleFraction:1,transparentFraction:0,message:''},method:'redraw',meetsTarget:true}};
  q.save({...j,items:[item]});q.rows=[row];q.repairFill=blur?'#667766':'#e9b557';q.modelError=fail?'隔离服务失败':'';
  q.useSettings.setState({settings:{...q.useSettings.getState().settings,budget:{perRunCap:cap}}});q.useUsage.setState({loaded:true,rows:{}});
  const result=await q.text.autoCleanPartText(item,new AbortController().signal,()=>{},undefined,{card:{id:'qa::gpt-image-2.5',protocol:'openai',model:'gpt-image-2.5',name:'隔离模型',role:'image'},onProgress:()=>{}});
  return {report:result.result.textRemoval,candidate:result.textConversion.candidate,repairs:q.repairs.length,requests:q.requests.length,usage:Object.values(q.useUsage.getState().rows),request:q.requests[0]};
 }
 return {small:await run(40,8),large:await run(150,50),failed:await run(150,50,{fail:true}),blocked:await run(150,50,{cap:.00001}),blur:await run(40,8,{blur:true})};
}),{extraSource:`import {useSettings} from './src/core/stores/settingsStore';import {useUsage} from './src/core/stores/usageStore';Object.assign(window.qa,{useSettings,useUsage});`,plugins:[{name:'p16-image',setup(b){b.onResolve({filter:/imageGeneration$/},()=>({path:'p16-image',namespace:'p16'}));b.onLoad({filter:/.*/,namespace:'p16'},()=>({contents:`export async function generateImage(card,req){window.qa.requests.push({card,prompt:req.prompt,mask:req.mask,refs:req.refImages});if(window.qa.modelError)throw Error(window.qa.modelError);window.qa.rows=[];return [window.qa.modelResult??window.qa.job().sourceSrc];}`}));}}]});
await report('repair-flow',flow);
assert.equal(flow.small.repairs,1);assert.equal(flow.small.requests,0);assert.equal(flow.small.report.method,'lama');
assert.equal(flow.large.requests,1);assert.equal(flow.large.report.method,'model-inpaint');assert.equal(flow.large.report.extraCalls,1);
assert.equal(flow.large.usage[0].calls,1);assert.equal(flow.large.usage[0].fails,0);assert.ok(flow.large.request.mask);assert.equal(flow.large.request.refs.length,1);
assert.equal(flow.failed.requests,1);assert.equal(flow.failed.usage[0].fails,1);assert.ok(flow.failed.candidate);assert.match(flow.failed.report.message,/隔离服务失败/);
assert.equal(flow.blocked.requests,0);assert.equal(flow.blocked.report.extraCalls,0);assert.match(flow.blocked.report.message,/上限/);
assert.equal(flow.blur.requests,1);assert.equal(flow.blur.report.extraCalls,1);
console.log('P16-T 小/大残留、预算、记账、模糊分流与失败候选通过');

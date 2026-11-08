import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
process.env.MOMO_QA_CACHE??=resolve('work/build-cache/p16-t');
process.env.MOMO_QA_EVIDENCE??=resolve('docs/qa/p16/t');
const {runtimeQA}=await import('./qa/p13-parts-runtime.mjs');
const {report,evidence}=await import('./qa/p13-text-harness.mjs');
const plugin={name:'p16-services',setup(b){
 b.onResolve({filter:/imageGeneration$|services\/posterLocal$/},a=>({path:a.path.includes('posterLocal')?'poster':'image',namespace:'p16'}));
 b.onLoad({filter:/.*/,namespace:'p16'},a=>({contents:a.path==='image'?`
 export async function generateImage(card,req){const q=window.qa;q.requests.push({card,req});req.signal.throwIfAborted();if(q.failAt===q.requests.length)throw Error('隔离模型失败');if(q.requests.length>1)q.rows=[];req.onRequestSpec?.({requestedSize:req.size});return [q.modelResult??q.job().sourceSrc];}
 `:`
 export const posterFonts=async()=>window.qa.fonts;
 export async function recognizePoster(src,signal){signal.throwIfAborted();return window.qa.rows;}
 export async function repairPoster(src,mask,signal,method){const q=window.qa;q.repairs.push({src,mask,method});signal.throwIfAborted();if(q.repairError)throw Error(q.repairError);q.rows=[];if(q.repairResult)return {src:q.repairResult};const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.fillStyle=q.repairFill??'#40a060';x.fillRect(0,0,c.width,c.height);return {src:c.toDataURL()};}
 export const refineScenePixels=()=>{throw Error('未授权')};export const refineScenePixelBatch=refineScenePixels;export const calibrateScenePlanes=refineScenePixels;
 `}));
}};
const extraSource=`import * as repair from './src/core/partsTextRepair';import {useSettings as settings} from './src/core/stores/settingsStore';import {useUsage} from './src/core/stores/usageStore';import {assetToDataUrl} from './src/core/services/assetFiles';
Object.assign(window.qa,{repair,settings,useUsage,assetToDataUrl});
function P16View(){useBoard(s=>s.nodes);const q=window.qa,j=q.job(),item=j.items[0];return <div className="qe-dialog p16-preview"><header className="poster-head"><h3>拆件重绘 · 文字</h3></header><div className="qe-body"><section className="qe-preview"><img src={item.result.src} alt="原高清件预览"/></section><section className="qe-controls"><PartTextControls sheetMode job={j} item={item} busy={false} onPatch={p=>engine.editQuickElements(q.job(),p)} onAction={async fn=>{try{await fn();}catch(e){q.error=e.message;}}}/></section></div></div>;}
window.qa.showStatus=()=>root.render(<P16View/>);`;
const sofa='data:image/png;base64,'+(await readFile('work/build-cache/p16-fixtures/sofa-src.png')).toString('base64');
const result=await runtimeQA(async page=>{
 const out=await page.evaluate(async sofa=>{
  const q=window.qa,checks=[],check=(name,pass,details)=>{checks.push({name,pass,details});if(!pass)throw Error(name+': '+JSON.stringify(details));};
  const canvas=(color='#40a060',w=400,h=240)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,h);return c;};
  const c=canvas(),src=c.toDataURL(),row=(text,x,y,w,h)=>({text,confidence:.99,polygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
  const card={id:'qa::gpt-image-2.5',protocol:'openai',model:'gpt-image-2.5',name:'隔离模型',role:'image'};
  function setup(w=40,h=8,source=src,size={width:400,height:240}){
   const j=q.reset(source,size),r=row('待删除',60,70,w,h),texts=q.sheet.sheetTextsFromOcr([r],size);
   const item={id:'A',name:'底板',description:'保持轮廓与图案',role:'decoration',box:[0,0,1,1],selected:true,status:'done',mask:{mode:'none'},textMode:'editable',textConversion:{source:'sheet',baseSrc:source,sourceSize:size,sheetBox:[0,0,1,1],mode:'editable',textOnly:false,texts},result:{src:source,rawSrc:source,width:size.width,height:size.height,alpha:{kind:'opaque',visibleFraction:1,transparentFraction:0,message:'不透明'},method:'redraw',meetsTarget:true}};
   item.result.inputFingerprint=q.rules.quickElementFingerprint(j,item);q.save({...j,items:[item]});q.rows=[r];q.failAt=0;q.repairResult='';q.repairFill='#40a060';q.modelResult=source;q.useUsage.setState({loaded:true,rows:{}});return {j:q.job(),item,row:r};
  }
  const run=async(w,h,options={})=>{const {j}=setup(w,h);Object.assign(q,options);await q.engine.runQuickElements(j,['A'],'redraw',()=>{},q.engine.quoteQuickElements(j,['A']));return q.job().items[0];};
  let item=await run(40,8);
  check('整件重绘只发原裁片和标注图，不发原生mask',q.requests.length===1&&q.requests[0].req.refImages.length===2&&!q.requests[0].req.mask&&q.requests[0].req.refImages[0]===src);
  check('新提示词不声称图2是已抹底板',/图1是原图裁片/.test(q.requests[0].req.prompt)&&/标记颜色本身不能/.test(q.requests[0].req.prompt)&&!/本地去字预处理|图1是完整原图/.test(q.requests[0].req.prompt));
  check('小残字免费LaMa通过复检自动采用',q.repairs.length===1&&item.result.textRemoval.method==='lama'&&item.textConversion.candidate.adopted===true);
  item=await run(150,50);
  check('大残字一次同模型原生局部去字',q.requests.length===2&&q.repairs.length===0&&q.requests[1].card.id===q.requests[0].card.id&&!!q.requests[1].req.mask&&q.requests[1].req.refImages.length===1&&item.result.textRemoval.extraCalls===1&&item.textConversion.candidate.adopted);
  check('主重绘和额外去字分别记账',Object.values(q.useUsage.getState().rows)[0].calls===2&&Object.values(q.useUsage.getState().rows)[0].images===2);
  item=await run(150,50,{failAt:2});
  check('额外模型失败保留LaMa候选但不自动采用',q.requests.length===2&&q.repairs.length===1&&!!item.textConversion.candidate&&!item.textConversion.candidate.adopted&&/隔离模型失败/.test(item.result.textRemoval.message));
  check('失败请求也记账',Object.values(q.useUsage.getState().rows)[0].calls===2&&Object.values(q.useUsage.getState().rows)[0].fails===1);
  const retried=await q.text.autoCleanPartText(item,new AbortController().signal,()=>{},undefined,{card});
  check('同一结果额外请求失败后不自动重复计费',q.requests.length===2&&retried===item);
  const small=setup();q.repairFill='#777755';
  item=await q.text.autoCleanPartText(small.item,new AbortController().signal);
  check('模糊LaMa候选无模型上下文时不自动采用',item.result.textRemoval.blur.suspected&&!item.textConversion.candidate.adopted&&q.requests.length===0);
  const badCandidate=item.textConversion.candidate.src;q.save({...q.job(),items:[item]});q.showStatus();q.uiTestJob=q.job();q.smallBlurJob=q.job();
  // 保存供真实组件截图使用。
  q.screenshotItem=item;
  q.requests=[];const invalid={...item,result:{...item.result,textRemoval:{...item.result.textRemoval,modelId:'deleted::gpt-image-2.5'}}};q.save({...q.job(),items:[invalid]});let invalidError='';
  try{await q.text.modelRemovePartText(q.job(),'A');}catch(e){invalidError=e.message;}
  check('手动模型去字选项失效时不换默认模型',q.requests.length===0&&/未改用默认模型/.test(invalidError));q.save({...q.job(),items:[item]});
  const mask=q.text.partTextRemovalMask(400,240,q.sheet.sheetTextsFromOcr([row('字',60,70,40,8)],{width:400,height:240}));
  const pixels=async source=>{const im=new Image();im.src=source;await im.decode();const cv=document.createElement('canvas');cv.width=400;cv.height=240;const cx=cv.getContext('2d');cx.drawImage(im,0,0);return cx.getImageData(0,0,400,240).data;};
  let attempts=0;q.requests=[];q.modelResult=canvas('#dd4477').toDataURL();q.failAt=0;
  const fixed=await q.repair.modelPartTextRepair(src,mask,card,'去字',new AbortController().signal,()=>attempts++),[before,after]=await Promise.all([pixels(src),pixels(fixed)]),mp=mask.getContext('2d').getImageData(0,0,400,240).data;
  let outsideChanged=0,insideChanged=0;for(let i=0;i<before.length;i+=4){const changed=before.slice(i,i+4).some((v,k)=>v!==after[i+k]);if(changed){if(mp[i])insideChanged++;else outsideChanged++;}}
  check('复用合成：蒙版外RGBA逐字节不变，蒙版内确实修改',outsideChanged===0&&insideChanged>0,{outsideChanged,insideChanged});
  const api=await pixels(q.requests[0].req.mask);check('原生蒙版仅文字区域透明',api[(75*400+70)*4+3]===0&&api[3]===255);
  q.requests=[];attempts=0;await q.repair.modelPartTextRepair(src,mask,{...card,id:'other',model:'gemini-image',protocol:'gemini'},'去字',new AbortController().signal,()=>attempts++);
  check('其他协议发标注图，不发原生蒙版',q.requests.length===1&&q.requests[0].req.refImages.length===2&&!q.requests[0].req.mask&&attempts===1);
  q.requests=[];attempts=0;q.settings.setState({settings:{...q.settings.getState().settings,budget:{confirmOverCost:.00001}}});const old=window.confirm;window.confirm=()=>false;
  let rejected='';try{await q.repair.modelPartTextRepair(src,mask,card,'去字',new AbortController().signal,()=>attempts++);}catch(e){rejected=e.message;}finally{window.confirm=old;}
  check('预算确认拒绝不发请求、不计次数',q.requests.length===0&&attempts===0&&/已取消/.test(rejected));
  q.settings.setState({settings:{...q.settings.getState().settings,budget:{dailyCap:.00001}}});rejected='';try{await q.repair.modelPartTextRepair(src,mask,card,'去字',new AbortController().signal,()=>attempts++);}catch(e){rejected=e.message;}
  check('日预算阻断额外请求',q.requests.length===0&&attempts===0&&/日预算/.test(rejected));
  q.settings.setState({settings:{...q.settings.getState().settings,budget:{}}});q.modelResult=canvas('#888888',400,400).toDataURL();rejected='';try{await q.repair.modelPartTextRepair(src,mask,card,'去字',new AbortController().signal,()=>attempts++);}catch(e){rejected=e.message;}
  check('输出比例不符不合回',/比例/.test(rejected));
  const abort=new AbortController();abort.abort();q.requests=[];rejected='';try{await q.repair.modelPartTextRepair(src,mask,card,'去字',abort.signal,()=>attempts++);}catch(e){rejected=e.name;}
  check('取消不发额外请求',q.requests.length===0&&rejected==='AbortError');
  const real=setup(40,8,sofa,{width:2928,height:2832});real.item.textConversion.texts=q.sheet.sheetTextsFromOcr([row('残字',1000,1350,550,400)],real.j.sourceSize);q.rows=[];q.repairResult=sofa;q.save({...q.job(),items:[real.item]});
  item=await q.text.autoCleanPartText(real.item,new AbortController().signal);
  check('真实沙发模糊修补候选不自动采用',item.result.textRemoval.blur.suspected&&!item.textConversion.candidate.adopted,item.result.textRemoval.blur);
  q.save({...q.job(),items:[item]});q.uiTestJob=q.job();q.showStatus();
  return {checks,outsideChanged,insideChanged,badCandidateRetained:!!badCandidate};
 },sofa);
 await page.addStyleTag({content:(await Promise.all(['src/styles/theme.css','src/styles/base.css','src/modules/canvas/canvas.css','src/modules/canvas/quickElements.css'].map(p=>readFile(p,'utf8')))).join('\n')+`.p16-preview{position:fixed;inset:24px;width:calc(100vw - 48px);height:calc(100vh - 48px)}.p16-preview .qe-preview>img{width:100%;height:100%;object-fit:contain}.p16-preview .qe-body{min-height:0}.p16-preview .qe-controls{width:100%}`});
 out.screenshots=[];
 for(const [theme,width,height,name]of [['light',1200,900,'light'],['dark',1200,900,'dark'],['black',1200,900,'black'],['light',520,880,'narrow']]){
  await page.setViewportSize({width,height});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();await page.getByRole('button',{name:'用模型局部去字',exact:true}).waitFor();
  await page.locator('.pop-layer').last().evaluate(async element=>{await Promise.all(element.getAnimations().map(animation=>animation.finished));});
  const buttons=await page.getByRole('button',{name:/^(用模型局部去字|保留原文字)$/}).evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {label:n.textContent,left:b.left,right:b.right,top:b.top,bottom:b.bottom};}));
  assert.ok(buttons.every(b=>b.left>=0&&b.right<=width&&b.top>=0&&b.bottom<=height),name+' 操作在视口内');
  const path=join(evidence,'text-repair-'+name+'.png');await page.screenshot({path});out.screenshots.push({name,path,buttons});await page.keyboard.press('Escape');
 }
 await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();await page.getByRole('button',{name:'保留原文字',exact:true}).click();
 await page.waitForFunction(()=>window.qa.job().items[0].textMode==='raster');
 const keep=await page.evaluate(()=>{const q=window.qa,i=q.job().items[0];return {mode:i.textMode,adopted:i.textConversion.candidate.adopted,src:i.result.src===q.uiTestJob.items[0].result.src,active:q.text.partTextActive(i)};});
 assert.deepEqual(keep,{mode:'raster',adopted:false,src:true,active:false});out.keep=keep;
 const manual=await page.evaluate(async()=>{
  const q=window.qa,old=q.smallBlurJob,j=q.reset(old.sourceSrc,old.sourceSize),item=old.items[0];item.result.inputFingerprint=q.rules.quickElementFingerprint(j,item);q.save({...j,items:[item]});q.rows=[];q.modelResult=old.sourceSrc;q.failAt=1;q.repairResult='';q.showStatus();
  await q.text.modelRemovePartText(q.job(),'A');const failed=q.job().items[0];q.failAt=0;
  return {retained:failed.textConversion.candidate.src===item.textConversion.candidate.src,adopted:failed.textConversion.candidate.adopted,report:failed.result.textRemoval};
 });
 assert.equal(manual.retained,true);assert.equal(manual.adopted,false);assert.equal(manual.report.extraCalls,1);assert.match(manual.report.message,/隔离模型失败/);out.manualFailure=manual;
 await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();await page.getByRole('button',{name:'用模型局部去字',exact:true}).click();
 try{await page.waitForFunction(()=>window.qa.job().items[0].result.textRemoval.extraCalls===2);}catch(e){console.log('手动去字诊断',await page.evaluate(()=>{const q=window.qa;return {error:q.error,requests:q.requests.length,report:q.job().items[0].result.textRemoval};}));throw e;}
 const manualResult=await page.evaluate(()=>{const q=window.qa,i=q.job().items[0];return {method:i.result.textRemoval.method,extra:i.result.textRemoval.extraCalls,blur:i.result.textRemoval.blur.suspected,changed:i.textConversion.candidate.src!==q.smallBlurJob.items[0].textConversion.candidate.src,error:q.error};});
 assert.deepEqual(manualResult,{method:'model-inpaint',extra:2,blur:false,changed:true,error:''});out.manualSuccess=manualResult;
 await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();await page.getByText(/方式：模型局部去字 · 多计费 2 次/).waitFor();
 await page.locator('.pop-layer').last().evaluate(async element=>{await Promise.all(element.getAnimations().map(animation=>animation.finished));});
 await page.screenshot({path:join(evidence,'text-repair-model-billing.png')});
 await page.evaluate(()=>{const q=window.qa,j=q.job(),i=j.items[0];q.save({...j,items:[{...i,result:{...i.result,textResiduals:[],textRemoval:{method:'model-regions',extraCalls:0}},textConversion:{...i.textConversion,candidate:undefined}}]});});
 await page.getByRole('button',{name:'保留原文字',exact:true}).waitFor({state:'detached'});
 out.cleanResultHasKeep=await page.getByRole('button',{name:'保留原文字',exact:true}).count();assert.equal(out.cleanResultHasKeep,0,'模型已直接去字且没有候选时，不提供会关闭原生文字的保留入口');
 return out;
},{extraSource,plugins:[plugin]});
await report('repair-integration',result);
assert.ok(result.checks.every(c=>c.pass));
console.log(result.checks.map(c=>'通过：'+c.name).join('\n'));

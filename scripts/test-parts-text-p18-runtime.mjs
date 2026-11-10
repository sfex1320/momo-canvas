/** P18-W7：真实浏览器组件与完整重绘调用链，宿主、OCR、LaMa、绘画请求均隔离。 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const {runtimeQA}=await import('./qa/p13-parts-runtime.mjs');
const {report,evidence}=await import('./qa/p13-text-harness.mjs');
const plugin={name:'p18-isolated-services',setup(b){
 b.onResolve({filter:/imageGeneration$|services\/posterLocal$/},a=>({path:a.path.includes('posterLocal')?'poster':'image',namespace:'p18'}));
 b.onLoad({filter:/.*/,namespace:'p18'},a=>({contents:a.path==='image'?`
 export async function generateImage(card,req){const q=window.qa;q.requests.push({card,req});req.signal.throwIfAborted();if(q.requests.length>1)q.rows=[];return [q.modelResult??q.job().sourceSrc];}
 `:`
 export const posterFonts=async()=>window.qa.fonts;
 export async function recognizePoster(src,signal){signal.throwIfAborted();return window.qa.rows;}
 export async function repairPoster(src,mask,signal,method){const q=window.qa;q.repairs.push({src,mask,method});signal.throwIfAborted();if(q.repairError)throw Error(q.repairError);q.rows=[];const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.fillStyle=q.repairFill??'#40a060';x.fillRect(0,0,c.width,c.height);return {src:c.toDataURL()};}
 export const refineScenePixels=()=>{throw Error('未授权')};export const refineScenePixelBatch=refineScenePixels;export const calibrateScenePlanes=refineScenePixels;
 `}));
}};
const extraSource=`
import {useUsage} from './src/core/stores/usageStore';
function P18View(){useBoard(s=>s.nodes);const j=window.qa.job();return <div className="qe-dialog p18-preview"><header className="poster-head"><h3>拆件重绘 · 文字与去字</h3></header><div className="qe-body"><section className="qe-preview"><img src={j.sourceSrc} alt="隔离文字样本"/></section><section className="qe-controls"><PartTextControls sheetMode job={j} item={j.items[0]} busy={false} onPatch={p=>engine.editQuickElements(window.qa.job(),p)} onAction={async fn=>{try{await fn();}catch(e){window.qa.error=e.message;}}}/></section></div></div>;}
Object.assign(window.qa,{useUsage,show(){root.render(<P18View/>);}});
`;
const result=await runtimeQA(async page=>{
 const out=await page.evaluate(async()=>{
  const q=window.qa,checks=[],check=(name,pass,details)=>{checks.push({name,pass,details});if(!pass)throw Error(name+': '+JSON.stringify(details));};
  const canvas=()=>{const c=document.createElement('canvas');c.width=400;c.height=240;const x=c.getContext('2d');x.fillStyle='#40a060';x.fillRect(0,0,400,240);return c;};
  const source=canvas().toDataURL(),row=(copy,w=150,h=50)=>({text:copy,confidence:.94,polygon:[[60,70],[60+w,70],[60+w,70+h],[60,70+h]]});
  function setup(policy,w=150,h=50){const j=q.reset(source,{width:400,height:240}),r=row('待删除',w,h),texts=q.sheet.sheetTextsFromOcr([r],j.sourceSize).map(t=>({...t,fontFamily:'Arial',fontPostScriptName:'Arial',fontWeight:400,fontManual:true,colorManual:true}));
   const item={id:'A',name:'文字底板',description:'保留颜色与轮廓',role:'decoration',box:[0,0,1,1],selected:true,status:'done',mask:{mode:'none'},textMode:'editable',textConversion:{source:'sheet',baseSrc:source,sourceSize:j.sourceSize,sheetBox:[0,0,1,1],mode:'editable',textOnly:false,texts},result:{src:source,rawSrc:source,width:400,height:240,alpha:{kind:'opaque',visibleFraction:1,transparentFraction:0},method:'redraw',meetsTarget:true}};
   item.result.inputFingerprint=q.rules.quickElementFingerprint(j,item);q.save({...j,textRepairPolicy:policy,items:[item]});q.rows=[r];q.repairFill='#40a060';q.useUsage.setState({loaded:true,rows:{}});return item;
  }
  const run=async(policy,w,h,blur=false,fail=false)=>{setup(policy,w,h);if(blur)q.repairFill='#777755';if(fail)q.repairError='隔离 LaMa 失败';const j=q.job();await q.engine.runQuickElements(j,['A'],'redraw',()=>{},q.engine.quoteQuickElements(j,['A']));return q.job().items[0];};
  let item=await run(undefined,150,50);
  check('默认自动保留大残字同模型额外一次路线',q.requests.length===2&&q.repairs.length===0&&item.result.textRemoval.extraCalls===1&&item.textConversion.candidate.adopted,item.result.textRemoval);
  item=await run('local',150,50);
  check('job只用本地：完整重绘调用链仅主重绘一次，LaMa一次，大候选待审阅',q.requests.length===1&&q.repairs.length===1&&item.result.textRemoval.extraCalls===0&&!item.textConversion.candidate.adopted&&item.result.textRemoval.policy==='local'&&/按设置只用本地补救/.test(item.result.textRemoval.message),item.result.textRemoval);
  item=await run('local',40,8,true);
  check('只用本地的模糊候选不发额外模型请求、不自动采用',q.requests.length===1&&q.repairs.length===1&&item.result.textRemoval.blur.suspected&&!item.textConversion.candidate.adopted,item.result.textRemoval);
  let error='';try{await q.text.modelRemovePartText(q.job(),'A');}catch(e){error=e.message;}
  check('只用本地也拦住手动模型入口',q.requests.length===1&&/只用本地/.test(error));
  setup('local',150,50);const paidBefore=q.job().items[0];paidBefore.result.textRemoval={method:'model-inpaint',extraCalls:1};
  item=await q.text.autoCleanPartText(paidBefore,new AbortController().signal,()=>{},undefined,{card:{id:'qa::gpt-image-2.5',model:'gpt-image-2.5',protocol:'openai'}});
  check('此前额外请求过的结果切本地后仍可LaMa补救，历史计次不清零',q.requests.length===0&&q.repairs.length===1&&item.result.textRemoval.extraCalls===1&&item.result.textRemoval.method==='lama');
  item=await run('local',150,50,false,true);
  check('本地失败不换成付费补救',q.requests.length===1&&q.repairs.length===1&&!item.textConversion.candidate&&/隔离 LaMa 失败/.test(item.result.textRemoval.message),item.result.textRemoval);
  item=await run('auto',40,8,true);
  check('自动的小面积LaMa模糊仍走一次同模型补救',q.requests.length===2&&q.repairs.length===1&&item.result.textRemoval.extraCalls===1,item.result.textRemoval);
  const c=canvas(),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,400,240);ctx.fillStyle='#111';ctx.font='700 38px Arial';ctx.fillText('HEAVY TYPE',25,70);
  const metrics=ctx.measureText('HEAVY TYPE'),t={...q.sheet.sheetTextsFromOcr([{text:'HEAVY TYPE',confidence:1,polygon:[[22,70-metrics.actualBoundingBoxAscent-3],[28+metrics.actualBoundingBoxRight,70-metrics.actualBoundingBoxAscent-3],[28+metrics.actualBoundingBoxRight,73+metrics.actualBoundingBoxDescent],[22,73+metrics.actualBoundingBoxDescent]]}],{width:400,height:240})[0],fontSizePx:38};
  const fonts=[400,700].map(weight=>({postScriptName:'Arial-'+weight,family:'Arial',label:'Arial '+weight,weight}));
  const matches=await q.fontTools.matchPartFonts({id:'bold-test'},t,{sourceSrc:c.toDataURL()},fonts);
  check('实际Canvas粗墨迹精排选中登记粗体，记录笔画比较距离',matches[0]?.font.weight===700&&Number.isFinite(matches[0]?.strokeDistance),matches.map(m=>({weight:m.font.weight,distance:m.distance,strokeDistance:m.strokeDistance})));
  const legacy=await q.fontTools.matchPartFonts({id:'legacy-metrics'},{id:'old',confirmedText:t.confirmedText,sourceBox:t.sourceBox},{sourceSrc:c.toDataURL()},fonts);
  check('旧行缺字号和行高时仍可比较笔画，不创建零尺寸Canvas',legacy.length>0&&legacy.every(m=>Number.isFinite(m.distance)));
  const selected=await q.fontTools.autoMatchPartFonts({id:'bold-save',textConversion:{texts:[t]}},{sourceSrc:c.toDataURL()},fonts);
  check('选中的具体粗体face与fontWeight一起写回',selected.textConversion.texts[0].fontWeight===700&&selected.textConversion.texts[0].fontPostScriptName==='Arial-700');
  setup('local',150,50);item=await q.text.autoCleanPartText(q.job().items[0],new AbortController().signal);const current=q.job(),old={...current.items[0].textConversion.texts[0],rawText:'春日菜单',confirmedText:'春日菜单',partsOcrOrigin:'sheet',confidence:.94,partsFontNotice:'已比较轮廓和笔画宽度 · 字重 600（可调整）',fontWeight:600},incoming={...old,id:'new',rawText:'春日莱单',confirmedText:'春日莱单',partsOcrOrigin:'merged',confidence:.95};
  const merged=q.sheet.supplementPartTextLines([old],[incoming]).texts[0];q.save({...current,items:[{...item,textConversion:{...item.textConversion,texts:[merged]}}]});q.show();
  return {checks,boldRanking:matches.map(m=>({weight:m.font.weight,distance:m.distance,strokeDistance:m.strokeDistance}))};
 });
 await report('p18-runtime-core',out);
 await page.addStyleTag({content:(await Promise.all(['src/styles/theme.css','src/styles/base.css','src/modules/canvas/canvas.css','src/modules/canvas/quickElements.css'].map(p=>readFile(p,'utf8')))).join('\n')+`.p18-preview{position:fixed;inset:24px;width:calc(100vw - 48px);height:calc(100vh - 48px)}.p18-preview .qe-preview>img{width:100%;height:100%;object-fit:contain}.p18-preview .qe-controls{width:100%}`});
 await page.getByText(/OCR 两次结果不同/).waitFor();
 out.screenshots=[];
 for(const [theme,width,height,name]of [['light',1200,900,'light'],['dark',1200,900,'dark'],['black',1200,900,'black'],['light',520,880,'narrow']]){
  await page.setViewportSize({width,height});await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();await page.getByText(/本作业只用本地 LaMa/).waitFor();
  await page.locator('.pop-layer').last().evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished));});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(overflow,false,name+' 无页面横向溢出');
  const bounds=await page.getByRole('dialog',{name:'去字设置',exact:true}).boundingBox();assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=height,name+' 设置浮层在视口内');
  const path=join(evidence,'p18-text-'+name+'.png');await page.screenshot({path});out.screenshots.push({name,path});await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:1200,height:900});await page.getByRole('button',{name:'改用另一份 OCR'}).click();
 await page.waitForFunction(()=>window.qa.job().items[0].textConversion.texts[0].confirmedText==='春日莱单');
 out.switched=await page.evaluate(()=>window.qa.job().items[0].textConversion.texts[0].textManual);assert.equal(out.switched,true);
 await page.getByRole('button',{name:'去字方式与质量',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'用模型局部去字',exact:true}).count(),0,'本地模式隐藏付费入口');
 const settings=page.getByRole('dialog',{name:'去字设置',exact:true});await settings.locator('.pop-trigger').click();
 const option=page.locator('.pop-item').filter({hasText:'自动（可能多计费一次）'});await option.hover();await page.waitForTimeout(250);await option.click();
 await page.waitForFunction(()=>window.qa.job().textRepairPolicy==='auto');
 out.policyUi=await page.evaluate(()=>{const q=window.qa,j=q.job();return {policy:j.textRepairPolicy,ready:q.rules.quickElementReady(j,j.items[0])};});
 assert.deepEqual(out.policyUi,{policy:'auto',ready:true});await page.getByRole('button',{name:'用模型局部去字',exact:true}).waitFor();
 return out;
},{plugins:[plugin],extraSource});
await report('p18-runtime',result);assert.ok(result.checks.every(c=>c.pass));console.log(result.checks.map(c=>'通过：'+c.name).join('\n'));

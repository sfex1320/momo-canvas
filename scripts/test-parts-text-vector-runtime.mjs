import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import http from 'node:http';
import {measureModes} from './qa/parts-p5b-contrast.mjs';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p4/runtime-extra');await mkdir(dir,{recursive:true});
const source=`
import React from 'react';import {createRoot} from 'react-dom/client';
import {useBoard} from './src/core/stores/boardStore';import {useUi} from './src/core/stores/uiStore';
import * as text from './src/core/partsText';import * as assembly from './src/core/partsAssembly';import * as vector from './src/core/partsVector';import {quickElementFingerprint} from './src/core/quickElementRules';import {editQuickElements,quickElementsBusy,stopQuickElements} from './src/core/quickElements';
import {sampleTextColor} from './src/core/partsTextColor';import {PosterRebuildPanel} from './src/modules/canvas/PosterRebuildPanel';
import {QuickElementsPanel} from './src/modules/canvas/QuickElementsPanel';import {readPsd} from 'ag-psd';import {PartTextControls} from './src/modules/canvas/parts/PartTextControls';import {AssembleStep} from './src/modules/canvas/parts/AssembleStep';import {ExportStep} from './src/modules/canvas/parts/ExportStep';
const root=createRoot(document.getElementById('root'));
const c=document.createElement('canvas');c.width=200;c.height=100;const cc=c.getContext('2d');cc.fillStyle='#eeeeee';cc.fillRect(20,10,160,80);cc.fillStyle='#123456';cc.font='18px Arial';cc.fillText('HELLO',50,50);const hd=c.toDataURL();
const sheet=document.createElement('canvas');sheet.width=400;sheet.height=200;sheet.getContext('2d').fillStyle='#ffffff';sheet.getContext('2d').fillRect(0,0,400,200);sheet.getContext('2d').drawImage(c,80,40);const src=sheet.toDataURL();
function job(){return useBoard.getState().nodes.find(n=>n.id==='source').data.quickElementJob;}
function reset(){const j={version:1,id:'text-test',sourceNodeId:'source',boardId:'text-board',sourceSrc:src,sourceSize:{width:400,height:200},revision:0,requirements:'',config:{resolution:'original',quality:'auto',view:'original'},items:[]};
const item={id:'A',name:'标牌',role:'subject',description:'',box:[.2,.2,.5,.5],selected:true,status:'done',placement:{box:[.2,.2,.5,.5],fit:'contain',deviation:0,manual:true}};item.result={src:hd,rawSrc:hd,width:200,height:100,alpha:{kind:'transparent',transparentFraction:.3,visibleFraction:.7,message:'透明'},method:'redraw',inputFingerprint:quickElementFingerprint(j,item),meetsTarget:true,reviewed:true};j.items=[item];
useBoard.setState({activeId:'text-board',loaded:false,nodes:[{id:'source',type:'image',position:{x:0,y:0},data:{src,name:'标牌总稿',quickElementJob:j}}],edges:[],boards:{'text-board':{meta:{id:'text-board',name:'文字测试',createdAt:1,updatedAt:1},nodes:[],edges:[]}},archived:{}});window.fixture.ocrCalls=[];return j;}
let stage='text';function View(){const nodes=useBoard(s=>s.nodes),j=job();const [busy,setBusy]=React.useState(false);const onPatch=p=>editQuickElements(job(),p);const onAction=async fn=>{setBusy(true);try{await fn();}catch(e){window.fixture.error=e.message;}finally{setBusy(false);}};
return <div style={{width:stage==='text'?500:'100%',maxHeight:850,overflow:'auto',padding:12}}>{stage==='poster'?<PosterRebuildPanel nodeId="source" onClose={()=>{}} onBack={()=>window.fixture.back=true} fixture={{job:{...text.partTextJob(j.items[0]),sourceNodeId:'source',boardId:j.boardId,sourceSrc:j.sourceSrc},fonts:[]}}/>:stage==='panel'?<QuickElementsPanel nodeId="source" onClose={()=>{}} onPoster={()=>{}}/>:stage==='text'?<PartTextControls job={j} item={j.items[0]} busy={busy} onPatch={onPatch} onAction={onAction}/>:stage==='assembly'?<AssembleStep job={j} busy={busy} onPatch={onPatch} onAction={onAction} onError={m=>window.fixture.error=m} onRedraw={()=>{}}/>:<ExportStep job={j} busy={busy} onAction={onAction} onError={m=>window.fixture.error=m}/>}</div>}
window.fixture={text,assembly,vector,useBoard,useUi,job,reset,editQuickElements,quickElementsBusy,stopQuickElements,readPsd,sampleTextColor,quickElementFingerprint,originalPixels:cc.getImageData(0,0,200,100).data,ocrCalls:[],ocrMode:'normal',installed:true,repairCalls:[],render(s='text'){stage=s;root.render(<View key={s}/>);},hd};reset();window.fixture.render();
`;
const stubs={
 poster:`export const refineScenePixels=()=>{throw Error("未授权")};export const refineScenePixelBatch=refineScenePixels;export const calibrateScenePlanes=refineScenePixels;export const posterFonts=async()=>{if(!window.fixture.installed)throw Error('本地海报环境未安装，请运行 tools/poster/setup.ps1');return [{postScriptName:'ArialMT',family:'Arial',label:'Arial'}];};
 export const recognizePoster=async(src,signal)=>{window.fixture.ocrCalls.push(src);if(window.fixture.ocrMode==='wait')await new Promise(r=>window.fixture.release=r);signal.throwIfAborted();return window.fixture.ocrMode==='empty'?[]:[{text:'HELLO',polygon:[[48,30],[112,30],[112,52],[48,52]],confidence:.98}];};
 export const repairPoster=async(src,mask,signal,method)=>{window.fixture.repairCalls.push({src,mask,method});const c=document.createElement('canvas');c.width=200;c.height=100;c.getContext('2d').fillStyle='#f00000';c.getContext('2d').fillRect(0,0,200,100);return {src:c.toDataURL(),method:'lama',needsReview:true};};`,
 path:`export const appDataDir=async()=>'/stub';export const join=async(...p)=>p.join('/');export const basename=p=>p.split('/').pop();export const extname=p=>'.png';export const dirname=p=>'/stub';`,
 fs:`export const exists=async()=>window.fixture.installed;export const writeFile=async()=>{};export const remove=async()=>{};export const mkdir=async()=>{};export const readFile=async()=>new Uint8Array();export const readDir=async()=>[];export const stat=async()=>({});export const rename=async()=>{};export const copyFile=async()=>{};export const readTextFile=async()=>'';export const writeTextFile=async()=>{};`,
 vector:`export const currentMainImage=()=>{throw Error('不调用矢量引擎')};export const nodeRevision=currentMainImage;export const probeVectorSource=currentMainImage;export const replaceVectorDraft=currentMainImage;export const saveVectorDraft=currentMainImage;export const readVectorDraft=n=>n?.data.vectorRebuild;`
};
const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'tsx'},bundle:true,loader:{'.md':'text','.css':'empty'},platform:'browser',format:'esm',write:false,define:{'import.meta.env.DEV':'false'},plugins:[{name:'local-only',setup(b){
 b.onResolve({filter:/\?raw$/},a=>({path:resolve(a.resolveDir,a.path.replace(/\?raw$/,'')),namespace:'raw'}));
 b.onLoad({filter:/.*/,namespace:'raw'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));
 // 海报 fixture 是开发入口，按 Vite 开发模式编译这一真实组件。
 b.onLoad({filter:/PosterRebuildPanel\.tsx$/},async a=>({contents:(await readFile(a.path,'utf8')).replaceAll('import.meta.env.DEV','true'),loader:'tsx'}));
 b.onResolve({filter:/posterLocal$|@tauri-apps\/api\/path$|@tauri-apps\/plugin-fs$|vectorRebuild\/store$/},a=>({path:a.path.includes('posterLocal')?'poster':a.path.includes('vectorRebuild')?'vector':a.path.includes('plugin-fs')?'fs':'path',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
}}]});
let css='';for(const path of ['src/styles/theme.css','src/styles/base.css','src/modules/canvas/canvas.css','src/modules/canvas/quickElements.css','src/modules/canvas/posterRebuild.css'])css+=await readFile(path,'utf8');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/bundle.js'?'text/javascript':req.url==='/style.css'?'text/css':'text/html');res.end(req.url==='/bundle.js'?bundle.outputFiles[0].contents:req.url==='/style.css'?css:'<html data-theme="light"><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));let count=0;const checks=[];const ok=(name,fn=()=>{})=>{fn();count++;checks.push(name);console.log('通过：'+name);};
await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('data:')||r.request().url().startsWith('blob:')?r.continue():r.abort());
try {
 await page.addInitScript(()=>{window.EyeDropper=undefined;});
 await page.goto(origin);await page.waitForFunction(()=>window.fixture?.job());
 assert.equal(await page.getByText('保留位图（默认）',{exact:true}).count(),1);ok('逐件默认保留位图，OCR未触发');assert.equal(await page.evaluate(()=>window.fixture.ocrCalls.length),0);
 const fingerprint=await page.evaluate(()=>{const q=window.fixture,j=q.job();return {actual:q.assembly.partsAssemblyFingerprint(j),expected:JSON.stringify([j.sourceSrc,j.sourceSize,j.items.filter(i=>i.selected).map(i=>[i.id,i.result?.src,i.placement]),2,'sampled',undefined])};});ok('默认关闭时保留P2组装指纹兼容',()=>assert.equal(fingerprint.actual,fingerprint.expected));
 await page.locator('.qe-text-controls .pop-trigger').first().click();await page.getByRole('button',{name:'转为可编辑文字'}).click();
 await page.getByRole('button',{name:'识别本件文字（本地）',exact:true}).click();await page.getByRole('textbox',{name:'校对文字'}).waitFor();
 const recognized=await page.evaluate(()=>({calls:window.fixture.ocrCalls.length,texts:window.fixture.job().items[0].textConversion.texts}));ok('透明件黑白衬底OCR去重，一条文字待逐条校对',()=>{assert.equal(recognized.calls,2);assert.equal(recognized.texts.length,1);assert.equal(recognized.texts[0].confirmed,false);assert.equal(recognized.texts[0].color,'#123456');});
 const sampled=await page.evaluate(()=>{const q=window.fixture,c=q.job().items[0].textConversion,t=c.texts[0],s=q.sampleTextColor(q.originalPixels,200,100,{box:t.sourceBox,polygon:t.sourcePolygon});return {actual:t.color,expected:s.color,candidates:c.colorCandidates[t.id],expectedCandidates:s.candidates.map(c=>c.color)};});
 ok('识别颜色和候选来自新的纯函数',()=>{assert.equal(sampled.actual,sampled.expected);assert.deepEqual(sampled.candidates,sampled.expectedCandidates);});
 assert.equal(await page.getByRole('button',{name:'屏幕取色',exact:true}).count(),0);ok('无EyeDropper时隐藏屏幕取色');
 const hex=page.getByRole('textbox',{name:'文字颜色十六进制'}),beforeInvalid=await page.evaluate(()=>window.fixture.job().revision);
 await hex.fill('#xyzxyz');await hex.press('Enter');assert.equal(await hex.getAttribute('aria-invalid'),'true');assert.equal(await page.getByRole('alert').innerText(),'请输入 #rrggbb');assert.equal(await page.evaluate(()=>window.fixture.job().revision),beforeInvalid);ok('非法十六进制拒绝提交并提示');
 await hex.fill('#123456');await hex.press('Enter');
 await page.evaluate(()=>{const q=window.fixture,j=q.job(),item=j.items[0],c=item.textConversion;q.editQuickElements(j,{items:[{...item,textConversion:{...c,colorCandidates:{...c.colorCandidates,[c.texts[0].id]:[...c.colorCandidates[c.texts[0].id].slice(0,3),'#abcdef']}}}]});});
 await page.getByRole('button',{name:'候选颜色 #abcdef',exact:true}).click();assert.equal(await page.evaluate(()=>window.fixture.job().items[0].textConversion.texts[0].color),'#abcdef');ok('候选色块点击应用');
 await page.evaluate(()=>{window.EyeDropper=class{async open(){return {sRGBHex:'#654321'};}};window.fixture.render();});await page.getByRole('button',{name:'屏幕取色',exact:true}).click();await page.waitForFunction(()=>window.fixture.job().items[0].textConversion.texts[0].color==='#654321');ok('EyeDropper存在时可取色');
 const nativeInput=page.getByRole('group',{name:'文字颜色',exact:true}).locator('input[type=color]'),beforeNative=await page.evaluate(()=>window.fixture.job().revision);
 await nativeInput.evaluate(e=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(const v of ['#234567','#345678','#123456']){set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}));}});
 await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>window.fixture.job().revision),beforeNative);await page.waitForFunction(n=>window.fixture.job().revision===n+1,beforeNative);assert.equal(await page.evaluate(()=>window.fixture.job().items[0].textConversion.texts[0].color),'#123456');ok('原生连续取色300ms合并一次提交');
 assert.equal(await page.getByRole('button',{name:'去字并检查残留'}).isDisabled(),true);ok('未校对和未选字体拦截去字');
 await page.getByRole('checkbox',{name:'已校对本条'}).check();
 await page.locator('.qe-text-row .pop-trigger').first().click();await page.getByRole('button',{name:'Arial',exact:true}).click();
 await page.getByRole('button',{name:'去字并检查残留'}).click();await page.getByAltText('去字候选').waitFor();
 const residual=await page.evaluate(async()=>{const q=window.fixture,item=q.job().items[0],c=item.textConversion;const a=new Image(),b=new Image();a.src=item.result.src;b.src=c.candidate.src;await Promise.all([a.decode(),b.decode()]);const c1=document.createElement('canvas');c1.width=200;c1.height=100;const ctx=c1.getContext('2d');ctx.drawImage(a,0,0);const before=ctx.getImageData(0,0,200,100).data;ctx.clearRect(0,0,200,100);ctx.drawImage(b,0,0);const after=ctx.getImageData(0,0,200,100).data;const mask=new Image();mask.src=q.repairCalls[0].mask;await mask.decode();ctx.clearRect(0,0,200,100);ctx.drawImage(mask,0,0);const md=ctx.getImageData(0,0,200,100).data;let outsideEqual=true,insideChanged=0;for(let k=0;k<md.length;k+=4){if(!md[k]){for(let j=0;j<4;j++)if(before[k+j]!==after[k+j])outsideEqual=false;}else if(before[k]!==after[k])insideChanged++;}return {candidate:c.candidate,original:item.result.src===q.hd,outsideEqual,insideChanged,method:q.repairCalls[0].method};});
 ok('LaMa候选残字拦截、原高清保留且蒙版外逐像素不变',()=>{assert.equal(residual.method,'lama');assert.equal(residual.original,true);assert.equal(residual.outsideEqual,true);assert.ok(residual.insideChanged>0);assert.equal(residual.candidate.adopted,false);assert.ok(residual.candidate.residuals.length);});
 await hex.fill('#234567');await hex.press('Enter');const recolored=await page.evaluate(()=>window.fixture.job().items[0].textConversion);ok('改颜色保留去字候选，只清文字缓存',()=>{assert.deepEqual(recolored.candidate,residual.candidate);assert.equal(recolored.rendered,undefined);});
 const measurements=[];
 const shots=async name=>{for(const theme of ['light','dark','black'])for(const width of [1280,1440]){await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.mouse.move(0,0);await page.waitForTimeout(220);const buffer=await page.screenshot({path:join(dir,`${name}-${theme}-${width}.png`)});if(name==='panel-text-review'){measurements.push(await measureModes(page,buffer,{theme,width,after:process.env.P5B_PHASE!=='before'}));await writeFile(join(dir,'contrast.json'),JSON.stringify(measurements,null,2));}assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}};
 await shots('text-review');await page.evaluate(()=>{window.fixture.useUi.setState({quickElementStep:3});window.fixture.render('panel');});await page.locator('.qe-dialog[data-parts-step="3"] .qe-item-trigger').click();await page.locator('.qe-item-popover .qe-text-candidate').waitFor();await shots('panel-text-review');
 assert.equal(await page.locator('.poster-head').getByText('拆件重绘',{exact:true}).count(),1);assert.equal(await page.getByRole('dialog',{name:'拆件重绘',exact:true}).count(),1);ok('头部拆件重绘可见文字一次，dialog名称保留');
 await page.evaluate(()=>window.fixture.render('poster'));await page.getByRole('button',{name:'拆件重绘',exact:true}).click();assert.equal(await page.evaluate(()=>window.fixture.back),true);assert.equal(await page.getByRole('button',{name:'快速拆件',exact:true}).count(),0);ok('海报面板共用模式切换，返回为拆件重绘');
 await page.evaluate(()=>window.fixture.render('text'));await page.getByRole('button',{name:'仍采用',exact:true}).click();await page.waitForFunction(()=>window.fixture.job().items[0].textConversion.candidate.adopted);
 // 直接调用真实分层编码与readPsd，避免导出下载路径影响层语义断言。
 const psdData=await page.evaluate(async()=>{const q=window.fixture;let j=q.job();if(!j.assembly?.groupId)j=await q.assembly.assembleParts(j,{outputScale:2,background:'sampled'});return {groupId:j.assembly.groupId,current:q.assembly.partsAssemblyCurrent(j),members:q.useBoard.getState().nodes.filter(n=>n.parentId===j.assembly.groupId).map(n=>({id:n.id,data:n.data})),data:await q.assembly.partsExportData(j)};});
 assert.equal(psdData.current,true);const textNode=psdData.members.find(n=>n.data.posterText);ok('组装创建原生文字成员，位于所属位图件之上',()=>{assert.ok(textNode);assert.equal(psdData.members.at(-1).id,textNode.id);assert.equal(textNode.data.posterText.confirmedText,'HELLO');assert.equal(textNode.data.posterText.fontPostScriptName,'ArialMT');});
 await hex.fill('#456789');await hex.press('Enter');await page.waitForFunction(()=>window.fixture.useBoard.getState().nodes.some(n=>n.data.posterText?.color==='#456789'));
 const recoloredGroup=await page.evaluate(()=>{const q=window.fixture,j=q.job();return {current:q.assembly.partsAssemblyCurrent(j),candidate:j.items[0].textConversion.candidate,groupId:j.assembly.groupId,texts:q.useBoard.getState().nodes.filter(n=>n.data.posterText).map(n=>n.data.posterText.color)};});ok('已采用且已组装改色自动更新原组文字成员',()=>{assert.equal(recoloredGroup.current,true);assert.equal(recoloredGroup.groupId,psdData.groupId);assert.equal(recoloredGroup.candidate.src,residual.candidate.src);assert.equal(recoloredGroup.candidate.adopted,true);assert.deepEqual(recoloredGroup.texts,['#456789']);});
 await page.evaluate(()=>window.fixture.render('assembly'));await page.getByRole('button',{name:'矢量化',exact:true}).click();
 const vectorId=await page.evaluate(()=>window.fixture.useUi.getState().vectorRebuildNodeId);ok('矢量入口目标是正确组成员',()=>assert.equal(vectorId,psdData.members.find(n=>n.data.partsSource.itemId==='A').id));
 await shots('assembly-text');await page.evaluate(()=>{window.fixture.useUi.setState({quickElementStep:4});window.fixture.render('panel');});await page.locator('.qe-dialog[data-parts-step="4"] .qe-text-controls').waitFor();await shots('panel-assembly');
 await page.evaluate(()=>{window.fixture.useUi.setState({quickElementStep:5});window.fixture.render('panel');});await page.locator('.qe-dialog[data-parts-step="5"]').waitFor();await shots('panel-export');await page.locator('.qe-dialog .qe-controls').evaluate(el=>el.scrollTop=el.scrollHeight);await shots('panel-export-vector');await page.evaluate(()=>window.fixture.render('export'));await shots('export-vector');
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'导出分层 PSD',exact:true}).click();const download=await downloadPromise;await download.saveAs(join(dir,'native-text.psd'));
 const {readPsd}=require('ag-psd'),read=readPsd(await readFile(join(dir,'native-text.psd')),{skipCompositeImageData:true,skipLayerImageData:true}),native=read.children.find(l=>l.text);
 ok('PSD readPsd回读文字、字体和放置坐标正确',()=>{assert.equal(native.text.text,'HELLO');assert.equal(native.text.style.font.name,'ArialMT');const t=textNode.data.posterText,m=t.transform;assert.deepEqual(native.text.transform,[m[0],m[1],m[2],m[3],m[4]+m[2]*t.baselinePx,m[5]+m[3]*t.baselinePx]);assert.equal(native.left,Math.round(textNode.data.elemMeta.box[0]*read.width));});
 for(const fit of ['contain','stretch']){
  const old=fit==='contain'?[.2,.2,.5,.5]:[.2,.1,.5,.7];
  await page.evaluate(({fit,box})=>{const q=window.fixture,j=q.job();q.editQuickElements(j,{items:j.items.map(i=>({...i,placement:{...i.placement,fit,box,manual:true}}))});q.render('assembly');},{fit,box:old});
  const overlay=page.locator('.qe-assembly-stage .poster-plan-box').first();await overlay.waitFor();await page.waitForFunction(()=>document.querySelector('.qe-assembly-stage img'));
  const boxBefore=await overlay.boundingBox(),stage=await page.locator('.qe-assembly-stage').boundingBox();
  const geometry=await overlay.evaluate(e=>({left:parseFloat(e.style.left)/100,top:parseFloat(e.style.top)/100,width:parseFloat(e.style.width)/100,height:parseFloat(e.style.height)/100}));
  ok(fit+'④框贴合可见像素，手动放置也补齐alpha',()=>{const expected=[old[0]+old[2]*.1,old[1]+old[3]*.1,old[2]*.8,old[3]*.8];Object.values(geometry).forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-9));});
  await page.mouse.move(boxBefore.x+boxBefore.width/2,boxBefore.y+boxBefore.height/2);await page.mouse.down();await page.mouse.move(boxBefore.x+boxBefore.width/2+stage.width*.03,boxBefore.y+boxBefore.height/2+stage.height*.02);await page.mouse.up();
  await page.waitForFunction(x=>Math.abs(window.fixture.job().items[0].placement.box[0]-x)<.003,old[0]+.03);
  const dragged=await page.evaluate(()=>window.fixture.job().items[0].placement);
  ok(fit+'拖动可见框反算整图放置正确',()=>{assert.ok(Math.abs(dragged.box[0]-old[0]-.03)<.003);assert.ok(Math.abs(dragged.box[1]-old[1]-.02)<.003);assert.deepEqual(dragged.alpha,[.1,.1,.8,.8]);assert.equal(dragged.manual,true);});
  await page.waitForTimeout(150);const current=await overlay.boundingBox(),ratio=current.width/current.height;
  await overlay.locator('[data-resize=se]').hover();await page.mouse.down();await page.mouse.move(current.x+current.width+15,current.y+current.height+8);await page.mouse.up();await page.waitForTimeout(200);
  const scaled=await overlay.boundingBox();ok(fit+'缩放保持当前可见框像素比例',()=>assert.ok(Math.abs(scaled.width/scaled.height-ratio)<.015));
 }
 await shots('visible-boxes');
 await page.evaluate(()=>{const q=window.fixture,j=q.job(),i=j.items[0],second={...i,id:'B',name:'辅助标牌',textConversion:undefined,placement:{...i.placement,box:[.65,.2,.25,.25],manual:true}};second.result={...i.result,inputFingerprint:q.quickElementFingerprint(j,second)};q.editQuickElements(j,{items:[i,second]});q.useUi.setState({quickElementStep:4});q.render('panel');});
 await page.locator('.qe-assembly-stage .poster-plan-box').nth(1).waitFor();
 const idleBox=page.locator('.qe-assembly-stage .poster-plan-box').nth(1),idleName=idleBox.locator('.poster-plan-box-name');
 await page.mouse.move(0,0);assert.equal(await idleName.evaluate(e=>getComputedStyle(e).fontSize),'0px');await idleBox.hover();assert.equal(await idleName.evaluate(e=>getComputedStyle(e).fontSize),'11px');ok('未选框仅序号细边，悬停显示名称');await shots('panel-visible-boxes');
 await page.evaluate(()=>{const q=window.fixture,j=q.job();q.editQuickElements(j,{items:j.items.filter(i=>i.id==='A')});q.render('text');});
 await page.evaluate(async()=>{const q=window.fixture;await q.assembly.assembleParts(q.job());q.render('export');});
 for(const includeBitmaps of [false,true]){
  if(includeBitmaps)await page.getByRole('checkbox',{name:'包含未矢量化部件'}).check();
  const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'导出原位矢量总稿 SVG',exact:true}).click();const path=join(dir,`editable-${includeBitmaps?'mixed':'vector'}.svg`);await (await downloaded).saveAs(path);
  const svg=await readFile(path,'utf8'),parsed=await page.evaluate(svg=>{const d=new DOMParser().parseFromString(svg,'image/svg+xml');return {texts:[...d.querySelectorAll('text')].map(t=>t.textContent),images:d.querySelectorAll('image').length};},svg);
  ok('⑤实际SVG导出保留P4可编辑文字且无文字位图：'+includeBitmaps,()=>{assert.deepEqual(parsed.texts,['HELLO']);assert.equal(parsed.images,includeBitmaps?1:0);});
 }
 await page.evaluate(()=>window.fixture.render('text'));await page.getByRole('button',{name:'改用位图',exact:true}).click();await page.waitForFunction(()=>!window.fixture.useBoard.getState().nodes.some(n=>n.data.posterText));ok('切回位图自动更新原组，文字成员移除');
 const svg=await page.evaluate(()=>{const q=window.fixture,rows=[{id:'A',name:'矢量',box:[.2,.2,.5,.5],svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 200 100"><defs><clipPath id="c"><rect x="10" y="20" width="200" height="100"/></clipPath></defs><path d="M10 20H210V120H10Z" clip-path="url(#c)" fill="#123456"/></svg>'},{id:'B',name:'未矢量化',box:[0,0,.1,.1],bitmap:q.hd}];const size={width:800,height:400},a=q.vector.buildPartsSvg(rows,size),b=q.vector.buildPartsSvg(rows,size,{includeBitmaps:true,backgroundColor:'#ffffff'}),doc=new DOMParser().parseFromString(b,'image/svg+xml');return {a,b,count:doc.querySelectorAll('svg > g[data-part]').length,images:doc.querySelectorAll('image').length,parse:doc.querySelector('parsererror')===null};});
 ok('总稿SVG可解析、默认排除未矢量化件、显式嵌入位图及底色',()=>{assert.equal(svg.count,2);assert.equal(svg.images,1);assert.equal(svg.parse,true);assert.ok(!svg.a.includes('data-part="B"'));assert.match(svg.b,/url\(#p0_c\)/);});await writeFile(join(dir,'assembly.svg'),svg.b);

 const selected=await page.evaluate(()=>{const q=window.fixture,j=q.job(),n=q.vector.partMember(j,'A');const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><path d="M0 0H200V100H0Z" fill="#123456"/></svg>';q.useBoard.getState().updateData(n.id,{vectorRebuild:{nodeId:n.id,boardId:j.boardId,execution:'done',source:{src:n.data.src},selectedCandidateId:'selected',candidates:[{id:'other',quality:{status:'PASS'},svg:svg.replace('#123456','#ffffff')},{id:'selected',quality:{status:'PASS'},svg}]}},{result:true});return q.vector.readPartVector(q.vector.partMember(q.job(),'A')).candidate.id;});
 ok('公开读取口使用当前选定SVG候选',()=>assert.equal(selected,'selected'));
 await page.evaluate(()=>window.fixture.render('export'));assert.equal(await page.getByText('标牌 · 已矢量化',{exact:true}).count(),1);
 const pdfButton=page.getByRole('button',{name:'导出原位矢量总稿 PDF',exact:true});assert.equal(await pdfButton.isDisabled(),true);assert.match(await pdfButton.getAttribute('title'),/仅.*桌面版/);assert.equal(await page.getByText('PDF 按当前 DPI 换算实际尺寸；含位图时为混合 PDF。',{exact:true}).count(),1);ok('P5浏览器PDF置灰并说明DPI与混合语义');
 assert.equal(await page.getByText('文字为可编辑文字，编辑需本机安装同名字体',{exact:true}).count(),1);ok('P5c导出卡片说明可编辑文字的本机字体要求');
 for(const theme of ['light','dark','black']){
  await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);await page.setViewportSize({width:640,height:800});await pdfButton.scrollIntoViewIfNeeded();
  const fit=await page.evaluate(()=>{const buttons=[...document.querySelectorAll('.qe-export-card .qe-toolbar button')].map(b=>b.getBoundingClientRect());return buttons.every(r=>r.left>=0&&r.right<=innerWidth)&&document.documentElement.scrollWidth<=innerWidth;});assert.equal(fit,true);
  await page.screenshot({path:join(dir,'p5-export-'+theme+'-640.png')});
 }
 ok('P5导出卡片三主题640px按钮无水平溢出');await page.setViewportSize({width:1280,height:900});
 const svgDownload=page.waitForEvent('download');await page.getByRole('button',{name:'导出原位矢量总稿 SVG',exact:true}).click();await (await svgDownload).saveAs(join(dir,'selected.svg'));const chosenSvg=await readFile(join(dir,'selected.svg'),'utf8');assert.match(chosenSvg,/#123456/);assert.ok(!chosenSvg.includes('#ffffff'));ok('⑤导出使用当前矢量选择，默认不包含底色');
 const zipDownload=page.waitForEvent('download');await page.getByRole('button',{name:'导出素材包 ZIP',exact:true}).click();await (await zipDownload).saveAs(join(dir,'assets.zip'));const JSZip=require('jszip'),zip=await JSZip.loadAsync(await readFile(join(dir,'assets.zip'))),manifest=JSON.parse(await zip.file('素材信息.json').async('string'));assert.equal(manifest.items[0].vector.status,'已矢量化');assert.match(await zip.file(manifest.items[0].vector.filename).async('string'),/#123456/);ok('素材包包含逐件SVG并在素材信息中标注');
 for(const change of ['stop','source','revision','board']){
  await page.evaluate(()=>{const q=window.fixture;q.installed=true;q.reset();q.ocrMode='wait';q.pending=q.text.recognizePartText(q.job(),'A').then(()=>false,()=>true);});await page.waitForFunction(()=>window.fixture.ocrCalls.length>0);
  await page.evaluate(change=>{const q=window.fixture,j=q.job();if(change==='stop')q.stopQuickElements(j);else if(change==='board')q.useBoard.setState({activeId:'other'});else q.useBoard.getState().updateData('source',change==='source'?{src:'changed'}:{quickElementJob:{...j,revision:j.revision+1}},{result:true});q.release();},change);
  const state=await page.evaluate(async()=>{const q=window.fixture;return {cancelled:await q.pending,busy:q.quickElementsBusy('text-test'),text:q.job().items[0].textConversion};});ok('文字任务 '+change+' 防止迟到写回并释放任务',()=>{assert.equal(state.cancelled,true);assert.equal(state.busy,false);assert.equal(state.text,undefined);});
 }
 await page.evaluate(async()=>{const q=window.fixture;q.reset();q.ocrMode='empty';await q.text.recognizePartText(q.job(),'A');});assert.equal(await page.evaluate(()=>window.fixture.job().items[0].textConversion.texts.length),0);ok('OCR无命中不创建文字层或自动去字');
 await page.evaluate(()=>{const q=window.fixture;q.installed=false;q.reset();q.render();});await page.locator('.qe-text-controls .pop-trigger').first().click();await page.getByRole('button',{name:'转为可编辑文字'}).click();await page.getByText('本地海报环境未安装，请运行 tools/poster/setup.ps1',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'识别本件文字（本地）'}).isDisabled(),true);ok('OCR环境缺失时识别置灰并给安装入口');
 ok('无浏览器未捕获异常',()=>assert.deepEqual(errors,[]));
}catch(e){await writeFile(join(dir,'failure.json'),JSON.stringify(await page.evaluate(()=>({error:window.fixture?.error,job:window.fixture?.job(),html:document.body.innerText})),null,2));await page.screenshot({path:join(dir,'failure.png')});throw e;}finally{await writeFile(join(dir,'results.json'),JSON.stringify({count,checks,errors},null,2));await browser.close();await new Promise(r=>server.close(r));}
console.log(`文字与矢量运行时 ${count} 项通过`);
const {spawnSync}=await import('node:child_process');
const geometry=spawnSync(process.execPath,['scripts/test-parts-svg-text-runtime.mjs'],{env:{...process.env,MOMO_QA_EVIDENCE:join(dir,'svg-text-geometry')},stdio:'inherit'});
assert.equal(geometry.status,0,'原生SVG文字与canvas外接框必须一致');
const sheet=spawnSync(process.execPath,['scripts/test-parts-text-sheet-runtime.mjs'],{env:{...process.env,MOMO_QA_EVIDENCE:join(dir,'sheet')},stdio:'inherit'});
assert.equal(sheet.status,0,'总稿文字、竖排与批量开关运行时必须通过');

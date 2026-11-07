import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {runtimeQA} from './qa/p13-parts-runtime.mjs';
import {fixture,realJob,report,evidence} from './qa/p13-text-harness.mjs';
const job=await realJob(),src=await fixture('real-20261106/assets/blob-68007130e305.png');
const rules=await readFile('src/core/quickElementRules.ts','utf8'),baseline=execFileSync('git',['show',(process.env.MOMO_QA_BASELINE_REF??'bcac3226b69093843206e584cb5fcac36de0f95a')+':src/core/quickElementRules.ts'],{encoding:'utf8'});
for(const [start,end] of [['export function quickElementFingerprint','function compactFingerprint']]){
 // W1 合法调整请求提示词；本测试只冻结已付费结果的指纹输入，请求行为另由描述/重绘回归覆盖。
 const section=s=>{const a=s.indexOf(start),b=s.indexOf(end,a);assert.ok(a>=0&&b>a,'基线必须包含完整指纹函数');return s.slice(a,b).replace(/\r\n/g,'\n');};assert.equal(section(rules),section(baseline),start+' 必须保持基线输入逐字不变');
}
const result=await runtimeQA(async page=>{const result=await page.evaluate(async({job,src})=>{
 const q=window.qa;q.reset(src,job.sourceSize);
 const analyzed=[];for(const item of job.items){const a=await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src},box:item.box,texts:item.textConversion.texts,ignored:item.textConversion.ignored});analyzed.push({name:item.name,...a});}
 const original=job.items.at(-1);if(!analyzed.at(-1).textOnly)return {analyzed};
 const crop=q.rules.quickElementPixelBox(original.box,job.sourceSize);q.rows=original.textConversion.texts.map(t=>({text:t.confirmedText,confidence:.99,polygon:t.sourcePolygon.map(([x,y])=>[x-crop.x,y-crop.y])}));
 const ocrInput=q.save({...q.job(),items:[{...original,result:undefined,textConversion:undefined,textMode:'editable'}]});await q.text.recognizeSheetPartText(ocrInput,original.id);const ocr=q.job().items[0].textConversion;
 // 夹具保留了用户对旧错误模型图的手动 placement；此处测默认总稿坐标，另测人工移动。
 const item={...original,result:undefined,placement:undefined,previousResults:undefined,status:'idle',textConversion:{...ocr,rendered:undefined}};
 let j=q.save({...q.job(),items:[item]});const quote=q.engine.quoteQuickElements(j);await q.engine.runQuickElements(j,[item.id],'redraw',()=>{},quote);j=q.job();
 const ready=q.rules.quickElementReady(j,j.items[0]),data=await q.assembly.partsExportData(j),psd=q.readPsd(await q.layeredPsdBytes(data),{skipCompositeImageData:true,skipLayerImageData:true});
 const clean=o=>o.map(l=>({name:l.name,text:l.text?.text,children:l.children?clean(l.children):undefined}));
 await q.assembly.exportParts(j,'svg');await q.assembly.exportParts(j,'pdf');await q.assembly.exportParts(j,'psd');await q.assembly.exportParts(j,'tiff');await q.assembly.exportParts(j,'zip');const zipBytes=Object.entries(q.files).find(([p])=>p.endsWith('.zip'))[1],zip=await q.JSZip.loadAsync(new Uint8Array(zipBytes));
 const invalid=q.rules.quickElementReady(j,{...j.items[0],box:[0,0,.2,.2]});
 const raster=q.engine.quoteQuickElements({...j,items:[{...j.items[0],textMode:'raster'}]});
 const native=data.layers.find(l=>l.posterText).posterText,scale=data.width/job.sourceSize.width,expected=item.textConversion.texts[0].transform;
 const moved={...j.items[0],placement:{box:[.1,.2,.3,.4],fit:'stretch',manual:true}},direct=await q.text.preparePartText(moved,job.sourceSize,q.fonts);
 const movedText=direct.textConversion.rendered[0].text,movedExpected=q.sheet.sheetTextToOutput(item.textConversion.texts[0],crop,{x:.1*job.sourceSize.width,y:.2*job.sourceSize.height,w:.3*job.sourceSize.width,h:.4*job.sourceSize.height},job.sourceSize);
 const protectedAnalysis=await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src},box:item.box,texts:item.textConversion.texts,ignored:item.textConversion.texts.map(t=>({text:t.confirmedText,polygon:t.sourcePolygon,confidence:.99,dismissed:true}))});
 const c=document.createElement('canvas');c.width=c.height=100;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,100,0);g.addColorStop(0,'#000');g.addColorStop(1,'#fff');x.fillStyle=g;x.fillRect(0,0,100,100);
 const gradientAnalysis=await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src:c.toDataURL()},box:[0,0,1,1],texts:[{...item.textConversion.texts[0],sourceBox:[0,0,100,100],sourcePolygon:[[0,0],[100,0],[100,100],[0,100]]}]});
 x.fillStyle='#fff';x.fillRect(0,0,100,100);x.fillStyle='#808080';x.fillRect(20,20,60,60);x.fillStyle='#f00';x.fillRect(4,4,3,3);
 const protectedTiny=await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src:c.toDataURL()},box:[0,0,1,1],texts:[{...item.textConversion.texts[0],sourceBox:[20,20,60,60],sourcePolygon:[[20,20],[80,20],[80,80],[20,80]]}],ignored:[{text:'小标记',polygon:[[4,4],[7,4],[7,7],[4,7]],confidence:.99,dismissed:true}]});
 const cold={...data.job,id:'p13-cold',items:data.job.items.map(i=>({...i,textConversion:{...i.textConversion,rendered:undefined}}))};cold.assembly.fingerprint=q.assembly.partsAssemblyFingerprint(cold);q.save(cold);const coldData=await q.assembly.partsExportData(cold),coldTexts=coldData.layers.filter(l=>l.posterText).length;
 q.review={before:(await q.pixels.runPartsPixelTask({type:'textCrop',image:{src},box:item.box})).png,after:(await q.pixels.runPartsPixelTask({type:'textCrop',image:{src:data.composite},box:item.box})).png};
 return {analyzed,ocr:{textOnly:ocr.textOnly,texts:ocr.texts.map(t=>({text:t.confirmedText,font:t.fontPostScriptName,color:t.color}))},protectedAnalysis,protectedTiny,gradientAnalysis,coldTexts,cost:quote.cost,models:quote.models,requests:q.requests.length,repairs:q.repairs.length,ready,result:{...j.items[0].result,src:undefined,rawSrc:undefined},invalid,rasterCost:raster.cost,rasterCards:raster.cards.size,layers:data.layers.map(l=>({name:l.name,text:l.posterText?.confirmedText,group:l.group})),mappingError:Math.max(...native.transform.slice(4).map((n,k)=>Math.abs(n-expected[k+4]*scale))),manualMappingError:Math.max(...movedText.transform.map((n,k)=>Math.abs(n-movedExpected.transform[k]))),psd:clean(psd.children),files:Object.keys(q.files),nativeCalls:q.calls.map(c=>({cmd:c.cmd,args:c.args})),svg:new TextDecoder().decode(new Uint8Array(Object.entries(q.files).find(([p])=>p.endsWith('.svg'))[1])),zip:Object.keys(zip.files),fontList:await zip.file('字体清单.txt')?.async('string')};
},{job,src});
 await page.evaluate(()=>{document.body.replaceChildren();document.body.style.cssText='margin:24px;background:#eee;color:#333;font:16px sans-serif;display:flex;gap:24px';for(const [key,title] of [['before','总稿裁片'],['after','原生文字导出（本机测试字体）']]){const section=document.createElement('section'),label=document.createElement('p'),image=document.createElement('img');label.textContent=title;image.src=window.qa.review[key];image.style.cssText='width:520px;display:block;background:white';section.append(label,image);document.body.append(section);}});
 await page.screenshot({path:evidence+'/text-only-preview.png'});return result;});
await report('text-only',result);
assert.equal(result.analyzed.at(-1).textOnly,true,'灰色 2027 必须识别为纯文字');assert.ok(result.analyzed.slice(0,-1).every(i=>!i.textOnly),'图形件不能成为纯文字');
assert.equal(result.cost,0);assert.match(result.models.join('；'),/1 件纯文字，不调用模型/);assert.equal(result.requests,0);assert.equal(result.repairs,0);assert.equal(result.result.method,'text-only');assert.equal(result.result.alpha.kind,'empty');assert.equal(result.ready,true);assert.equal(result.invalid,false);assert.equal(result.rasterCards,1);
assert.equal(result.ocr.textOnly,true);assert.equal(result.ocr.texts[0].text,'2027');assert.equal(result.protectedAnalysis.textOnly,false);assert.ok(result.mappingError<1,'原生文字直接映射总稿坐标');assert.ok(result.nativeCalls.some(c=>c.cmd==='layer_export_photoshop_tiff'));assert.ok(result.nativeCalls.some(c=>c.cmd==='parts_vector_pdf'&&c.args.allowLiveText===true));
assert.equal(result.manualMappingError,0);assert.match(result.ocr.texts[0].color,/^#c/,'实际 OCR 对满裁片大字也须取灰色');
assert.equal(result.gradientAnalysis.textOnly,false);assert.equal(result.coldTexts,1,'重开缺少渲染缓存的纯文字件须恢复原生文字');
assert.equal(result.protectedTiny.textOnly,false,'明确保护的小标记也不能按残余噪点丢掉');
assert.equal(result.layers.filter(l=>l.group).length,1);assert.equal(result.layers.filter(l=>l.text==='2027').length,1);assert.equal(result.psd.at(-1).children.length,1);assert.equal(result.psd.at(-1).children[0].text,'2027');assert.match(result.svg,/<text/);assert.ok(!result.svg.includes('<image'));assert.match(result.fontList,/2027/);assert.ok(result.files.some(f=>f.endsWith('.tif'))===false,'TIF 由原生桩命令写出，不伪造文件');
console.log('真实纯文字判定、零模型、PSD/TIF/SVG/PDF/ZIP 共用文字路径通过');

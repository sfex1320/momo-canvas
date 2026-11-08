import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
process.env.MOMO_QA_CACHE??=resolve('work/build-cache/p13-textq');process.env.MOMO_QA_EVIDENCE??=resolve('docs/qa/p13/p13-textq');
const {runtimeQA}=await import('./qa/p13-parts-runtime.mjs'),{report,evidence,fixture}=await import('./qa/p13-text-harness.mjs');
const exhibition=JSON.parse(await readFile('work/build-cache/parts-fixtures/p13-multisample-rows/exhibition.json','utf8')),exhibitionSrc=await fixture('real-20261106/assets/blob-68007130e305.png');
const colorResults=JSON.parse(await readFile(process.env.MOMO_QA_COLOR_RESULTS??evidence+'/color-real.json','utf8'));
const baseline=execFileSync('git',['show','9f04125278a900a6c6c70ac350c3ee646734bc65:src/core/partsAssembly.ts'],{encoding:'utf8'});
const plugin={name:'组装只读基线',setup(b){b.onResolve({filter:/^p13-textq-baseline$/},()=>({path:'assembly',namespace:'p13-base'}));b.onLoad({filter:/.*/,namespace:'p13-base'},()=>({contents:baseline,resolveDir:resolve('src/core'),loader:'ts'}));}};
const extraSource=`import {AssemblyLayers} from './src/modules/canvas/parts/AssemblyLayers';import {AssembleStep} from './src/modules/canvas/parts/AssembleStep';import {composePositionedLayers} from './src/core/layering';import * as baselineAssembly from 'p13-textq-baseline';
window.qa.baselineAssembly=baselineAssembly;window.qa.composePositionedLayers=composePositionedLayers;
window.qa.showAssembly=()=>{const j=window.qa.job();root.render(<div className="qe-dialog" style={{width:480}}><AssemblyLayers job={j} items={assembly.partsAssemblyItems(j,true)} size={j.sourceSize} selectedId="A" busy={false} onSelect={()=>{}} onPatchItem={()=>{}} onConfig={()=>{}} onRedraw={()=>{}} onVector={()=>{}} canVector={()=>false}/></div>);};
function AssemblyStepTest(){useBoard(s=>s.nodes);const q=window.qa,j=q.job();return <div className="qe-dialog" style={{width:1000,height:700}}><AssembleStep job={j} current={false} busy={false} onPatch={patch=>{const next={...q.job(),...patch,revision:q.job().revision+1};q.stepChanges.push({order:next.assembly.order,hidden:next.assembly.hidden,cacheHit:!!q.assembly.cachedPartsPreview(next)});q.save(next);}} onAction={()=>{}} onRedraw={()=>{}} onError={message=>{q.error=message;}} onPrepared={()=>{q.stepPrepared++;}}/></div>;}
window.qa.showStep=()=>{window.qa.stepPrepared=0;window.qa.stepChanges=[];root.render(<AssemblyStepTest/>);};`;
const result=await runtimeQA(async page=>{
 await page.addStyleTag({content:(await Promise.all(['src/styles/theme.css','src/styles/base.css','src/modules/canvas/canvas.css','src/modules/canvas/quickElements.css'].map(f=>readFile(f,'utf8')))).join('\n')});
 const out=await page.evaluate(async({exhibition,exhibitionSrc,colorResults})=>{
  const q=window.qa,c=document.createElement('canvas');c.width=400;c.height=240;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#b8a991';ctx.fillRect(0,0,400,240);ctx.fillStyle='#f5f0e8';ctx.fillRect(20,24,360,192);ctx.fillStyle='#dce6ef';ctx.fillRect(135,48,185,120);ctx.fillStyle='#181818';ctx.font='32px SimSun';ctx.fillText('满199包邮',60,110);const src=c.toDataURL();q.reset(src,{width:400,height:240});q.repairFill='#f5f0e8';
  let j=q.job();const masks=[],items=[];
  for(const [id,name,box,text,sourceBox]of [['A','完整行部件',[.05,.1,.9,.8],'满199包邮',[60,80,240,36]],['B','内嵌行部件',[.3375,.2,.4625,.5],'199包邮',[135,80,165,36]]]){
   const [x,y,w,h]=sourceBox,t=q.sheet.sheetTextsFromOcr([{text,confidence:.99,polygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]}],j.sourceSize)[0];Object.assign(t,{id:id==='A'?'outer-line':'inner-line',fontFamily:'SimSun',fontPostScriptName:'SimSun',fontConfirmed:true,color:'#181818'});
   const raw=await q.pixels.runPartsPixelTask({type:'textCrop',image:{src},box}),size=q.rules.quickElementPixelBox(box,j.sourceSize);let item={id,name,role:'decoration',description:'保持原样',box,selected:true,textMode:'editable',status:'done',placement:{box,fit:'stretch',manual:true,deviation:0},textConversion:{source:'sheet',sheetBox:box,sourceSize:j.sourceSize,baseSrc:src,mode:'editable',texts:[t]},result:{src:raw.png,rawSrc:raw.png,width:size.w,height:size.h,alpha:{kind:'opaque',message:'',transparentFraction:0,visibleFraction:1},method:'redraw',meetsTarget:true}};
   q.repairFill=id==='B'?'#dce6ef':'#f5f0e8';const reference=await q.text.partTextReference(j,item,raw.png,new AbortController().signal);item.result.inputFingerprint=q.rules.quickElementFingerprint(j,item);q.save({...j,items:[item]});const repaired=(await q.text.removePartText(q.job(),item.id)).items[0],clean={src:repaired.textConversion.candidate.src,annotated:reference.preprocessed,method:repaired.result.textRemoval.method};item={...item,result:{...item.result,src:clean.src}};item.result.inputFingerprint=q.rules.quickElementFingerprint(j,item);items.push(item);
   const px=await q.pixels.runPartsPixelTask({type:'textCrop',image:{src:clean.src},box:[0,0,1,1]});const im=new Image();im.src=px.png;await im.decode();const cv=document.createElement('canvas');cv.width=im.width;cv.height=im.height;const xctx=cv.getContext('2d');xctx.drawImage(im,0,0);const pixels=xctx.getImageData(0,0,cv.width,cv.height).data,b=q.rules.quickElementPixelBox(box,j.sourceSize),local=[x-b.x,y-b.y,w,h];let ink=0;for(let yy=Math.max(0,local[1]);yy<Math.min(cv.height,local[1]+h);yy++)for(let xx=Math.max(0,local[0]);xx<Math.min(cv.width,local[0]+w);xx++){const k=(yy*cv.width+xx)*4;if(pixels[k]<90&&pixels[k+1]<90&&pixels[k+2]<90)ink++;}masks.push({id,annotated:clean.annotated,method:clean.method,remainingDarkPixels:ink});
  }
  j=q.save({...j,items,assembly:{outputScale:1,background:'transparent',fingerprint:''}});const data=await q.assembly.partsExportData(j);q.save(data.job);const bytes=await q.layeredPsdBytes(data),psd=q.readPsd(bytes,{skipCompositeImageData:true,skipLayerImageData:true}),flatten=rows=>rows.flatMap(r=>[...(r.text?[r.text.text]:[]),...flatten(r.children??[])]);
  const native=data.layers.filter(l=>l.posterText).map(l=>l.posterText.confirmedText);q.r2Base=data.job;
  // 逐核心墨迹像素对照独立文字层，检测不透明上层底板是否遮掉整行的一部分。
  q.inkCoverage=async(src,layer,occluder)=>{
   const size=q.r2Base.sourceSize,expected=await q.composePositionedLayers([{name:'完整文字',src:layer.src,box:layer.box}],size.width,size.height);
   const pixels=async source=>{const im=new Image();im.src=source;await im.decode();const cv=document.createElement('canvas');cv.width=size.width;cv.height=size.height;const cx=cv.getContext('2d');cx.drawImage(im,0,0);return cx.getImageData(0,0,cv.width,cv.height).data;};
   const [a,b]=await Promise.all([pixels(expected),pixels(src)]),box=layer.box.map((v,n)=>v*(n%2?size.height:size.width)),cover=occluder?.map((v,n)=>v*(n%2?size.height:size.width));let expectedDark=0,visibleDark=0,coveredDark=0;const bands=Array.from({length:6},()=>({expected:0,visible:0}));
   for(let y=Math.max(0,Math.floor(box[1]));y<Math.min(size.height,Math.ceil(box[1]+box[3]));y++)for(let x=Math.max(0,Math.floor(box[0]));x<Math.min(size.width,Math.ceil(box[0]+box[2]));x++){
    const k=(y*size.width+x)*4;if(a[k+3]<240||a[k]>=90||a[k+1]>=90||a[k+2]>=90)continue;const band=Math.min(5,Math.floor((x-box[0])/box[2]*6));expectedDark++;bands[band].expected++;
    if(cover&&x>=cover[0]&&x<cover[0]+cover[2]&&y>=cover[1]&&y<cover[1]+cover[3])coveredDark++;
    if(b[k+3]>=240&&b[k]<90&&b[k+1]<90&&b[k+2]<90){visibleDark++;bands[band].visible++;}
   }return {expectedDark,visibleDark,missingDark:expectedDark-visibleDark,coveredDark,bands};
  };
  const pixels=await q.inkCoverage(data.composite,data.job.items[0].textConversion.rendered[0]);q.showAssembly();
  await q.assembly.exportParts(data.job,'svg',300,{includeBitmaps:true});await q.assembly.exportParts(data.job,'pdf',300,{includeBitmaps:true});await q.assembly.exportParts(data.job,'tiff');await q.assembly.exportParts(data.job,'zip');
  const entry=extension=>Object.entries(q.files).find(([p])=>p.endsWith(extension)),svg=new TextDecoder().decode(new Uint8Array(entry('.svg')[1])),doc=new DOMParser().parseFromString(svg,'image/svg+xml'),zip=await q.JSZip.loadAsync(new Uint8Array(entry('.zip')[1])),manifest=JSON.parse(await zip.file('素材信息.json').async('string'));
  const pdf=q.calls.filter(c=>c.cmd==='parts_vector_pdf').map(c=>({allowLiveText:c.args.allowLiveText,svg:new TextDecoder().decode(new Uint8Array(q.files[c.args.svgPath]))})),tiffCall=q.calls.find(c=>c.cmd==='layer_export_photoshop_tiff'),layr=new TextDecoder('latin1').decode(new Uint8Array(q.files[tiffCall.args.layerInfoPath]));
  const renamed={...data.job,items:data.job.items.map(i=>i.id==='B'?{...i,textConversion:{...i.textConversion,rendered:i.textConversion.rendered,texts:i.textConversion.texts.map(t=>({...t,confirmedText:'手动修改'}))}}:i)};
  const liveEdit=q.assembly.partsAssemblyTexts(renamed,renamed.items[1]).length;
  const separated={...data.job.items[1],textConversion:{...data.job.items[1].textConversion,texts:data.job.items[1].textConversion.texts.map(t=>q.sheet.positionSheetText(t,[140,130,160,30]))}};
  const ready=await q.text.preparePartText(separated,j.sourceSize,q.fonts,q.rules.quickElementPixelBox(separated.box,j.sourceSize),j);
  const noOverlap={...data.job,items:[data.job.items[0],ready]};noOverlap.assembly={...noOverlap.assembly,fingerprint:q.assembly.partsAssemblyFingerprint(noOverlap)};
  const modern=q.assembly.partsPreviewLayers(noOverlap),old=q.baselineAssembly.partsPreviewLayers(noOverlap),a=await q.layeredPsdBytes({...data,layers:modern}),b=await q.layeredPsdBytes({...data,layers:old});
  const copies=[],NativeDate=Date;window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[1762300800000]));}static now(){return 1762300800000;}};
  try{q.save(noOverlap);for(const engine of [q.assembly,q.baselineAssembly]){
   q.files={};q.calls=[];const d=await engine.partsExportData(noOverlap);for(const format of ['svg','zip','tiff','pdf'])await engine.exportParts(noOverlap,format,300,{includeBitmaps:true});
   const t=q.calls.find(c=>c.cmd==='layer_export_photoshop_tiff'),p=q.calls.find(c=>c.cmd==='parts_vector_pdf');copies.push({composite:d.composite,svg:entry('.svg')[1],zip:entry('.zip')[1],tiffLayerInfo:q.files[t.args.layerInfoPath],tiffPng:q.files[t.args.pngPath],pdfSvg:q.files[p.args.svgPath]});
  }}finally{window.Date=NativeDate;q.save(data.job);}
  const unchanged=Object.fromEntries(Object.keys(copies[0]).map(key=>[key,typeof copies[0][key]==='string'?copies[0][key]===copies[1][key]:copies[0][key].length===copies[1][key].length&&copies[0][key].every((v,i)=>v===copies[1][key][i])]));
  const only=[];for(const r of exhibition.rows.filter(r=>r.index>=15)){
   const item=exhibition.items.find(i=>i.id===r.itemId),texts=exhibition.rows.filter(t=>t.itemId===r.itemId).map(t=>({confirmedText:t.text,sourceBox:t.box,sourcePolygon:t.polygon,color:colorResults.rows.find(v=>v.sample==='exhibition'&&v.index===t.index).color}));
   only.push({text:r.text,index:r.index,...await q.pixels.runPartsPixelTask({type:'textOnly',sheet:{src:exhibitionSrc},box:item.box,texts,ignored:[]})});
  }
  const emoji=exhibition.rows.find(r=>r.text==='🎉'),ignored=[],emojiTexts=q.sheet.sheetTextsFromOcr([{text:emoji.text,confidence:emoji.confidence,polygon:emoji.polygon}],exhibition.input.workingSize,{ignored}),protectedMask=q.text.partTextRemovalMask(exhibition.input.workingSize.width,exhibition.input.workingSize.height,emojiTexts,ignored),mp=protectedMask.getContext('2d').getImageData(0,0,protectedMask.width,protectedMask.height).data;
  return {masks,native,pixels,owner:data.layers.filter(l=>l.posterText).map(l=>({itemId:l.group.id,textId:l.posterText.id})),psdTexts:flatten(psd.children),svgTexts:[...doc.querySelectorAll('text')].map(t=>t.textContent),zipTexts:manifest.items.flatMap(i=>i.textConversion?.textLayers.map(t=>t.text.confirmedText)??[]),pdf,tiff:{nativeTextBlocks:(layr.match(/8BIMTySh/g)??[]).length},liveEdit,noOverlap:{...unchanged,nativeRows:modern.filter(l=>l.posterText).length,layers:JSON.stringify(modern)===JSON.stringify(old),psd:a.length===b.length&&a.every((v,i)=>v===b[i])},only,emoji:{ignored:ignored.length,native:emojiTexts.length,maskInk:mp.some((v,i)=>i%4===0&&v>0)}};
 },{exhibition,exhibitionSrc,colorResults});
 console.log('完整行核心墨迹像素：'+JSON.stringify(out.pixels));assert.equal(out.pixels.missingDark,0,'不透明内层底板不能遮住完整行墨迹');
 for(const button of await page.getByRole('button',{name:/展开图层组：/}).all())await button.click();
 out.panelRows=await page.locator('[data-layer-child*="::text::"]').count();out.panelText=await page.locator('[data-layer-child]').allTextContents();out.panelIds=await page.locator('[data-layer-child*="::text::"]').evaluateAll(rows=>rows.map(r=>r.dataset.layerChild));
 out.cases=await page.evaluate(async()=>{
  const q=window.qa,base=q.r2Base,results=[];
  for(const options of [{name:'内层在上',order:['A','B']},{name:'外层在上',order:['B','A']},{name:'相同文字外层在上',order:['B','A'],equal:true},{name:'相同文字内层在上',order:['A','B'],equal:true},{name:'隐藏上层部件',order:['A','B'],hidden:['B']},{name:'隐藏内容部件',order:['A','B'],hidden:['A']},{name:'隐藏上层文字',order:['A','B'],hidden:['B::text::inner-line']},{name:'隐藏内容文字',order:['A','B'],hidden:['A::text::outer-line']},{name:'取消隐藏',order:['A','B'],hidden:[]}]){
   const items=base.items.map(i=>options.equal&&i.id==='B'?{...i,textConversion:{...i.textConversion,texts:i.textConversion.texts.map(t=>({...t,confirmedText:'满199包邮'})),rendered:undefined}}:i);
   const j=q.save({...base,items,assembly:{...base.assembly,order:options.order,hidden:options.hidden??[]}}),before=JSON.stringify(j),fingerprints=items.map(i=>q.rules.quickElementFingerprint(j,i)),data=await q.assembly.partsExportData(j),preview=await q.assembly.partsAssemblyPreview(j);
   const psd=q.readPsd(await q.layeredPsdBytes(data),{skipCompositeImageData:true,skipLayerImageData:true});
   const read=(rows,group='',hidden=false)=>rows.flatMap(r=>[...(r.text?[{text:r.text.text,group,hidden:hidden||!!r.hidden}]:[]),...read(r.children??[],r.name,hidden||!!r.hidden)]);
   const visible=q.assembly.partsPreviewLayers(data.job).filter(l=>l.posterText).map(l=>({itemId:l.group.id,textId:l.posterText.id,text:l.posterText.confirmedText}));
   const expected=options.hidden?.includes('A')||options.hidden?.includes('A::text::outer-line')||options.equal&&options.order.at(-1)==='B'?data.job.items[1].textConversion.rendered[0]:data.job.items[0].textConversion.rendered[0];
   const top=data.job.items.find(i=>i.id===options.order.at(-1)),occluder=options.hidden?.includes(q.assembly.partTextLayerId(top.id,top.textConversion.texts[0].id))?top.placement.box:undefined;
   results.push({...options,visible,psd:read(psd.children),pixels:await q.inkCoverage(data.composite,expected,occluder),previewPixels:await q.inkCoverage(preview.preview,expected,occluder),draftUnchanged:before===JSON.stringify(j),fingerprintsUnchanged:fingerprints.every((v,n)=>v===q.rules.quickElementFingerprint(data.job,data.job.items[n]))});
  }q.save(base);return results;
 });
 // 挂载真实④组件，以图层键盘操作和眼睛按钮触发预览缓存失效。
 await page.evaluate(()=>window.qa.showStep());
 const waitPreview=async previous=>{await page.waitForFunction(n=>{const q=window.qa,img=document.querySelector('img[alt="原位组装预览"]');return q.stepPrepared>n&&img?.getAttribute('src')===q.assembly.cachedPartsPreview(q.job());},previous);};
 await waitPreview(0);
 const capture=async name=>page.evaluate(async name=>{const q=window.qa,j=q.job(),prepared=q.assembly.cachedPartsAssembly(j),src=document.querySelector('img[alt="原位组装预览"]').getAttribute('src'),visible=q.assembly.partsPreviewLayers(prepared).filter(l=>l.posterText),expected=q.r2Base.items[visible[0].posterText.confirmedText==='满199包邮'?0:1].textConversion.rendered[0],top=q.assembly.partsAssemblyItems(prepared,true).at(-1),occluder=j.assembly.hidden?.includes(q.assembly.partTextLayerId(top.id,top.textConversion.texts[0].id))?top.placement.box:undefined;return {name,src,visible:visible.map(l=>({itemId:l.group.id,textId:l.posterText.id,text:l.posterText.confirmedText})),pixels:await q.inkCoverage(src,expected,occluder),prepared:q.stepPrepared};},name);
 out.step=[await capture('初始内层在上')];
 await page.locator('[data-layer-id="A"]').press('Alt+ArrowUp');await waitPreview(out.step.at(-1).prepared);out.step.push(await capture('调序外层在上'));
 await page.getByRole('button',{name:'隐藏图层：完整行部件',exact:true}).click();await waitPreview(out.step.at(-1).prepared);out.step.push(await capture('隐藏部件'));
 await page.getByRole('button',{name:'显示图层：完整行部件',exact:true}).click();await waitPreview(out.step.at(-1).prepared);out.step.push(await capture('取消隐藏部件'));
 await page.locator('[data-layer-id="A"]').press('Alt+ArrowDown');await waitPreview(out.step.at(-1).prepared);out.step.push(await capture('恢复内层在上'));
 await page.getByRole('button',{name:'展开图层组：内嵌行部件',exact:true}).click();await page.getByRole('button',{name:'隐藏文字：满199包邮',exact:true}).click();await waitPreview(out.step.at(-1).prepared);out.step.push(await capture('隐藏文字层'));
 for(const button of await page.getByRole('button',{name:/展开图层组：/}).all())await button.click();
 out.hiddenPanelIds=await page.locator('[data-layer-child*="::text::"]').evaluateAll(rows=>rows.map(r=>({id:r.dataset.layerChild,hidden:r.classList.contains('is-hidden')})));
 await page.getByRole('button',{name:'显示文字：199包邮',exact:true}).click();await waitPreview(out.step.at(-1).prepared);out.step.push(await capture('取消隐藏文字层'));
 out.stepChanges=await page.evaluate(()=>window.qa.stepChanges);out.stepError=await page.evaluate(()=>window.qa.error);await page.screenshot({path:evidence+'/assembly-dedup.png'});
 out.step=out.step.map(({src,...r},n,all)=>({...r,previewChanged:n>0?src!==all[n-1].src:undefined}));return out;
},{extraSource,plugins:[plugin]});
await report('text-quality-runtime',result);
assert.ok(result.pixels.expectedDark>0);assert.equal(result.pixels.missingDark,0,'不透明内层底板不能遮住完整行墨迹');assert.ok(result.pixels.bands.every(b=>b.expected>0&&b.visible===b.expected));
assert.deepEqual(result.owner,[{itemId:'B',textId:'inner-line'}]);assert.deepEqual(result.panelIds,['B::text::inner-line']);
for(const c of result.cases){const hidden=c.hidden?.length,owner=c.order.at(-1),hiddenContent=c.hidden?.includes('A')||c.hidden?.includes('A::text::outer-line'),visibleOwner=hidden?(hiddenContent?'B':'A'):owner;
 assert.deepEqual(c.visible,[{itemId:visibleOwner,textId:visibleOwner==='A'?'outer-line':'inner-line',text:hiddenContent?'199包邮':'满199包邮'}],c.name);
 assert.equal(c.psd.length,hidden?2:1,c.name+' PSD 保留隐藏层');assert.equal(c.psd.filter(r=>r.hidden).length,hidden?1:0,c.name);
 const row=c.psd.find(r=>!r.hidden);assert.equal(row.text,hiddenContent?'199包邮':'满199包邮',c.name);assert.equal(row.group,visibleOwner==='A'?'完整行部件':'内嵌行部件',c.name+' PSD 归属');
 assert.ok(c.draftUnchanged&&c.fingerprintsUnchanged,c.name+' 不写草稿或改变重绘指纹');
 for(const pixels of [c.pixels,c.previewPixels]){assert.ok(pixels.expectedDark>0,c.name);assert.equal(pixels.missingDark,pixels.coveredDark,c.name+' 除仍可见的不透明底板外，全行墨迹完整');}
}
assert.equal(result.stepError,'');assert.ok(result.stepChanges.every(c=>!c.cacheHit),'排序/显隐变更不能复用旧预览');assert.ok(result.step.slice(1).every(c=>c.previewChanged),'④实际图片应随调序和显隐变化');
for(const [n,id,text]of [[0,'B','满199包邮'],[1,'A','满199包邮'],[2,'B','199包邮'],[3,'A','满199包邮'],[4,'B','满199包邮'],[5,'A','满199包邮'],[6,'B','满199包邮']]){const s=result.step[n];assert.equal(s.visible[0].itemId,id);assert.equal(s.visible[0].text,text);assert.ok(s.pixels.expectedDark>0);assert.equal(s.pixels.missingDark,s.pixels.coveredDark,s.name);}
assert.deepEqual(result.hiddenPanelIds,[{id:'B::text::inner-line',hidden:true},{id:'A::text::outer-line',hidden:false}]);
for(const key of ['native','psdTexts','svgTexts','zipTexts'])assert.deepEqual(result[key],['满199包邮'],key);assert.equal(result.panelRows,1);assert.ok(result.masks.every(m=>m.annotated&&m.method==='lama'&&m.remainingDarkPixels===0));assert.equal(result.liveEdit,1);assert.ok(result.noOverlap.layers&&result.noOverlap.psd);assert.equal(result.noOverlap.nativeRows,2);for(const key of ["composite","svg","zip","tiffLayerInfo","tiffPng","pdfSvg"])assert.equal(result.noOverlap[key],true,key);assert.ok(result.only.every(r=>r.textOnly));assert.deepEqual(result.emoji,{ignored:1,native:0,maskInk:false});assert.equal(result.tiff.nativeTextBlocks,1);assert.equal(result.pdf.length,1);assert.ok(result.pdf[0].allowLiveText);assert.equal((result.pdf[0].svg.match(/<text\b/g)??[]).length,1);console.log('真实④组件调序/显隐、完整行合成墨迹、PSD归属/隐藏层及共用导出通过；无重叠逐字节不变');

/** P12：真实组装、PSD 编码/回读、SVG、ZIP 与无文字基线逐字节对照。 */
import assert from 'node:assert/strict';
import {harness,report} from './p12-group-harness.mjs';
import {nativePdf,nativeTiff} from './p12-native-pdf.mjs';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {evidence,cache} from './p12-group-harness.mjs';
import {canonicalPdfBytes} from './qa/p13-pdf-byte-contract.mjs';
const result={checks:[]};let h;
const check=(name,fn)=>{fn();result.checks.push(name);console.log('通过：'+name);};
try{
 h=await harness('text-groups');const {page}=h;
 const data=await page.evaluate(async()=>{const q=window.p12;await q.setupGroups();const data=await q.assembly.partsExportData(q.job()),bytes=await q.layering.layeredPsdBytes(data);q.psdBytes=bytes;const psd=q.readPsd(bytes,{skipCompositeImageData:true,skipLayerImageData:true});return psd.children.map(l=>({name:l.name,hidden:!!l.hidden,opened:l.opened,text:l.text?.text,children:l.children?.map(c=>({name:c.name,text:c.text?.text,hidden:!!c.hidden}))}));});
 result.psd=data;
 check('PSD 构件组保留底板和两条原生文字，组内底→顶',()=>{assert.deepEqual(data.map(l=>l.name),['原总稿（参考）','底色','秋日主题海报','装饰']);assert.equal(data[2].opened,true);assert.deepEqual(data[2].children.map(l=>l.text??'底板'),['底板','秋日主题海报','AUTUMN']);});
 const hidden=await page.evaluate(async()=>{const q=window.p12;q.hide(['A::text::t2']);let j=await q.assembly.assembleParts(q.job());const members=q.useBoard.getState().nodes.filter(n=>n.parentId===j.assembly.groupId).map(n=>n.data.partsSource.itemId);const current=q.assembly.partsAssemblyCurrent(j),d=await q.assembly.partsExportData(j),p=q.readPsd(await q.layering.layeredPsdBytes(d),{skipCompositeImageData:true,skipLayerImageData:true});q.hide(['A','A::text::t2']);const hiddenData=await q.assembly.partsExportData(q.job()),g=q.readPsd(await q.layering.layeredPsdBytes(hiddenData),{skipCompositeImageData:true,skipLayerImageData:true}).children[2];return {current,members,group:p.children[2],hiddenGroup:g};});
 check('文字单独隐藏不创建画布成员，PSD 保留隐藏子层与整件隐藏',()=>{assert.equal(hidden.current,true);assert.deepEqual(hidden.members,['__background__','A','A::text::t1','B']);assert.equal(hidden.group.hidden,false);assert.equal(hidden.group.children[1].hidden,false);assert.equal(hidden.group.children[2].hidden,true);assert.equal(hidden.hiddenGroup.hidden,true);assert.equal(hidden.hiddenGroup.children[1].hidden,false);assert.equal(hidden.hiddenGroup.children[2].hidden,true);});
 const formats=await page.evaluate(async()=>{const q=window.p12;q.hide(['A::text::t2']);await q.assembly.exportParts(q.job(),'svg',300,{includeBitmaps:true});await q.assembly.exportParts(q.job(),'pdf',300,{includeBitmaps:true});await q.assembly.exportParts(q.job(),'zip');await q.assembly.exportParts(q.job(),'tiff');const ipc=window.p12ipc,entries=Object.entries(ipc.files),svg=new TextDecoder().decode(entries.find(([p])=>p.endsWith('.svg'))[1]),doc=new DOMParser().parseFromString(svg,'image/svg+xml'),zip=await q.JSZip.loadAsync(entries.find(([p])=>p.endsWith('.zip'))[1]),manifest=JSON.parse(await zip.file('素材信息.json').async('string'));return {svg,texts:[...doc.querySelectorAll('text')].map(n=>n.textContent),groups:doc.querySelectorAll('g[data-part-group="A"]').length,manifest,files:Object.keys(zip.files),pdf:ipc.calls.find(c=>c.cmd==='parts_vector_pdf'),layr:Array.from(entries.find(([p])=>p.endsWith('_layr.bin'))[1])};});
 result.formats=formats;
 check('SVG/PDF 输入保留可见原生文字与构件组，隐藏文字排除',()=>{assert.deepEqual(formats.texts,['秋日主题海报']);assert.equal(formats.groups,1);assert.equal(formats.pdf.args.allowLiveText,true);});
 check('ZIP 保留可见文字像素及语义并排除隐藏文字',()=>{const texts=formats.manifest.items[0].textConversion.textLayers;assert.equal(texts.length,1);assert.equal(texts[0].text.confirmedText,'秋日主题海报');assert.ok(formats.files.includes(texts[0].filename));});
 check('分层 TIF 的真实 Layr 段含组标记和原生文字',()=>{const b=Buffer.from(formats.layr);assert.ok(b.includes(Buffer.from('lsct')));assert.ok(b.includes(Buffer.from('TySh')));});
 const rgba=await page.evaluate(async()=>{const q=window.p12,d=await q.assembly.partsExportData(q.job()),im=new Image();im.src=d.composite;await im.decode();const c=document.createElement('canvas');c.width=d.width;c.height=d.height;c.getContext('2d').drawImage(im,0,0);return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data);});
 const tiff=await nativeTiff(Buffer.from(rgba),Buffer.from(formats.layr),join(evidence,'sample.tif'));
 check('真实 Rust TIFF 写出的 ImageSourceData 原样保留组与原生文字',()=>{assert.equal(tiff.subarray(0,4).toString('hex'),'4d4d002a');const ifd=tiff.readUInt32BE(4),count=tiff.readUInt16BE(ifd);let source;for(let n=0;n<count;n++){const p=ifd+2+n*12;if(tiff.readUInt16BE(p)===37724)source=tiff.subarray(tiff.readUInt32BE(p+8),tiff.readUInt32BE(p+8)+tiff.readUInt32BE(p+4));}assert.ok(source);assert.equal(source.subarray(36,44).toString(),'8BIMLayr');assert.deepEqual(source.subarray(48,48+source.readUInt32BE(44)),Buffer.from(formats.layr));});
 await writeFile(join(evidence,'sample.svg'),formats.svg);await writeFile(join(evidence,'sample-layer-info.bin'),Buffer.from(formats.layr));
 await writeFile(join(evidence,'sample.psd'),Buffer.from(await page.evaluate(()=>Array.from(window.p12.psdBytes))));
 result.pdfText=await nativePdf(join(evidence,'sample.svg'),join(evidence,'sample.pdf'));
 check('真实 Rust PDF 转换后可检索到中文文字，隐藏文字不出现',()=>{assert.ok(result.pdfText.includes('秋日主题海报'));assert.ok(!result.pdfText.includes('AUTUMN'));});
 result.formats={...formats,layr:{bytes:formats.layr.length,groups:true,nativeText:true}};
 result.baseline=await page.evaluate(async()=>{const q=window.p12;await q.setupGroups(false);const modern=await q.assembly.partsExportData(q.job()),old=await q.baselineAssembly.partsExportData(q.job()),a=await q.layering.layeredPsdBytes(modern),b=await q.baselineLayering.layeredPsdBytes(old),same=(a,b)=>a.length===b.length&&a.every((v,n)=>v===b[n]);
  const out={composite:modern.composite===old.composite,layers:JSON.stringify(modern.layers)===JSON.stringify(old.layers),psd:same(a,b),bytes:a.length},NativeDate=Date;
  // ZIP 时间戳固定，比较只反映产品字节变化。
  window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[1762300800000]));}static now(){return 1762300800000;}};
  try{for(const format of ['svg','zip']){const files=window.p12ipc.files;await q.assembly.exportParts(q.job(),format,300,{includeBitmaps:true});const path=Object.keys(files).find(p=>p.endsWith('.'+format)),current=files[path];await q.baselineAssembly.exportParts(q.job(),format,300,{includeBitmaps:true});out[format]=same(current,files[path]);if(format==='svg')q.noTextSvg={current:new TextDecoder().decode(current),baseline:new TextDecoder().decode(files[path])};}}finally{window.Date=NativeDate;}
  const tiffs=[];for(const engine of [q.assembly,q.baselineAssembly]){await engine.exportParts(q.job(),'tiff');const args=window.p12ipc.calls.at(-1).args,files=window.p12ipc.files;tiffs.push({layr:Array.from(files[args.layerInfoPath]),png:Array.from(files[args.pngPath])});}
  out.tiffInputs=same(tiffs[0].layr,tiffs[1].layr)&&same(tiffs[0].png,tiffs[1].png);const im=new Image();im.src=modern.composite;await im.decode();const c=document.createElement('canvas');c.width=modern.width;c.height=modern.height;c.getContext('2d').drawImage(im,0,0);q.noTextNative={tiffs,svg:q.noTextSvg,rgba:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)};
  return out;});
 check('无文字 job 与 0e45d1d 的图层/合成/PSD/SVG/ZIP 逐字节一致',()=>{for(const key of ['composite','layers','psd','svg','zip','tiffInputs'])assert.equal(result.baseline[key],true,key);});
 const native=await page.evaluate(()=>window.p12.noTextNative),nativeBytes=[];
 for(const [n,kind]of ['current','baseline'].entries()){const svgPath=join(cache,'no-text-'+kind+'.svg'),pdfPath=join(cache,'no-text-'+kind+'.pdf');await writeFile(svgPath,native.svg[kind]);await nativePdf(svgPath,pdfPath);const tiff=await nativeTiff(Buffer.from(native.rgba),Buffer.from(native.tiffs[n].layr),join(cache,'no-text-'+kind+'.tif'));nativeBytes.push({pdf:await readFile(pdfPath),tiff});}
 // W11 图层包装对象由 HashMap 输出，物理次序不固定；先严格核验 xref，再按 ID 比较全部对象字节。
 const normalized=nativeBytes.map(b=>canonicalPdfBytes(b.pdf));
 result.baseline.pdfRawBytes=nativeBytes[0].pdf.equals(nativeBytes[1].pdf);result.baseline.pdfResourceOrderNormalized=normalized[0].equals(normalized[1]);result.baseline.tiff=nativeBytes[0].tiff.equals(nativeBytes[1].tiff);check('无文字 TIF 逐字节一致，PDF 仅规范 XObject 字典与间接对象物理次序后全部字节一致',()=>{assert.equal(result.baseline.pdfResourceOrderNormalized,true);assert.equal(result.baseline.tiff,true);});
 check('PDF 字节比较不放过内容变化或错误 xref',()=>{const raw=nativeBytes[0].pdf.toString('latin1'),changed=raw.replace('/Part Do','/Part XX');assert.notEqual(changed,raw);assert.equal(canonicalPdfBytes(Buffer.from(changed,'latin1')).equals(normalized[0]),false);assert.throws(()=>canonicalPdfBytes(Buffer.from(raw.replace(/startxref\s+\d+/,'startxref\n0'),'latin1')),/xref/);});
 check('离线浏览器无异常',()=>{assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);});
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{if(h)await h.close();await report('text-groups',result);}

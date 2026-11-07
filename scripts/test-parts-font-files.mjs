import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runtimeQA} from './qa/p13-parts-runtime.mjs';
import {fixture,realJob,fixtureRoot,report} from './qa/p13-text-harness.mjs';
const job=await realJob(),src=await fixture('real-20261106/assets/blob-68007130e305.png'),table=JSON.parse(await readFile(fixtureRoot+'/production-fonts.json','utf8'));
// Python 在沙箱中不可用；先约束生产输出契约，再以 IPC 桩走真实 posterFonts → 导出。
assert.match((await readFile('tools/poster/worker.py','utf8')).split('def ocr_engine():')[0],/'filePath': str\(path\.resolve\(\)\)/,'fonts() 必须输出字体文件绝对路径');
const result=await runtimeQA(page=>page.evaluate(async({job,src})=>{
 const q=window.qa;q.reset(src,job.sourceSize);const original=job.items.at(-1);
 const selected=[['Noto Sans','NotoSans','G:/fixture/open.ttf'],['Arial','Arial','G:/fixture/commercial.ttf'],['Noto Serif','NotoSerif',undefined]];
 q.fonts=selected.map(([family,postScriptName,filePath])=>({family,postScriptName,filePath,label:family,weight:400,style:'normal'}));q.files['G:/fixture/open.ttf']=[0,1,2,3,4];q.files['G:/fixture/commercial.ttf']=[9,8,7,6];
 // 三种字体各自占一行，避免同文同位被跨部件去重；仍走真实 posterFonts 与导出。
 let j=q.save({...q.job(),items:selected.map(([fontFamily,fontPostScriptName],n)=>{
  const box=[n/3,0,1/3,.3],texts=original.textConversion.texts.map(t=>q.sheet.positionSheetText({...t,fontFamily,fontPostScriptName,fontWeight:400,fontConfirmed:true},[n*1280+60,80,1100,300]));
  return {...original,box,id:'font-'+n,name:'字体件 '+n,result:undefined,placement:undefined,previousResults:undefined,status:'idle',textConversion:{...original.textConversion,sheetBox:box,baseSrc:src,rendered:undefined,textOnly:true,texts}};
 })});
 await q.engine.runQuickElements(j,undefined,'redraw',()=>{},q.engine.quoteQuickElements(j));j=q.job();
 await q.assembly.exportParts(j,'psd',300,{includeOpenFonts:true});const psdList=new TextDecoder().decode(new Uint8Array(q.files['/export/字体清单.txt']));
 await q.assembly.exportParts(j,'tiff',300,{includeOpenFonts:true});const calls=[...q.copyCalls];
 await q.assembly.exportParts(j,'zip',300,{includeOpenFonts:true});let path=Object.keys(q.files).find(p=>p.endsWith('.zip')),zip=await q.JSZip.loadAsync(new Uint8Array(q.files[path]));
 const included={files:Object.keys(zip.files),bytes:Array.from(await zip.file('fonts/NotoSans.ttf').async('uint8array')),list:await zip.file('字体清单.txt').async('string')};
 await q.assembly.exportParts(j,'zip');zip=await q.JSZip.loadAsync(new Uint8Array(q.files[path]));const excluded={files:Object.keys(zip.files),list:await zip.file('字体清单.txt').async('string')};
 q.copyFailure='隔离复制失败';await q.assembly.exportParts(j,'psd',300,{includeOpenFonts:true});
 return {psdList,calls,included,excluded,failureList:new TextDecoder().decode(new Uint8Array(q.files['/export/字体清单.txt'])),requests:q.requests.length};
},{job,src}),{nativeFonts:true});
result.productionTable={count:table.length,paths:table.filter(f=>f.filePath).length};await report('font-files',result);
assert.equal(result.requests,0);assert.equal(result.calls.length,2);assert.ok(result.calls.every(c=>c.from==='G:/fixture/open.ttf'&&c.to==='/export/fonts/NotoSans.ttf'));
assert.deepEqual(result.included.bytes,[0,1,2,3,4]);assert.deepEqual(result.included.files.filter(p=>/^fonts\/.+/.test(p)),['fonts/NotoSans.ttf']);assert.match(result.included.list,/产品字体表未提供可用路径/);assert.match(result.included.list,/非开源字体不复制/);assert.match(result.psdList,/已附带 fonts\/NotoSans.ttf/);assert.ok(!result.excluded.files.some(p=>p.startsWith('fonts/')));assert.match(result.failureList,/附带失败：隔离复制失败/);
console.log('PSD/TIF/ZIP 字体清单、可选开源文件、商业字体保护、缺路径及复制失败记录通过；产品字体路径 '+result.productionTable.paths+'/'+table.length);

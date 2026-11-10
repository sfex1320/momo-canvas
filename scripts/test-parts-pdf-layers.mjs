/** P13：真实前端导出 SVG → 同源 Rust → PDF 对象、检索、开关及 Poppler 像素比较。 */
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {PDFDocument,PDFName,PDFArray,PDFDict,PDFRef} from 'pdf-lib';
import {nativeCargo,cache} from './p13-pdf-native.mjs';
const exec=promisify(execFile),dir=join(cache,'samples'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-pdf-layers");
await mkdir(dir,{recursive:true});await mkdir(evidence,{recursive:true});
const poppler=process.env.MOMO_QA_POPPLER??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/native/poppler/Library/bin';
const result={checks:[],comparisons:[],files:[]};let h;
const check=(name,fn)=>{fn();result.checks.push(name);console.log('通过：'+name);};
const cases=[];
async function sample(name,svg,{wMm=400/300*25.4,hMm=240/300*25.4,...options}={}){
 const input=join(dir,name+'.svg'),pdf=join(dir,name+'.pdf');await writeFile(input,svg);cases.push({svg:input,pdf,wMm,hMm,...options});return pdf;
}
function ppm(bytes){
 let index=0;const token=()=>{while(index<bytes.length){if(bytes[index]===35){while(bytes[index]!==10)index++;}else if(bytes[index]<=32)index++;else break;}const start=index;while(bytes[index]>32)index++;return bytes.subarray(start,index).toString();};
 assert.equal(token(),'P6');const width=Number(token()),height=Number(token());assert.equal(token(),'255');index+=bytes[index]===13&&bytes[index+1]===10?2:1;
 const data=bytes.subarray(index);assert.equal(data.length,width*height*3);return {width,height,data};
}
async function compare(name,actual,baseline){
 const pages=await Promise.all([actual,baseline].map(async path=>(await PDFDocument.load(await readFile(path))).getPage(0).getSize()));assert.deepEqual(pages[0],pages[1],'页面毫米尺寸必须不变');
 const out=[];for(const [label,pdf] of [['new',actual],['old',baseline]]){const prefix=join(dir,name+'-'+label);await exec(join(poppler,'pdftoppm.exe'),['-r','150','-singlefile',pdf,prefix]);out.push(ppm(await readFile(prefix+'.ppm')));}
 assert.equal(out[0].width,out[1].width);assert.equal(out[0].height,out[1].height);
 let sum=0,max=0,channels=0;for(let i=0;i<out[0].data.length;i++){const d=Math.abs(out[0].data[i]-out[1].data[i]);sum+=d;max=Math.max(max,d);if(d)channels++;}
 const values={name,width:out[0].width,height:out[0].height,pagePoints:pages[0],maxChannelDifference:max,meanAbsoluteDifference:sum/out[0].data.length,differingChannels:channels};result.comparisons.push(values);
 assert.equal(max,0,JSON.stringify(values));result.checks.push(name+'：150 DPI 逐像素完全一致');console.log('通过：'+name+' 像素差 '+max);
}
async function structure(path){
 const pdf=await PDFDocument.load(await readFile(path));const ctx=pdf.context,name=s=>PDFName.of(s);
 const props=pdf.catalog.lookup(name('OCProperties'),PDFDict),ocgs=props.lookup(name('OCGs'),PDFArray),config=props.lookup(name('D'),PDFDict);
 const refs=ocgs.asArray(),layers=refs.map(ref=>{assert.ok(ref instanceof PDFRef);const d=ctx.lookup(ref,PDFDict);assert.equal(d.lookup(name('Type')).toString(),'/OCG');const value=d.lookup(name('Name'));assert.deepEqual(Array.from(value.asBytes().slice(0,2)),[254,255]);return {ref:ref.toString(),name:value.decodeText()};});
 const order=config.lookup(name('Order'),PDFArray);const tree=array=>array.asArray().map(v=>v instanceof PDFArray?tree(v):layers.find(l=>l.ref===v.toString())?.name??assert.fail('Order 引用了未知层'));
 const off=config.lookup(name('OFF'),PDFArray).asArray().map(ref=>layers.find(l=>l.ref===ref.toString())?.name??assert.fail('OFF 引用了未知层'));
 const objects=ctx.enumerateIndirectObjects(),fonts=objects.filter(([,obj])=>obj instanceof PDFDict&&obj.has(name('FontFile2'))).length;
 return {pdf,props,config,layers,order:tree(order),off,fonts,bytes:(await readFile(path)).length};
}
async function allOn(path,out){
 const s=await structure(path),refs=s.props.lookup(PDFName.of('OCGs'),PDFArray);s.config.set(PDFName.of('OFF'),s.pdf.context.obj([]));s.config.set(PDFName.of('ON'),refs);await writeFile(out,await s.pdf.save({useObjectStreams:false}));
}
try{
 // 共用已有真实组件/像素夹具，仅将它的缓存和基线固定到本任务；不修改旧测试。
 process.env.MOMO_QA_EVIDENCE=evidence;process.env.MOMO_QA_PORT??='1471';
 const {harness}=await import('./p12-group-harness.mjs');
 h=await harness('pdf-layers',{baselineRef:process.env.MOMO_QA_PDF_BASELINE??'2f6083e'});
 const captures=await h.page.evaluate(async()=>{
  const q=window.p12,ipc=window.p12ipc,options={includeBitmaps:true,includeBackground:true},decode=path=>new TextDecoder().decode(ipc.files[path]);
  const capture=async(api,format)=>{ipc.calls=[];ipc.saved=[];await api.exportParts(q.job(),format,300,options);const call=ipc.calls.find(c=>c.cmd==='parts_vector_pdf');return call?decode(call.args.svgPath):decode(ipc.saved.at(-1));};
  q.hide(['B','A::text::t2']);const before=JSON.stringify(q.job());
  const baseline=await capture(q.baselineAssembly,'pdf'),layered=await capture(q.assembly,'pdf'),svg=await capture(q.assembly,'svg');
  const unchanged=before===JSON.stringify(q.job());q.hide([]);const all=await capture(q.baselineAssembly,'pdf');
  q.hide(['A']);const parentHidden=await capture(q.assembly,'pdf'),parentBaseline=await capture(q.baselineAssembly,'pdf');
  return {baseline,layered,svg,all,parentHidden,parentBaseline,unchanged};
 });
 check('PDF 保留隐藏件和文字；SVG 沿用旧可见输出；导出不改草稿',()=>{
  assert.ok(captures.unchanged);assert.match(captures.layered,/<g[^>]*data-part="B"[^>]*data-part-hidden="true"/);assert.match(captures.layered,/<g[^>]*data-part="A::text::t2"[^>]*data-part-hidden="true"/);
  assert.doesNotMatch(captures.svg,/data-part="B"|data-part="A::text::t2"/);assert.doesNotMatch(captures.baseline,/data-part-hidden/);
  assert.match(captures.parentHidden,/<g[^>]*data-part-group="A"[^>]*data-part-hidden="true"/);assert.doesNotMatch(captures.parentHidden,/<g[^>]*data-part="A"[^>]*data-part-hidden="true"/);
 });
 check('前端夹具无异常、无外网请求',()=>{assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);});
 const layered=await sample('inplace-layered',captures.layered),baseline=await sample('inplace-baseline',captures.baseline.replaceAll(/ data-part(?:-group)?="[^"]*"/g,'')),all=await sample('inplace-baseline-all',captures.all.replaceAll(/ data-part(?:-group)?="[^"]*"/g,''));
 const parent=await sample('parent-hidden',captures.parentHidden),parentBase=await sample('parent-baseline',captures.parentBaseline.replaceAll(/ data-part(?:-group)?="[^"]*"/g,''));
 const nested='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><defs><linearGradient id="g"><stop stop-color="#16a281"/><stop offset="1" stop-color="#285ac8"/></linearGradient><clipPath id="c"><circle cx="90" cy="90" r="60"/></clipPath></defs><rect width="400" height="240" fill="#eee"/><g data-part-group="outer" transform="translate(20 10)"><title>组合（中文）</title><g data-part-group="inner"><title>内部组</title><g data-part="gradient" clip-path="url(#c)"><title>渐变与裁切</title><rect width="160" height="160" fill="url(#g)" opacity=".7"/></g><g data-part="overlap"><title>透明重叠</title><circle cx="200" cy="140" r="70" fill="#b93217" opacity=".4"/><circle cx="240" cy="140" r="70" fill="#1a78c3" opacity=".5"/></g></g></g><g data-part="empty"><title>空层😀</title></g></svg>';
 const vector=await sample('nested-vector',nested,{images:false,text:false}),vectorBase=await sample('nested-baseline',nested.replaceAll(/ data-part(?:-group)?="[^"]*"/g,''),{images:false,text:false});
 const fontText='秋日主题海报共享字体子集中文检索文字层次';
 const many='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240">'+Array.from(fontText,(char,i)=>`<g data-part="t${i}"><title>文字层 ${i}</title><text x="${10+(i%10)*36}" y="${40+Math.floor(i/10)*60}" font-size="28" font-family="Microsoft YaHei">${char}</text></g>`).join('')+'</svg>';
 const fontPdf=await sample('shared-font',many,{images:false}),fontBaseline=await sample('shared-font-baseline',many.replaceAll(/ data-part="[^"]*"/g,''),{images:false});
 const missing='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><g data-part="missing"><title>缺字</title><text x="10" y="40" font-family="Arial" font-size="30">中</text></g></svg>';
 const errorPdf=await sample('missing-glyph',missing,{images:false,error:'缺少字形「中」，不允许替换字体'});
 const fallback=await sample('fallback-hidden',captures.layered,{fallback:true}),fallbackParent=await sample('fallback-parent',captures.parentHidden,{fallback:true});
 // 手工加入相邻隐藏节点、隐藏父组内的嵌套隐藏节点及未标隐藏的文字子层；基线仍用旧可见稿。
 const hidden='<g data-part="hidden-adjacent" data-part-hidden="true"><title>隐藏😀</title><rect width="400" height="240" fill="red"/><text x="10" y="40" font-family="Arial" font-size="30">HIDDEN-ADJACENT</text></g><g data-part-group="hidden-parent" data-part-hidden="true"><g data-part="unmarked-child"><text x="10" y="90" font-family="Arial" font-size="30">HIDDEN-CHILD</text></g><g data-part="nested-hidden" data-part-hidden="true"><rect width="400" height="240" fill="black"/><text x="10" y="140" font-family="Arial" font-size="30">HIDDEN-NESTED</text></g></g>';
 const fallbackNested=await sample('fallback-nested',nested.replace('</svg>',hidden+'</svg>'),{fallback:true});
 const fallbackMissing=await sample('fallback-missing-glyph',missing,{fallback:true,images:false,error:'缺少字形「中」，不允许替换字体'});
 const fallbackFont=await sample('fallback-missing-font',missing.replace('Arial','MOMO-Missing-Font-For-P13'),{fallback:true,images:false,error:'文字缺少本机字体：MOMO-Missing-Font-For-P13'});
 const manifest=join(dir,'cases.json');await writeFile(manifest,JSON.stringify(cases.filter(c=>!c.fallback),null,2));result.native=await nativeCargo(['export_p13_samples','--','--ignored','--nocapture'],'layers-native',{MOMO_QA_PDF_CASES:manifest});
 const fallbackManifest=join(dir,'fallback-cases.json');await writeFile(fallbackManifest,JSON.stringify(cases.filter(c=>c.fallback),null,2));
 result.fallbackNative=await nativeCargo(['export_parts_pdf_fallback_samples','--','--ignored','--nocapture'],'layers-fallback-native',{MOMO_QA_PDF_CASES:fallbackManifest});
 const fallbackResult=JSON.parse(await readFile(fallback+'.result.json','utf8'));result.fallbackExport=fallbackResult;
 for(const pdf of [fallback,fallbackParent,fallbackNested]){
  const bytes=await readFile(pdf),doc=await PDFDocument.load(bytes),exported=JSON.parse(await readFile(pdf+'.result.json','utf8'));
  check(pdf.split(/[\\/]/).at(-1)+'：成功单层导出并返回提示',()=>{assert.equal(exported.bytes,bytes.length);assert.equal(exported.path,pdf);assert.equal(exported.format,'pdf');assert.equal(exported.warning,'本次 PDF 未生成图层，已按单层导出');assert.equal(doc.catalog.has(PDFName.of('OCProperties')),false);});
  const {stdout:text}=await exec('C:/Program Files/Git/mingw64/bin/pdftotext.exe',['-enc','UTF-8',pdf,'-']);
  check(pdf.split(/[\\/]/).at(-1)+'：隐藏文字及隐藏父组后代不进入文本提取',()=>{assert.doesNotMatch(text,/AUTUMN|HIDDEN/);if(pdf===fallback)assert.ok(text.includes('秋日主题海报'),text);else assert.equal(text.trim(),'');});
 }
 for(const [pdf,pattern] of [[fallbackMissing,/^字体 .+ 缺少字形「中」，不允许替换字体$/],[fallbackFont,/^文字缺少本机字体：MOMO-Missing-Font-For-P13，/]]){
  const error=await readFile(pdf+'.error.txt','utf8');check('强制图层失败仍保留字体验证：'+pdf.split(/[\\/]/).at(-1),()=>assert.match(error,pattern));
 }
 result.frontend=await h.page.evaluate(async exported=>{
  const q=window.p12,internal=window.__TAURI_INTERNALS__,invoke=internal.invoke,before=JSON.stringify(q.job());let response,failure;
  internal.invoke=async(cmd,...args)=>{const value=await invoke(cmd,...args);if(cmd!=='parts_vector_pdf')return value;if(failure)throw Error(failure);return response;};
  const run=async()=>{q.useUi.setState({toasts:[]});let path,error;try{path=await q.assembly.exportParts(q.job(),'pdf',300,{includeBitmaps:true,includeBackground:true});}catch(e){error=String(e);}return {path,error,notices:q.useUi.getState().toasts.map(({msg,type})=>({msg,type}))};};
  try{response=exported;const fallback=await run();response={path:'layered.pdf',bytes:1,format:'pdf'};const layered=await run();response=undefined;const legacy=await run();response=exported;failure='测试 PDF 写入失败';const failed=await run();return {fallback,layered,legacy,failed,unchanged:before===JSON.stringify(q.job())};}
  finally{internal.invoke=invoke;}
 },fallbackResult);
 check('前端成功后显示普通回退提示；正常导出及失败不误报，兼容旧 IPC 返回',()=>{
  assert.equal(typeof result.frontend.fallback.path,'string');assert.equal(result.frontend.fallback.error,undefined);assert.deepEqual(result.frontend.fallback.notices,[{msg:'本次 PDF 未生成图层，已按单层导出',type:'info'}]);
  for(const name of ['layered','legacy']){assert.equal(typeof result.frontend[name].path,'string');assert.equal(result.frontend[name].error,undefined);assert.deepEqual(result.frontend[name].notices,[]);}
  assert.match(result.frontend.failed.error,/测试 PDF 写入失败/);assert.deepEqual(result.frontend.failed.notices,[]);assert.ok(result.frontend.unchanged);assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);
 });await h.close();h=null;
 const s=await structure(layered),body=(await readFile(layered)).toString('latin1');check('5 个 OCG、中文 UTF-16BE 名称、层级 Order、隐藏件和隐藏文字默认 OFF',()=>{
  assert.equal(s.layers.length,5);assert.deepEqual(s.order,['装饰','秋日主题海报',['AUTUMN','秋日主题海报','秋日主题海报']]);assert.deepEqual(s.off,['AUTUMN','装饰']);assert.equal(s.fonts,1);
  assert.match(body,/\/OC \/MC\d+ BDC/);assert.match(body,/\/ToUnicode/);assert.match(body,/\/FontFile2/);
 });
 const p=await structure(parent);check('隐藏父组默认 OFF，子层保持各自原状态',()=>{assert.deepEqual(p.off,['秋日主题海报']);});
 const v=await structure(vector);check('多级组、空图层和非 BMP 中文名称保留',()=>{assert.equal(v.layers.length,5);assert.deepEqual(v.order,['空层😀','组合（中文）',['内部组',['透明重叠','渐变与裁切']]]);});
 const {stdout:text}=await exec('C:/Program Files/Git/mingw64/bin/pdftotext.exe',['-enc','UTF-8',layered,'-']);check('原生中文文字可检索，隐藏文字不出现在默认文本提取中',()=>{assert.ok(text.includes('秋日主题海报'),text);assert.ok(!text.includes('AUTUMN'),text);});
 const missingError=await readFile(errorPdf+'.error.txt','utf8');check('真实缺字报错保持前端严格匹配格式',()=>{assert.match(missingError,/^字体 .+ 缺少字形「中」，不允许替换字体$/);});
 await compare('default-hidden',layered,baseline);await compare('parent-hidden',parent,parentBase);await compare('nested-gradient-alpha',vector,vectorBase);
 await compare('fallback-default-hidden',fallback,baseline);await compare('fallback-parent-hidden',fallbackParent,parentBase);await compare('fallback-nested-hidden',fallbackNested,vectorBase);
 const enabled=join(dir,'inplace-all-on.pdf');await allOn(layered,enabled);await compare('all-layers-enabled',enabled,all);await compare('shared-font',fontPdf,fontBaseline);
 const {stdout:enabledText}=await exec('C:/Program Files/Git/mingw64/bin/pdftotext.exe',['-enc','UTF-8',enabled,'-']);check('开启全部图层后恢复隐藏文字检索',()=>assert.ok(enabledText.includes('AUTUMN'),enabledText));
 const newFonts=await structure(fontPdf),oldFontDoc=await PDFDocument.load(await readFile(fontBaseline));
 const oldFonts=oldFontDoc.context.enumerateIndirectObjects().filter(([,obj])=>obj instanceof PDFDict&&obj.has(PDFName.of('FontFile2'))).length;
 check('20 个不同中文字层共用一个字体子集；增加量为图层结构',()=>{assert.equal(newFonts.fonts,1);assert.equal(oldFonts,1);});
 result.size={sharedFont:{layers:newFonts.layers.length,fontPrograms:newFonts.fonts,layeredBytes:newFonts.bytes,baselineBytes:(await readFile(fontBaseline)).length},inplace:{layeredBytes:s.bytes,baselineVisibleBytes:(await readFile(baseline)).length,baselineAllBytes:(await readFile(all)).length}};
 result.size.sharedFont.incrementBytes=result.size.sharedFont.layeredBytes-result.size.sharedFont.baselineBytes;
 // 每层约两个 Form、资源字典和 OCG；字体不能因层数重复。
 assert.ok(result.size.sharedFont.incrementBytes<newFonts.layers.length*1300,JSON.stringify(result.size));
 for(const [label,pdf] of [['layered',layered],['baseline',baseline],['fallback',fallback],['fallback-parent',fallbackParent],['fallback-nested',fallbackNested]]){const prefix=join(dir,label);await exec(join(poppler,'pdftoppm.exe'),['-png','-r','150','-singlefile',pdf,prefix]);await copyFile(prefix+'.png',join(evidence,label+'.png'));}
 for(const c of cases.filter(c=>!c.error)){const bytes=await readFile(c.pdf);result.files.push({name:c.pdf.split(/[\\/]/).at(-1),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
 result.finishedAt=new Date().toISOString();result.sourceHashes={};for(const file of ['src-tauri/src/export.rs','src/core/partsAssembly.ts','src/core/partsVector.ts','scripts/test-parts-pdf-layers.mjs'])result.sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');
 result.reviewer='Acrobat 与 Illustrator 实际图层面板和开关未验证，由用户确认';result.exitCode=0;
}catch(error){result.exitCode=1;result.failure=error.stack;process.exitCode=1;console.error(error);}finally{if(h)await h.close();await writeFile(join(evidence,'layers-results.json'),JSON.stringify(result,null,2));}

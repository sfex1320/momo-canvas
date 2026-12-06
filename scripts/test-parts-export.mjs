import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const runtime=process.env.MOMO_QA_NODE_MODULES;assert.ok(runtime,'请指定MOMO_QA_NODE_MODULES');
const {createCanvas,loadImage,ImageData,Image,GlobalFonts}=require(join(runtime,'@napi-rs/canvas'));
const {initializeCanvas,readPsd}=require('ag-psd');initializeCanvas(createCanvas,(w,h)=>new ImageData(w,h));
const out=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-export"),sample=out;await mkdir(out,{recursive:true});
const writes=[],fontManifests=[],invokes=[],dialogs=[],removes=[];let cancel=false,sequence=0,failWrite=0,failInvoke=false,failRemove=false;
let installedFonts=[{postScriptName:'MicrosoftYaHei',family:'Microsoft YaHei'}];
const state={nodes:[],edges:[],activeId:'qa',snapshot(){},updateData(id,patch){this.nodes=this.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);}};
const board={getState:()=>state,setState:patch=>Object.assign(state,patch),subscribe:()=>()=>{}};
globalThis.__partsTest={writes,invokes,dialogs,removes,board,save:opts=>{dialogs.push(opts);return cancel?null:'G:/fixture/output.tif';},load:src=>loadImage(src==='asset://green'?green:src),uid:()=>String(++sequence),
 fonts:()=>installedFonts,
 write:async(path,bytes)=>{assert.ok(bytes instanceof Uint8Array);if(path.endsWith('字体清单.txt')){fontManifests.push({path,text:new TextDecoder().decode(bytes)});return;}writes.push({path,bytes:bytes.slice()});if(failWrite&&--failWrite===0)throw Error('测试写入失败');},
 invoke:async(cmd,args)=>{invokes.push({cmd,args});if(failInvoke)throw Error('测试Rust失败');},
 remove:async path=>{removes.push(path);if(failRemove)throw Error('测试删除失败');}};
globalThis.document={createElement:tag=>{assert.equal(tag,'canvas');return createCanvas(1,1);}};globalThis.Image=Image;
globalThis.ImageData=ImageData;
const stubs={
 './localEditLandingAssets':'export const collectLocalEditLanding=async()=>{};',
 './stores/localGgufStore':'export const useLocalGguf={getState:()=>({})};',
 './services/assetFiles':'export const assetsDir=async()=>"G:/fixture";',
 '@tauri-apps/api/path':'export const dirname=async p=>p.slice(0,p.lastIndexOf("/"));export const join=async(...p)=>p.join("/");',
 '@tauri-apps/api/core':'export const invoke=(...args)=>globalThis.__partsTest.invoke(...args);',
 '@tauri-apps/plugin-dialog':'export const save=async opts=>globalThis.__partsTest.save(opts);',
 '@tauri-apps/plugin-fs':'export const writeFile=(...args)=>globalThis.__partsTest.write(...args);export const remove=path=>globalThis.__partsTest.remove(path);export const mkdir=()=>{};export const copyFile=()=>{throw Error("此夹具不附字体文件");};export const readFile=()=>{};',
 './stores/boardStore':'export const useBoard=globalThis.__partsTest.board;',
 './stores/uiStore':'export const toast=()=>{};export const pushError=()=>{};',
 './nodeEdit':'export const nodeMainImage=n=>n?.data.src;',
 './quickElements':'export const quickElementsBusy=()=>false;export const editQuickElements=()=>{throw Error("本测试不编辑草稿");};',
 './productionTools':'export const productionPrefs=async()=>({});export const productionRun=()=>{throw Error("禁止生产工具");};',
 './partsVector':'export const partMember=()=>undefined;export const readPartVector=()=>undefined;export const buildPartsSvg=()=>{throw Error("不导出SVG");};',
 './services/posterLocal':'export const posterFonts=async()=>globalThis.__partsTest.fonts();export const recognizePoster=()=>{throw Error("禁止OCR");};export const repairPoster=recognizePoster;',
 './runControl':'export const beginTask=()=>{};export const endTask=()=>{};export const abortNode=()=>{};export const trackRunCommand=(_a,_b,fn)=>fn();',
 './stitchCanvas':'export const stackLayers=()=>{throw Error("夹具必须具备原位框");};',
 './maskCanvas':'export const loadImg=src=>globalThis.__partsTest.load(src);',
 './imagePixels':`export const loadImage=src=>globalThis.__partsTest.load(src);export function checkImageSize(w,h,error){if(error&&(Math.max(w,h)>8192||w*h>24000000))throw Error(error);}
 export async function imageCanvas(src,options={}){const i=await globalThis.__partsTest.load(src),c=document.createElement('canvas');c.width=i.width;c.height=i.height;checkImageSize(c.width,c.height,options.sizeError);c.getContext('2d').drawImage(i,0,0);return c;}
 export async function readImagePixels(src,options={}){const c=await imageCanvas(src,options);return {width:c.width,height:c.height,data:new Uint8ClampedArray(c.getContext('2d').getImageData(0,0,c.width,c.height).data)};}
 export const canvasPng=async c=>c.toDataURL('image/png');export const imagePng=async s=>canvasPng(await imageCanvas(s));
 export async function pixelsPng(i){const c=document.createElement('canvas');c.width=i.width;c.height=i.height;c.getContext('2d').putImageData(new ImageData(i.data,i.width,i.height),0,0);return canvasPng(c);}
 export const decodeImagePixels=()=>{throw Error('Node测试不启动Worker');};export const imagePixelBytes=decodeImagePixels;`,
 './utils':'export const isTauri=true;export const uid=()=>globalThis.__partsTest.uid();export const errMsg=e=>e.message;export const sanitizeFilename=s=>s;export const dataUrlToBytes=src=>new Uint8Array(Buffer.from(src.split(",")[1],"base64"));',
};
async function moduleFor(entry,overrides={}){
 const replacements={...stubs,...overrides};
 const bundle=await build({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false,external:['ag-psd'],plugins:[{name:'隔离本机接口',setup(b){
  b.onResolve({filter:/.*/},a=>{
   let key=a.path;if(a.path.endsWith('/stores/boardStore'))key='./stores/boardStore';if(a.path.endsWith('/services/posterLocal'))key='./services/posterLocal';
   return Object.hasOwn(replacements,key)?{path:key,namespace:'stub'}:undefined;
  });
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:replacements[a.path],loader:'js'}));
 }}]});
 const m={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,require);return m.exports;
}
const l=await moduleFor('src/core/layering.ts'),a=await moduleFor('src/core/partsAssembly.ts'),rules=await moduleFor('src/core/quickElementRules.ts');
const {extractPsdLayerInfo}=await moduleFor('src/core/psdLayerInfo.ts');
let count=0;const checks=[];const ok=(name,fn=()=>{})=>{fn();count++;checks.push(name);console.log('通过：'+name);};
const shape=(w,h,draw)=>{const c=createCanvas(w,h);draw(c.getContext('2d'));return c.toDataURL('image/png');};
const green=shape(120,100,c=>{c.fillStyle='#168447';c.fillRect(10,10,100,80);}),blue=shape(100,100,c=>{c.fillStyle='rgba(40,90,200,.5)';c.beginPath();c.arc(50,50,40,0,Math.PI*2);c.fill();});
assert.ok(GlobalFonts.has('Microsoft YaHei'),'夹具需要本机微软雅黑');
// P2透明部件/原位组装与P4已校对文字候选，走真实组装与排字函数。
const greenImage=await loadImage(green),blueImage=await loadImage(blue);
const source=shape(400,240,c=>{c.fillStyle='#f3eddf';c.fillRect(0,0,400,240);c.drawImage(greenImage,40,48);c.drawImage(blueImage,240,72);c.font='28px "Microsoft YaHei"';c.fillStyle='#102030';c.fillText('奔跑',55,104);});
let job={version:1,id:'p3-assembled',boardId:'qa',sourceNodeId:'source',sourceSrc:source,sourceSize:{width:400,height:240},revision:0,requirements:'',config:{resolution:'original',quality:'auto',view:'original'},items:[]};
const text={id:'title',rawText:'奔跑',confirmedText:'奔跑',confirmed:true,fontConfirmed:true,sourceBox:[15,28,90,32],sourcePolygon:[],confidence:1,fontPostScriptName:'MicrosoftYaHei',fontFamily:'Microsoft YaHei',fontSizePx:28,lineHeightPx:36,letterSpacingPx:0,color:'#102030',align:'left',rotationDeg:0,baselinePx:28,transform:[1,0,0,1,15,28],mode:'editable'};
job.items=[['A','绿件','asset://green',[.1,.2,.3,100/240]],['B','半透明蓝圆',blue,[.6,.3,.25,100/240]]].map(([id,name,src,box])=>{
 const item={id,name,role:'subject',box,selected:true,status:'done',placement:{box,fit:'contain',manual:true,deviation:0}};
 item.result={src,rawSrc:src,width:id==='A'?120:100,height:100,alpha:{kind:'transparent'},method:'redraw',reviewed:true,meetsTarget:true,inputFingerprint:rules.quickElementFingerprint(job,item)};
 if(id==='A')item.textConversion={baseSrc:src,mode:'editable',texts:[text],candidate:{src,residuals:[],adopted:true}};return item;
});
state.nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src:source,name:'P3组装夹具',quickElementJob:job}}];
job=await a.assembleParts(job,{outputScale:2,background:'sampled'});const data=await a.partsExportData(job);
ok('P2/P4真实组装：底色、多个透明件、隐藏参考和中文原生文字',()=>{
 assert.equal(a.partsAssemblyCurrent(job),true);assert.deepEqual(data.layers.map(l=>l.name),['原总稿（参考）','底色','绿件','文字 · 奔跑','半透明蓝圆']);
 assert.equal(data.layers[0].hidden,true);assert.equal(data.layers[3].posterText.confirmedText,'奔跑');assert.equal(data.width,800);assert.equal(data.height,480);
});
const psdBytes=await l.layeredPsdBytes(data,300),layr=extractPsdLayerInfo(psdBytes).layerInfo,psd=readPsd(psdBytes);
await writeFile(join(sample,'sample-reference.psd'),psdBytes);await writeFile(join(sample,'sample-composite.png'),Buffer.from(data.composite.split(',')[1],'base64'));await writeFile(join(sample,'sample-layer-info.bin'),layr);
ok('PSD层序/隐藏/中文文字/位置与透明Alpha回读',()=>{
 assert.equal(psd.children.length,4);assert.equal(psd.children[0].hidden,true);assert.equal(psd.children[2].name,'绿件');assert.equal(psd.children[2].opened,true);
 const flat=psd.children.flatMap(l=>l.children??[l]);assert.equal(flat.length,5);assert.equal(flat[3].text.text,'奔跑');
 for(const [i,layer]of data.layers.entries()){const child=flat[i];assert.equal(child.name,layer.name);assert.ok(Math.abs(child.left-Math.round(layer.box[0]*data.width))<=1);assert.ok(Math.abs(child.top-Math.round(layer.box[1]*data.height))<=1);}
 assert.equal(flat[4].canvas.getContext('2d').getImageData(100,100,1,1).data[3],127);
});
await a.exportParts(job,'tiff',300);
ok('分层TIF在同目录另写真实用字的字体清单',()=>{assert.equal(fontManifests.length,1);assert.match(fontManifests[0].text,/Microsoft YaHei/);assert.match(fontManifests[0].text,/奔跑/);assert.match(fontManifests[0].text,/非开源字体不复制/);});
const bytesAt=path=>{assert.equal(typeof path,'string');assert.match(path,/^G:\/fixture\/\.momo_export_\w+_(png|layr)\.bin$/);return writes.find(w=>w.path===path)?.bytes;};
ok('面板导出仅传路径，同源Layr二进制完整，finally清理两份文件',()=>{
 assert.equal(invokes.length,1);assert.equal(invokes[0].cmd,'layer_export_photoshop_tiff');assert.deepEqual(bytesAt(invokes[0].args.layerInfoPath),layr);assert.equal(invokes[0].args.dpi,300);assert.equal(writes.length,2);
 assert.equal(invokes[0].args.png,undefined);assert.equal(invokes[0].args.layerInfo,undefined);assert.deepEqual(removes,writes.map(w=>w.path));
 assert.equal(dialogs[0].filters[0].name,'Photoshop 分层 TIFF');assert.deepEqual(dialogs[0].filters[0].extensions,['tif']);
});
const composite=await loadImage(Buffer.from(bytesAt(invokes[0].args.pngPath)));assert.equal(composite.width,data.width);assert.equal(composite.height,data.height);
await assert.rejects(()=>l.exportPhotoshopTiff({...data,width:data.width+1}),/尺寸/);
ok('合成图尺寸不匹配时拒绝，未打开保存框或调用Rust',()=>{assert.equal(dialogs.length,1);assert.equal(invokes.length,1);});
cancel=true;await assert.rejects(()=>l.exportPhotoshopTiff(data),/已取消导出/);ok('取消保存不调用Rust也不写临时文件',()=>{assert.equal(invokes.length,1);assert.equal(writes.length,2);assert.equal(removes.length,2);});cancel=false;
const posterJob={outputSize:{width:64,height:48},sourceSize:{width:64,height:48},texts:[],layers:[{id:'bg',name:'海报底色',role:'background',src:green,box:[0,0,1,1],zIndex:0,visible:true}]};
const {layerGroupForExport}=await moduleFor('src/core/elementSplit.ts');
state.nodes.push({id:'poster',type:'group',data:{layerGroup:true,posterJob}},...posterJob.layers.map(layer=>({id:`poster_${layer.id}`,parentId:'poster',type:'image',data:{src:layer.src,posterLayerId:layer.id,name:layer.name,elemMeta:{box:layer.box}}})));
const posterOpts=await layerGroupForExport('poster');assert.ok(posterOpts.posterJob);assert.ok(posterOpts.posterRenderer);
const posterPsd=await l.layeredPsdBytes(posterOpts,300);await l.exportPhotoshopTiff(posterOpts,300);
ok('海报精修posterJob分支同源Layr可导出且清理',()=>{assert.deepEqual(bytesAt(invokes[1].args.layerInfoPath),extractPsdLayerInfo(posterPsd).layerInfo);assert.deepEqual(removes,writes.map(w=>w.path));});
await a.exportParts(job,'rgb',300);
ok('RGB导出只传PNG路径，二进制白底且finally清理',()=>{
 const {cmd,args}=invokes.at(-1);assert.equal(cmd,'layer_export_rgb_tiff');assert.equal(args.png,undefined);assert.ok(bytesAt(args.pngPath));assert.equal(removes.at(-1),args.pngPath);
});
const rgb=await loadImage(Buffer.from(bytesAt(invokes.at(-1).args.pngPath)));assert.equal(rgb.width,data.width);assert.equal(rgb.height,data.height);
const cancelledWrites=writes.length,cancelledCalls=invokes.length,cancelledRemoves=removes.length;
cancel=true;await assert.rejects(()=>a.exportParts(job,'rgb',300),/已取消导出/);cancel=false;
ok('RGB取消保存不创建临时文件',()=>{assert.equal(writes.length,cancelledWrites);assert.equal(invokes.length,cancelledCalls);assert.equal(removes.length,cancelledRemoves);});
for(const [name,run,size]of [['Photoshop',()=>l.exportPhotoshopTiff(data),2],['RGB',()=>a.exportParts(job,'rgb',300),1]]){
 for(const failure of ['write','invoke','remove']){
  const startWrites=writes.length,startRemoves=removes.length,startCalls=invokes.length;
  failWrite=failure==='write'?size:0;failInvoke=failure==='invoke';failRemove=failure==='remove';
  if(failure==='remove')await run();else await assert.rejects(run,failure==='write'?/测试写入失败/:/测试Rust失败/);
  failWrite=0;failInvoke=false;failRemove=false;
  ok(`${name} ${failure}异常仍清理全部临时路径，保留原错误`,()=>{
   assert.equal(writes.length-startWrites,size);assert.equal(removes.length-startRemoves,size);
   assert.deepEqual(removes.slice(startRemoves),writes.slice(startWrites).map(w=>w.path));
   assert.equal(invokes.length-startCalls,failure==='write'?0:1);
  });
 }
}
for(const file of ['src/core/layering.ts','src/core/partsAssembly.ts']){
 const source=await readFile(file,'utf8'),calls=source.match(/invoke\(["']layer_export_(?:photoshop|rgb)_tiff["'],[\s\S]*?\}\)/g);
 assert.equal(calls?.length,1);assert.doesNotMatch(calls[0],/Array\.from/);
}
ok('两个TIFF invoke均不包含Array.from且各次临时路径独立',()=>assert.equal(new Set(writes.map(w=>w.path)).size,writes.length));
const browser=await moduleFor('src/core/layering.ts',{'./utils':stubs['./utils'].replace('isTauri=true','isTauri=false')});
await assert.rejects(()=>browser.exportPhotoshopTiff(data),/仅桌面版支持/);ok('浏览器直接调用给中文桌面提示');
const menu=await readFile('src/modules/canvas/SmartCanvas.tsx','utf8');
ok('右键入口及旧多页接口删除',()=>{assert.match(menu,/导出分层 TIFF（Photoshop）/);assert.match(menu,/await exportPhotoshopTiff\(data\)/);assert.doesNotMatch(menu,/exportLayeredTiff|导出多页/);assert.equal(l.exportLayeredTiff,undefined);});

// PDF 复用同一份 SVG 组装输入；本机I/O全部隔离，真实XML组装另由样例脚本验证。
const vectors=new Map(),svgBuilds=[];let onSave,onWrite;
globalThis.__partsTest.vector=id=>vectors.get(id);
globalThis.__partsTest.buildSvg=(rows,output,options)=>{
 svgBuilds.push({rows,output:{width:output.width,height:output.height},options});
 return '<svg>'+JSON.stringify({rows:rows.filter(r=>r.text||r.svg||options.includeBitmaps),width:output.width,height:output.height,backgroundColor:options.backgroundColor})+'</svg>';
};
const priorSave=globalThis.__partsTest.save,priorWrite=globalThis.__partsTest.write;
globalThis.__partsTest.save=opts=>{onSave?.();return priorSave(opts);};
globalThis.__partsTest.write=async(...args)=>{await priorWrite(...args);onWrite?.();};
const pdfStubs={'./partsVector':'export const partMember=(_j,id)=>id;export const readPartVector=id=>globalThis.__partsTest.vector(id);export const buildPartsSvg=(...args)=>globalThis.__partsTest.buildSvg(...args);'};
const pa=await moduleFor('src/core/partsAssembly.ts',pdfStubs);
const fixtureVectorA='<svg xmlns="http://www.w3.org/2000/svg" width="120" height="100" viewBox="0 0 120 100"><path fill="#168447" d="M10 10H110V90H10Z"/></svg>';
const fixtureVectorB='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#285ac8" fill-opacity="0.5"/></svg>';
vectors.set('A',{svg:fixtureVectorA});vectors.set('B',{svg:fixtureVectorB});
for(const includeBitmaps of [false,true]){
 await pa.exportParts(job,'svg',300,{includeBitmaps,includeBackground:true});const svg=writes.at(-1).bytes;
 const start=writes.length,removed=removes.length;await pa.exportParts(job,'pdf',300,{includeBitmaps,includeBackground:true});
 ok('PDF与SVG字节同源、DPI毫米和位图开关：'+includeBitmaps,()=>{
  assert.equal(writes.length,start+1);assert.deepEqual(writes.at(-1).bytes,svg);
  const {cmd,args}=invokes.at(-1);assert.equal(cmd,'parts_vector_pdf');assert.equal(args.wMm,data.width/300*25.4);assert.equal(args.hMm,data.height/300*25.4);assert.equal(args.allowEmbeddedImages,includeBitmaps);
  assert.equal(args.allowLiveText,true);const live=svgBuilds.at(-1).rows.find(r=>r.id==='A::text::title');assert.equal(live.text.confirmedText,'奔跑');assert.equal(live.bitmap,undefined);assert.deepEqual(live.text,data.layers[3].posterText);
  assert.match(args.svgPath,/^G:\/fixture\/\.momo_export_\w+_svg\.bin$/);assert.equal(args.svgPath,writes.at(-1).path);assert.equal(args.outPath,'G:/fixture/output.tif');
  assert.deepEqual(removes.slice(removed),[args.svgPath]);assert.deepEqual(dialogs.at(-1).filters[0].extensions,['pdf']);
 });
}
const vectorRows=svgBuilds.at(-2).rows;
vectors.delete('B');await pa.exportParts(job,'pdf',144,{includeBitmaps:true});
ok('混合PDF包含未矢量化部件与P4原生文字，使用当前DPI',()=>{
 const rows=svgBuilds.at(-1).rows;assert.equal(rows.find(r=>r.id==='B').svg,undefined);assert.ok(rows.find(r=>r.id==='B').bitmap.startsWith('data:image/png;base64,'));assert.equal(rows.find(r=>r.id.includes('::text::')).text.confirmedText,'奔跑');assert.equal(invokes.at(-1).args.wMm,data.width/144*25.4);
});
if(process.env.MOMO_QA_P5_FIXTURE){
 const fixtureDir=resolve(process.env.MOMO_QA_P5_FIXTURE);await mkdir(fixtureDir,{recursive:true});
 await writeFile(join(fixtureDir,'fixture.json'),JSON.stringify({width:data.width,height:data.height,dpi:300,backgroundColor:job.assembly.backgroundColor,vectorRows,mixedRows:svgBuilds.at(-1).rows},null,2));
 await writeFile(join(fixtureDir,'sample-composite.png'),Buffer.from(data.composite.split(',')[1],'base64'));
}
const pdfCounts=()=>[writes.length,removes.length,invokes.length];
const beforeFonts=pdfCounts();installedFonts=[];
await assert.rejects(()=>pa.exportParts(job,'pdf',300,{includeBitmaps:true}),e=>e.message.includes('奔跑')&&e.message.includes('Microsoft YaHei'));
ok('PDF字体已卸载时指出文字和字体，并且不写临时文件',()=>assert.deepEqual(pdfCounts(),beforeFonts));
installedFonts=[{postScriptName:'MicrosoftYaHei',family:'Microsoft YaHei UI'}];
await assert.rejects(()=>pa.exportParts(job,'pdf',300,{includeBitmaps:true}),/奔跑.*Microsoft YaHei/);
ok('PDF字体族不做包含匹配，拒绝同PostScript名但族名不同',()=>assert.deepEqual(pdfCounts(),beforeFonts));
installedFonts=[{postScriptName:'microsoftyahei',family:'microsoft yahei'}];await pa.exportParts(job,'pdf',300,{includeBitmaps:false});
ok('PDF本机字体精确匹配忽略大小写',()=>assert.equal(invokes.at(-1).args.allowLiveText,true));installedFonts=[{postScriptName:'MicrosoftYaHei',family:'Microsoft YaHei'}];
let previousCounts=pdfCounts();cancel=true;await assert.rejects(()=>pa.exportParts(job,'pdf'),/已取消导出/);cancel=false;
ok('PDF取消保存不写临时文件、不调用Rust、不清理无关文件',()=>assert.deepEqual(pdfCounts(),previousCounts));
for(const failure of ['write','invoke','remove']){
 const startWrites=writes.length,startRemoves=removes.length;
 failWrite=failure==='write'?1:0;failInvoke=failure==='invoke';failRemove=failure==='remove';
 if(failure==='remove')await pa.exportParts(job,'pdf',300,{includeBitmaps:true});else await assert.rejects(()=>pa.exportParts(job,'pdf',300,{includeBitmaps:true}),failure==='write'?/测试写入失败/:/测试Rust失败/);
 failWrite=0;failInvoke=false;failRemove=false;
 ok('PDF '+failure+'异常finally清理且保留原始错误',()=>{assert.equal(writes.length-startWrites,1);assert.equal(removes.length-startRemoves,1);assert.deepEqual(removes.slice(startRemoves),writes.slice(startWrites).map(w=>w.path));});
}
previousCounts=pdfCounts();onSave=()=>vectors.set('A',{svg:fixtureVectorB});
await assert.rejects(()=>pa.exportParts(job,'pdf'),/矢量选择已变化/);onSave=undefined;vectors.set('A',{svg:fixtureVectorA});
ok('保存框期间矢量改变，阻止写入与Rust',()=>assert.deepEqual(pdfCounts(),previousCounts));
const startCalls=invokes.length,startRemoved=removes.length;onWrite=()=>vectors.set('A',{svg:fixtureVectorB});
await assert.rejects(()=>pa.exportParts(job,'pdf'),/矢量选择已变化/);onWrite=undefined;vectors.set('A',{svg:fixtureVectorA});
ok('临时写入期间矢量改变，阻止转换并清理',()=>{assert.equal(invokes.length,startCalls);assert.equal(removes.length,startRemoved+1);});
vectors.clear();previousCounts=pdfCounts();
await pa.exportParts(job,'pdf');
ok('仅有原生文字也可导出纯矢量PDF，不要求位图件先矢量化',()=>{assert.equal(invokes.at(-1).args.allowLiveText,true);assert.equal(invokes.at(-1).args.allowEmbeddedImages,false);});
job={...job,items:job.items.map(i=>({...i,textConversion:undefined}))};job.assembly.fingerprint=pa.partsAssemblyFingerprint(job);
state.nodes=state.nodes.filter(n=>!n.data.posterText).map(n=>n.id==='source'?{...n,data:{...n.data,quickElementJob:job}}:n);previousCounts=pdfCounts();
await assert.rejects(()=>pa.exportParts(job,'pdf'),/请先矢量化至少一件，或勾选“包含未矢量化部件”/);
ok('无矢量件且无原生文字时中文报错且不落盘',()=>assert.deepEqual(pdfCounts(),previousCounts));
await pa.exportParts(job,'pdf',300,{includeBitmaps:true});ok('没有矢量件仍可显式导出混合PDF',()=>assert.equal(invokes.at(-1).args.allowEmbeddedImages,true));
ok('没有原生文字时不启用Rust文字路径',()=>assert.equal(invokes.at(-1).args.allowLiveText,false));
const browserParts=await moduleFor('src/core/partsAssembly.ts',{...pdfStubs,'./utils':stubs['./utils'].replace('isTauri=true','isTauri=false')});
previousCounts=pdfCounts();await assert.rejects(()=>browserParts.exportParts(job,'pdf'),/仅桌面版支持/);
ok('PDF浏览器入口直接调用给中文提示，不落盘',()=>assert.deepEqual(pdfCounts(),previousCounts));
const structure={width:data.width,height:data.height,dpi:300,layers:psd.children.map(l=>({name:l.name,hidden:!!l.hidden,left:l.left,top:l.top,right:l.right,bottom:l.bottom,text:l.text?.text}))};
await writeFile(join(sample,'sample-structure.json'),JSON.stringify(structure,null,2));await writeFile(join(out,'results.json'),JSON.stringify({count,checks,structure},null,2));console.log(`分层导出 ${count} 组通过`);

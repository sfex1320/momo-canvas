/** PDF 分支使用真实导出控制流；只替代准备阶段和 IPC/存盘边界。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
Error.stackTraceLimit=0;
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-pdf-font-fallback");await mkdir(dir,{recursive:true});
const font=family=>({family,postScriptName:family.replaceAll(' ',''),label:family,weight:400,style:'normal'});
const installed=['ToneOZ-Pinyin-WenKai-Medium','SimSun','SimSun Bold','KaiTi','FangSong','SimHei','Microsoft YaHei'].map(font);
const text={id:'t',color:'#283144',letterSpacingPx:0,align:'left',rotationDeg:0,confirmedText:'限定美好',fontFamily:installed[0].family,fontPostScriptName:installed[0].postScriptName,fontSizePx:40,lineHeightPx:48,baselinePx:35,transform:[1,0,0,1,20,60]};
const job={id:'j',boardId:'b',sourceNodeId:'n',sourceSrc:'source',sourceSize:{width:400,height:240},revision:1,items:[{id:'a',name:'标题',selected:true,result:{src:'result'},placement:{box:[0,0,1,1]},textConversion:{mode:'editable',texts:[text],rendered:[{text,box:[0,0,1,1]}]}}],assembly:{outputScale:1,background:'transparent'}};
const state={activeId:'b',nodes:[{id:'n',data:{src:'source',quickElementJob:job}}]};
const qa={state,installed,writes:[],notices:[],calls:[],removed:[],failure:null};globalThis.pdfQA=qa;
// 导出只隔离组装后的入库副作用；真实收录桥由 test-local-edit-landing-assets 覆盖。
const stubs={
 './localEditLandingAssets':'export const collectLocalEditLanding=async()=>{throw Error("PDF 导出不应收录拆件组装成品");};',
 './stores/boardStore':'export const useBoard={getState:()=>globalThis.pdfQA.state};',
 './stores/uiStore':'export const toast=(message)=>globalThis.pdfQA.notices.push(message);export const pushError=()=>{throw Error("PDF 导出不应触发组装入库报错");};',
 './nodeEdit':'export const nodeMainImage=n=>n.data.src;',
 './quickElements':'export const quickElementsBusy=()=>false;',
 './quickElementRules':'export const quickElementReady=()=>true;export const quickElementTextOnly=()=>false;export const quickElementPixelBox=()=>{};',
 './imagePixels':'export const imagePng=async s=>s;',
 './partsPixelClient':'export const runPartsPixelTask=()=>{};export const retainPartsPixelSheet=()=>{};',
 './layering':'export const composePositionedLayers=()=>{};export const layeredPsdBytes=()=>{};export const exportPhotoshopTiff=()=>{};',
 './productionTools':'export const productionPrefs=()=>{};export const productionRun=()=>{};',
 './partsTextLayout':'export const partBitmapSrc=i=>i.result.src;export const partTextState=i=>i.textConversion;export const partTextActive=()=>true;export const preparePartText=()=>{};export const cachePartTextRendered=(c,layers)=>({...c,rendered:layers});',
 './services/posterLocal':'export const posterFonts=async()=>globalThis.pdfQA.installed;',
 './partsVector':`import {partSvgText} from './src/core/partsSvgText';export const partMember=()=>undefined;export const readPartVector=()=>undefined;export const buildPartsSvg=(rows,data)=>'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">'+rows.filter(r=>r.text).map(r=>partSvgText(r.text)).join('')+'</svg>';`,
 './utils':'export const isTauri=true;export const uid=()=>"test";export const sanitizeFilename=s=>s;export const dataUrlToBytes=()=>{};',
 './services/assetFiles':'export const assetsDir=async()=>"G:/fixture";',
 '@tauri-apps/plugin-dialog':'export const save=async()=>"G:/fixture/out.pdf";',
 '@tauri-apps/api/path':'export const dirname=async p=>p.slice(0,p.lastIndexOf("/"));export const join=async(...p)=>p.join("/");',
 '@tauri-apps/plugin-fs':'export const copyFile=()=>{throw Error("PDF不复制字体");};export const mkdir=()=>{};export const readFile=()=>{};export const writeFile=async(p,b)=>globalThis.pdfQA.writes.push(new TextDecoder().decode(b));export const remove=async p=>globalThis.pdfQA.removed.push(p);',
 '@tauri-apps/api/core':'export const invoke=async(cmd,args)=>{const q=globalThis.pdfQA;q.calls.push({cmd,args,svg:q.writes.at(-1)});if(q.failure)await q.failure(q.calls.length,q.writes.at(-1));};'
};
const bundle=await build({entryPoints:['src/core/partsAssembly.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'本机边界',setup(b){
 b.onLoad({filter:/partsAssembly\.ts$/},async a=>{let s=await readFile(a.path,'utf8');const start=s.indexOf('export async function partsExportData('),end=s.indexOf('function sourceName(',start);s=s.slice(0,start)+'export async function partsExportData(job){return {job,width:400,height:240};}\n'+s.slice(end);return {contents:s,loader:'ts'};});
 b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'stub'}:undefined);
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js',resolveDir:process.cwd()}));
}}]});
const q=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')),checks=[];
const missing=name=>'字体 '+name+' 缺少字形「好」，不允许替换字体';
function reset(){qa.writes=[];qa.notices=[];qa.calls=[];qa.removed=[];qa.installed=installed;qa.failure=null;}
const original=JSON.stringify(job);reset();qa.failure=async n=>{if(n===1)throw missing(text.fontPostScriptName);};
await q.exportParts(job,'pdf');assert.equal(qa.calls.length,2);assert.match(qa.writes[0],/ToneOZ/);assert.match(qa.writes[1],/font-family="&quot;SimSun&quot;"/);assert.doesNotMatch(qa.writes[1],/ToneOZ/);assert.equal(JSON.stringify(job),original);assert.match(qa.notices.join(),/字体 ToneOZ.*无法嵌入 PDF，本次导出已换用 SimSun/);assert.equal(qa.removed.length,1);checks.push('第一次缺字第二次成功、SVG换字、job不变、成功提示与清理');
reset();qa.failure=async(n,svg)=>{const name=svg.match(/font-family="([^"]+)"/)[1].replaceAll('&quot;','');throw missing(name);};
await assert.rejects(q.exportParts(job,'pdf'),/字体 .*缺少字形「好」/);assert.equal(qa.calls.length,q.PART_PDF_FONT_MAX_RETRIES+1);assert.equal(qa.notices.length,0);assert.doesNotMatch(qa.writes[2],/font-family="&quot;SimSun Bold&quot;"/);assert.equal(JSON.stringify(job),original);checks.push('最多三次重试、同family字重排除、失败保留最后字体和字');
for(const error of ['磁盘写入失败','字体 X 缺少字形「好」：错误文案已变化',new Error('PDF 转换失败')]){reset();qa.failure=async()=>{throw error;};await assert.rejects(q.exportParts(job,'pdf'));assert.equal(qa.calls.length,1);assert.equal(qa.removed.length,1);}checks.push('非缺字错误与变更文案不重试');
reset();qa.installed=[installed[0]];qa.failure=async()=>{throw missing(text.fontPostScriptName);};await assert.rejects(q.exportParts(job,'pdf'),/缺少字形「好」/);assert.equal(qa.calls.length,1);checks.push('没有可用兜底明确报原始缺字');
assert.deepEqual(q.parsePartsPdfMissingGlyph(missing('A B')),{font:'A B',glyph:'好'});assert.equal(q.parsePartsPdfMissingGlyph('字体 A 缺字'),null);
if(process.argv.includes('--native')){
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util'),exec=promisify(execFile);
 const {prepareNativePdf}=await import('./p12-native-pdf.mjs'),exe=await prepareNativePdf(),attempts=[];
 reset();qa.failure=async(n,svg)=>{
  const svgPath=join(dir,'native-attempt-'+n+'.svg'),pdfPath=join(dir,'native-attempt-'+n+'.pdf');await writeFile(svgPath,svg);
  try{await exec(exe,[svgPath,pdfPath]);attempts.push({n,success:true,pdfPath});}
  catch(error){const message=error.stderr?.match(/字体 .+ 缺少字形「[^」]+」，不允许替换字体/)?.[0];attempts.push({n,success:false,error:error.stderr});if(message)throw message;throw error;}
 };
 await q.exportParts(job,'pdf');assert.equal(qa.calls.length,2,'原生转换必须先真实缺字，再回退成功');assert.equal(attempts[0].success,false);assert.equal(attempts[1].success,true);
 const {stdout}=await exec('C:/Program Files/Git/mingw64/bin/pdftotext.exe',['-enc','UTF-8',attempts[1].pdfPath,'-']);assert.ok(stdout.includes(text.confirmedText),stdout);assert.equal(JSON.stringify(job),original);
 await writeFile(join(dir,'native-results.json'),JSON.stringify({attempts,text:stdout,notices:qa.notices},null,2));checks.push('真实Rust先ToneOZ缺字后SimSun成功，pdftotext可检索限定美好');
}
await writeFile(join(dir,'results.json'),JSON.stringify({checks},null,2));console.log(checks.join('\n'));

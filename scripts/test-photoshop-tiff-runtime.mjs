import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import http from 'node:http';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const out=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-photoshop-tiff-runtime");await mkdir(out,{recursive:true});
const source=`import React from 'react';import {createRoot} from 'react-dom/client';import {ExportStep} from './src/modules/canvas/parts/ExportStep';
import {exportPhotoshopTiff,layeredPsdBytes} from './src/core/layering';import {extractPsdLayerInfo} from './src/core/psdLayerInfo';
window.calls=[];window.errors=[];window.writes=[];window.removes=[];window.invokes=[];window.sequence=0;
const c=document.createElement('canvas');c.width=4;c.height=3;c.getContext('2d').fillRect(0,0,4,3);
const opts={width:4,height:3,composite:c.toDataURL(),layers:[{name:'透明件',src:c.toDataURL(),box:[0,0,1,1]}]};
window.runTiff=async()=>{window.expectedLayr=Array.from(extractPsdLayerInfo(await layeredPsdBytes(opts,300)).layerInfo);return exportPhotoshopTiff(opts,300);};
createRoot(document.getElementById('root')).render(<ExportStep current={!location.search.includes('stale')} job={{items:[],sourceSrc:'',assembly:{background:'sampled'}}} busy={false} onError={m=>window.errors.push(m)} onAction={fn=>fn().then(()=>window.done=true).catch(e=>window.errors.push(e.message))}/>);`;
const stubs={
 partsAssembly:`export const PARTS_FONT_FILES_NOTICE='测试字体声明';export const partsAssemblyCurrent=()=>!location.search.includes('stale');export const partsExportData=async()=>({composite:''});export const partsFilename=()=>"P3夹具";export const exportParts=async(job,format,dpi)=>{window.calls.push({format,dpi});await window.runTiff();};`,
 partsVector:`export const partMember=()=>undefined;export const readPartVector=()=>undefined;`,
 // 此用例使用空部件清单，只检查 TIFF 接口；真实就绪过滤由 P9a 面板与规则回归覆盖。
 quickElementRules:`export const quickElementReady=()=>true;`,
 productionTools:`export const productionPrefs=async()=>({});`,
 utils:`export const isTauri=location.search.includes('desktop');export const errMsg=e=>e.message;export const uid=()=>String(++window.sequence);export const dataUrlToBytes=s=>Uint8Array.from(atob(s.split(',')[1]),c=>c.charCodeAt(0));`,
 AssemblyPreview:`export const AssemblyPreview=()=>null;`,
 assetFiles:`export const assetsDir=async()=>"G:/fixture";`,
 core:`export const invoke=async(cmd,args)=>{window.invokes.push({cmd,args});if(window.failInvoke)throw Error('测试Rust失败');};`,
 path:`export const join=async(...parts)=>parts.join('/');`,
 'plugin-dialog':`export const save=async()=>window.cancel?null:'G:/fixture/output.tif';`,
 'plugin-fs':`export const writeFile=async(path,bytes)=>{window.writes.push({path,bytes:Array.from(bytes),binary:bytes instanceof Uint8Array});if(window.failWrite)throw Error('测试写入失败');};export const remove=async path=>{window.removes.push(path);if(window.failRemove)throw Error('测试删除失败');};`,
 maskCanvas:`export const loadImg=src=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=src;});`,
 export:`export const buildPosterPsd=()=>{throw Error('不使用海报分支');};export const textData=()=>{};`,
};
const bundle=await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'tsx'},bundle:true,platform:'browser',format:'esm',write:false,plugins:[{name:'隔离面板边界',setup(b){
 b.onResolve({filter:/partsAssembly$|partsVector$|quickElementRules$|productionTools$|utils$|AssemblyPreview$|assetFiles$|@tauri-apps\/|maskCanvas$|poster\/export$/},a=>{const key=a.path.split('/').at(-1);return Object.hasOwn(stubs,key)?{path:key,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
}}]});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url.startsWith('/bundle.js')?'text/javascript':'text/html');res.end(req.url.startsWith('/bundle.js')?bundle.outputFiles[0].contents:'<meta charset="utf-8"><div id="root"></div><script type="module" src="/bundle.js"></script>');});
await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1970),'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true});let count=0;const checks=[];
try{
 for(const mode of ['browser','desktop','desktop-stale']){
  const page=await browser.newPage();await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());await page.goto(`${origin}/?${mode}`, { timeout: 120000 });
  const button=page.getByRole('button',{name:'导出分层 TIF（Photoshop）',exact:true});await button.waitFor();
  assert.equal(await button.isEnabled(),mode==='desktop');assert.equal(await page.getByText('Photoshop 可直接编辑图层；其他软件只显示合成图',{exact:true}).count(),1);
  if(mode==='desktop'){
   await button.click();await page.waitForFunction(()=>window.done||window.errors.length);assert.deepEqual(await page.evaluate(()=>window.errors),[]);
   assert.deepEqual(await page.evaluate(()=>window.calls),[{format:'tiff',dpi:300}]);
   const result=await page.evaluate(()=>({writes:window.writes,removes:window.removes,invokes:window.invokes,layr:window.expectedLayr}));
   assert.equal(result.writes.length,2);assert.ok(result.writes.every(w=>w.binary));
   assert.deepEqual(result.removes,result.writes.map(w=>w.path));
   const {args}=result.invokes[0];assert.equal(result.invokes[0].cmd,'layer_export_photoshop_tiff');
   assert.equal(args.png,undefined);assert.equal(args.layerInfo,undefined);
   for(const p of [args.pngPath,args.layerInfoPath]){assert.equal(typeof p,'string');assert.match(p,/\.momo_export_\w+_(png|layr)\.bin$/);}
   assert.deepEqual(result.writes.find(w=>w.path===args.layerInfoPath).bytes,result.layr);
   count++;checks.push('真实浏览器二进制临时文件、仅路径IPC、同源Layr与finally清理');
   const cancelled=await page.evaluate(async()=>{window.cancel=true;try{await window.runTiff();}catch(e){return {error:e.message,writes:window.writes.length,removes:window.removes.length,invokes:window.invokes.length};}finally{window.cancel=false;}});
   assert.deepEqual(cancelled,{error:'已取消导出',writes:2,removes:2,invokes:1});count++;checks.push('取消保存不写临时文件');
   for(const failure of ['failWrite','failInvoke','failRemove']){
    const failed=await page.evaluate(async flag=>{window[flag]=true;const start=window.removes.length;let error;try{await window.runTiff();}catch(e){error=e.message;}finally{window[flag]=false;}return {error,removed:window.removes.length-start};},failure);
    assert.equal(failed.removed,2);assert.equal(failed.error,failure==='failWrite'?'测试写入失败':failure==='failInvoke'?'测试Rust失败':undefined);
    count++;checks.push(`${failure}仍清理临时路径`);
   }
  }
  else assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  assert.deepEqual(await page.evaluate(()=>window.errors),[]);await page.screenshot({path:join(out,`${mode}.png`)});await page.close();count++;checks.push(mode);
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
for(const file of ['src/core/layering.ts','src/core/partsAssembly.ts']){
 const text=await readFile(file,'utf8'),calls=text.match(/invoke\(["']layer_export_(?:photoshop|rgb)_tiff["'],[\s\S]*?\}\)/g);
 assert.equal(calls?.length,1);assert.doesNotMatch(calls[0],/Array\.from/);
}
count++;checks.push('两个TIFF invoke无Array.from');
await writeFile(join(out,'results.json'),JSON.stringify({count,checks},null,2));console.log(`P3面板运行时 ${count}项通过：桌面路径传输、清理及取消；浏览器/过期组置灰`);

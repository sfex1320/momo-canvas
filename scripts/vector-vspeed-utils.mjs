/** P13-W9 隔离测量设施；Git 对照只读，浏览器资料、缓存与产物均在本工作区 G 盘。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createServer} from './qa/p13-integ-vite.mjs';
export const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-vspeed'),evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/vector-vspeed-utils");
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const require=createRequire(path.resolve('package.json'));
export const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
export const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');
export const url=file=>'/'+path.relative(root,file).replaceAll('\\','/');
export async function benchmarkBundle(ref){
 const file=path.join(cache,ref?'baseline-core.mjs':'current-core.mjs');
 const result=await build({stdin:{contents:`export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {coreBlackMetrics} from './src/core/vectorRebuild/structured/core';export {StructuredRefitSessions} from './src/core/vectorRebuild/structured/refit';export {createParallelPartFitter} from './src/core/vectorRebuild/structured/parallelFit';export {createOffscreenRasterBackend} from './src/core/vectorRebuild/structured/backend';`,resolveDir:root,loader:'ts'},bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'只读测量',setup(b){b.onLoad({filter:/\.ts$/},async args=>{
  const relative=path.relative(root,args.path).replaceAll('\\','/');if(!relative.startsWith('src/'))return;
  let contents=ref?execFileSync('git',['show',ref+':'+relative],{encoding:'utf8',maxBuffer:20*1024*1024}):await fs.readFile(args.path,'utf8');
  contents=contents.replaceAll('\r\n','\n');
  if(relative.endsWith('/parallelFit.ts'))contents=contents.replace("new URL('./refitGeometryWorker.ts',import.meta.url)","new URL('/src/core/vectorRebuild/structured/refitGeometryWorker.ts',location.href)");
  if(relative.endsWith('/pipeline.ts'))contents=contents.replace('retain?.({sources,completions,purified,sourceLabels,masks});',`globalThis.__vspeedGeometry=sources.map(s=>({id:s.id,contours:s.geometries.map(g=>g.points.length),laces:s.laceEntries.length}));retain?.({sources,completions,purified,sourceLabels,masks});`);
  if(relative.endsWith('/pipeline.ts'))contents=contents.replace('noise=removeNoise(purified.labels,w,h,3);',`noise=(()=>{const start=performance.now();try{return removeNoise(purified.labels,w,h,3);}finally{globalThis.__vspeedPalette.noise=performance.now()-start;}})();`);
  if(relative.endsWith('/colorMerge.ts')){
   contents=contents.replace('if(options?.gradient===\'auto\')detectGradientRegions(base,rgba,w,h);',`globalThis.__vspeedPalette.purify=performance.now()-globalThis.__vspeedPalette.start;if(options?.gradient==='auto'){const start=performance.now();detectGradientRegions(base,rgba,w,h);globalThis.__vspeedPalette.gradient=performance.now()-start;}`);
   contents=contents.replace('return applyColorMerges(base,corrections,w,h,rgba);',`const start=performance.now();try{return applyColorMerges(base,corrections,w,h,rgba);}finally{globalThis.__vspeedPalette.merges=performance.now()-start;}`);
  }
  if(relative.endsWith('/gradientRegions.ts')){
   contents=contents.replace('const original=p.labels.slice(),',`let phaseStart=performance.now();const phases=globalThis.__vspeedPalette.gradientPhases={};const original=p.labels.slice(),`);
   contents=contents.replace(' for(let i=0;i<N;i++){\n  const x=i%w',` phases.lab=performance.now()-phaseStart;phaseStart=performance.now();for(let i=0;i<N;i++){\n  const x=i%w`);
   contents=contents.replace(' const mask=new Uint8Array(N),scratch=',` phases.smooth=performance.now()-phaseStart;phaseStart=performance.now();const mask=new Uint8Array(N),scratch=`);
   contents=contents.replace(' mask.fill(0);',` phases.regionsAndFit=performance.now()-phaseStart;phaseStart=performance.now();mask.fill(0);`);
   contents=contents.replace(' p.palette.forEach(c=>c.pixels=0);',` phases.ownership=performance.now()-phaseStart;phaseStart=performance.now();p.palette.forEach(c=>c.pixels=0);`);
   contents=contents.replace(' p.palette=kept.map(({c})=>c);p.coverages=kept.map(({i})=>p.coverages[i]);',` p.palette=kept.map(({c})=>c);p.coverages=kept.map(({i})=>p.coverages[i]);phases.compact=performance.now()-phaseStart;`);
  }
  if(relative.endsWith('/raster.ts')){
   contents=contents.replace('let transparent=false;','let transparent=false;globalThis.__vspeedPalette={start:performance.now()};let phaseStart=performance.now();');
   contents=contents.replace('let stableCount=0;','globalThis.__vspeedPalette.lab=performance.now()-phaseStart;phaseStart=performance.now();let stableCount=0;');
   contents=contents.replace('if(!hist.size)throw',"globalThis.__vspeedPalette.histogram=performance.now()-phaseStart;phaseStart=performance.now();if(!hist.size)throw");
   contents=contents.replace('const nearest=new Int16Array(w*h);',"globalThis.__vspeedPalette.kmeans=performance.now()-phaseStart;phaseStart=performance.now();const nearest=new Int16Array(w*h);");
   contents=contents.replace('nearest[i]=ds.indexOf(Math.min(...ds));}',"nearest[i]=ds.indexOf(Math.min(...ds));}globalThis.__vspeedPalette.nearest=performance.now()-phaseStart;phaseStart=performance.now();");
   contents=contents.replace('const palette=colors.map((rgb,i)=>',"globalThis.__vspeedPalette.coverage=performance.now()-phaseStart;const palette=colors.map((rgb,i)=>");
  }
  return {contents,loader:'ts'};
 });}}]});
 await fs.writeFile(file,result.outputFiles[0].text);return url(file);
}
export async function browserHarness(source,{name='harness',args=[],headless=true,plugins=[]}={}){
 const dir=path.join(cache,name);await fs.mkdir(dir,{recursive:true});
 await fs.writeFile(path.join(dir,'index.html'),'<meta charset="utf-8"><title>P13 矢量验收</title><script type="module" src="./harness.js"></script>');
 await fs.writeFile(path.join(dir,'harness.js'),source);
 const server=await createServer({configFile:false,root,plugins,cacheDir:path.join(dir,'vite-cache'),server:{host:'127.0.0.1',port:Number(process.env.MOMO_QA_PORT??1469),strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{entries:[path.join(dir,'index.html')]}});
 let browser;
 try{
  await server.listen();browser=await chromium.launch({headless,env:process.env,args:['--disk-cache-dir='+path.join(dir,'chrome-cache'),...args]});
  const page=await browser.newPage(),errors=[];page.setDefaultTimeout(600000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.config.server.port+url(path.join(dir,'index.html')));await page.waitForFunction(()=>window.ready===true);
  return {page,errors,browser,close:async()=>{await browser.close();await server.close();}};
 }catch(e){await browser?.close();await server.close();throw e;}
}
export const fixtures=[
 {name:'启航新征程',file:'work/build-cache/parts-fixtures/real-20261106/assets/1793975966184_gPwZZ1.png',options:{colorCount:2,gradient:'auto',layering:'stacked',tolerance:1,computeDevice:'gpu'}},
 {name:'秋日海报',file:'work/build-cache/parts-fixtures/autumn-poster-crop.png',options:{gradient:'auto',layering:'stacked',tolerance:1,computeDevice:'gpu'}},
];

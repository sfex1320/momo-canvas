/** P13-W5：真实模块 Worker、色板逐项对照、按需读取、缓存与取消。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),cache=resolve('work/build-cache/p13-perf'),dir=join(cache,'palette-worker');
const out=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-palette-worker-runtime"),port=Number(process.env.MOMO_QA_PORT??1465),origin='http://127.0.0.1:'+port;
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(dir,{recursive:true});await mkdir(out,{recursive:true});
await writeFile(join(dir,'index.html'),'<meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await writeFile(join(dir,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {VectorStructureCorrections} from '/src/modules/canvas/VectorStructuredControls';
import {prepareColorPalette,colorMergeRegions} from '/src/core/vectorRebuild/structured/colorMerge';
import {removeNoise} from '/src/core/vectorRebuild/structured/raster';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/vectorRebuild.css';
const q=window.paletteQA={mainPixels:0,workers:[],received:[],sent:[],changes:0,delay:0};
const w=80,h=64,c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');
ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);ctx.fillStyle='#d05020';ctx.fillRect(5,7,25,48);ctx.fillStyle='#303090';ctx.fillRect(30,7,40,48);
q.src=c.toDataURL();q.pixels=ctx.getImageData(0,0,w,h).data;q.value={parts:[],corrections:[],options:{colorCount:4,gradient:'off'},metrics:{}};
let root=createRoot(document.getElementById('root'));q.gesture=null;q.tool=null;
q.render=(src=q.src,value=q.value)=>flushSync(()=>root.render(<VectorStructureCorrections value={value} src={src} width={w} height={h} corrections={value.corrections} gesture={q.gesture} tool={q.tool} disabled={false} onTool={t=>{q.tool=t;q.render(src,value);}} onCancel={()=>{q.tool=null;q.gesture=null;q.render(src,value);}} onChange={()=>q.changes++} onRun={()=>{}}/>));
q.unmount=()=>{root.unmount();root=createRoot(document.getElementById('root'));};
q.baseline=(options,corrections=[])=>{const p=prepareColorPalette(q.pixels,w,h,options,corrections);removeNoise(p.labels,w,h,3);return p;};
q.regions=(p,box,partial)=>{const blocks=new Uint32Array(p.palette.length);for(const r of colorMergeRegions(p,box,w,h,partial))blocks[r.color]++;return Array.from(blocks);};
q.render();q.ready=true;
`);
const plugin={name:'palette-main-pixel-probe',enforce:'pre',transform(code,id){
 const file=id.replaceAll('\\','/').split('?')[0];
 if(file.endsWith('/structured/colorMerge.ts')||file.endsWith('/structured/raster.ts'))for(const name of ['prepareColorPalette','removeNoise','colorMergeRegions']){
  const token='export function '+name+'(';if(!code.includes(token))continue;
  code=code.replace(token,'function __qa_'+name+'(')+'\nexport function '+name+'(...args:Parameters<typeof __qa_'+name+'>){if(typeof window!=="undefined"&&window.paletteQA)window.paletteQA.mainPixels++;return __qa_'+name+'(...args);}';
 }
 return code;
}};
const server=await createServer({configFile:false,root,cacheDir:join(dir,'vite-cache'),plugins:[plugin],esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client']},server:{host:'127.0.0.1',port,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
await server.listen();const req=createRequire(join(process.env.MOMO_QA_NODE_MODULES,'placeholder.js')),{chromium}=req('playwright');
let browser;const results={tests:[],errors:[],requests:[]};
try{
 browser=await chromium.launch({headless:true,env:process.env});const page=await browser.newPage({viewport:{width:1200,height:900}});page.setDefaultTimeout(30000);
 page.on('pageerror',e=>results.errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(results.requests.push(r.request().url()),r.abort()));
 await page.addInitScript(()=>{
  const Native=window.Worker;window.Worker=class extends Native{
   constructor(url,options){super(url,options);const row={url:String(url),terminated:false};this.row=row;window.paletteQA?.workers.push(row);this.addEventListener('message',e=>window.paletteQA?.received.push({labels:e.data?.value?.labels?.byteLength,blocks:e.data?.value?.blocks?.byteLength}));}
   postMessage(message,transfer){super.postMessage(message,transfer);window.paletteQA?.sent.push({type:message.type,detached:(transfer??[]).map(v=>v.byteLength===0)});}
   set onmessage(listener){super.onmessage=listener?event=>{const delay=window.paletteQA?.delay??0;delay?setTimeout(()=>listener.call(this,event),delay):listener.call(this,event);}:null;}
   terminate(){this.row.terminated=true;super.terminate();}
  };
 });
 await page.goto(origin+'/'+relative(root,join(dir,'index.html')).replaceAll('\\','/'), { timeout: 120000 });await page.waitForFunction(()=>window.paletteQA?.ready);await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>window.paletteQA.mainPixels),0,'颜色区未展开，挂载不得读取或分析像素');
 assert.equal(await page.evaluate(()=>window.paletteQA.workers.length),0,'颜色区未展开不得创建 Worker');results.tests.push('未展开零像素计算/零 Worker');
 await page.locator('[data-vr-colors] > summary').click();
 await page.waitForFunction(()=>document.querySelectorAll('[data-vr-color]').length>0);
 assert.equal(await page.evaluate(()=>window.paletteQA.mainPixels),0,'打开颜色区后主线程仍不得运行像素算法');
 assert.ok((await page.evaluate(()=>window.paletteQA.sent)).every(v=>v.detached.every(Boolean)),'输入 Transferable 必须释放原缓冲区');
 assert.ok((await page.evaluate(()=>window.paletteQA.received)).some(v=>v.labels>0),'标签结果从 Worker 返回');
 results.tests.push('真实 Worker 与 Transferable');
 const parity=await page.evaluate(async()=>{
  const q=window.paletteQA,api=await import('/src/core/vectorRebuild/structured/paletteClient.ts');q.api=api;
  const compare=(a,b)=>JSON.stringify(a)===JSON.stringify(b),rows=[];
  const input=options=>({src:q.src,width:80,height:64,options,corrections:[]});
  for(const options of [{colorCount:2,gradient:'off'},{colorCount:4,gradient:'off'},{colorCount:6,gradient:'auto'}]){
   const request=input(options),expected=q.baseline(options),actual=await api.analyzeMergePalette(api.mergePaletteKey(q.src,80,64,options,[]),request);
   rows.push({options,palette:compare(actual.palette,expected.palette),diagnostics:compare(actual.diagnostics,expected.diagnostics),labels:compare(Array.from(actual.labels),Array.from(expected.labels)),transparent:actual.transparent===expected.transparent});
   for(const box of [[0,0,80,64],[5,7,70,55],[6,8,45,40]])for(const partial of [false,true]){
    const actualBlocks=await api.mergePaletteRegions(actual,box,80,64,partial);if(!compare(Array.from(actualBlocks),q.regions(expected,box,partial)))throw Error('框选统计与直接调用不一致');
   }
  }
  const base=q.baseline({colorCount:4,gradient:'off'}),into=base.palette[0].hex,from=[base.palette[1].hex];
  for(const corrections of [[{kind:'paletteMerge',source:'测试',into,from}],[{kind:'regionMerge',source:'测试',box:[5,7,70,55],mode:'gradient'}]]){
   const request={...input({colorCount:4,gradient:'off'}),corrections},expected=q.baseline(request.options,corrections),actual=await api.analyzeMergePalette(api.mergePaletteKey(q.src,80,64,request.options,corrections),request);
   rows.push({corrections,palette:compare(actual.palette,expected.palette),diagnostics:compare(actual.diagnostics,expected.diagnostics),labels:compare(Array.from(actual.labels),Array.from(expected.labels)),transparent:actual.transparent===expected.transparent});
  }
  const {readImagePixels,imagePixelBytes}=await import('/src/core/imagePixels.ts');
  const {prepareColorPalette}=await import('/src/core/vectorRebuild/structured/colorMerge.ts'),{removeNoise}=await import('/src/core/vectorRebuild/structured/raster.ts');
  for(const kind of ['linear','radial','alpha']){
   const c=document.createElement('canvas');c.width=96;c.height=72;const ctx=c.getContext('2d');
   if(kind==='alpha'){ctx.fillStyle='#112233';ctx.fillRect(8,8,60,40);ctx.fillStyle='rgba(30,90,200,.5)';ctx.fillRect(30,30,50,30);}
   else{const g=kind==='radial'?ctx.createRadialGradient(48,36,0,48,36,60):ctx.createLinearGradient(0,0,96,72);g.addColorStop(0,'#f0be96');g.addColorStop(.5,'#c89872');g.addColorStop(1,'#a07852');ctx.fillStyle=g;ctx.fillRect(0,0,96,72);}
   const src=c.toDataURL(),pixels=await readImagePixels(src),options={colorCount:8,gradient:'auto'},expected=prepareColorPalette(pixels.data,96,72,options,[]);removeNoise(expected.labels,96,72,3);
   const actual=await api.analyzeMergePalette(api.mergePaletteKey(src,96,72,options,[]),{src,width:96,height:72,options,corrections:[]});
   const {bytes,mime}=await imagePixelBytes(src),transparent=await api.probeImageTransparency(bytes,mime);
   if(transparent!==(kind==='alpha'))throw Error('Alpha 探针与实际像素不一致');
   rows.push({kind,palette:compare(actual.palette,expected.palette),diagnostics:compare(actual.diagnostics,expected.diagnostics),labels:compare(Array.from(actual.labels),Array.from(expected.labels)),transparent:actual.transparent===expected.transparent,gradients:actual.palette.filter(p=>p.gradient).length});
  }
  return rows;
 });
 for(const row of parity)for(const key of ['palette','diagnostics','labels','transparent'])assert.equal(row[key],true,key+' 必须与直接调用逐项一致');
 results.parity=parity;results.tests.push('主色/线性/径向/透明/合并/去噪逐项一致','18 组包含/相交统计一致','源图 Alpha 探针在线程中保持原结果');
 const cache=await page.evaluate(async()=>{
  const q=window.paletteQA,api=q.api,input={src:q.src,width:80,height:64,options:{colorCount:3,gradient:'off'},corrections:[]};
  const call=key=>api.analyzeMergePalette(key,input),before=q.workers.length;
  const a=await call('cache-a'),b=await call('cache-b'),a2=await call('cache-a'),afterHit=q.workers.length;
  await call('cache-c');const evicted=api.cachedMergePalette('cache-b')===undefined,retained=api.cachedMergePalette('cache-a')===a;
  await call('cache-b');
  const small=new api.MergePaletteCache(1_000_000),v={...a,labels:new Int16Array(4)};
  small.set('a',v);small.set('b',v);small.get('a');small.set('c',v);
  const bounded=new api.MergePaletteCache(),large={...a,labels:new Int16Array(20*1024*1024)};
  bounded.set('large-a',large);bounded.set('large-b',large);
  return {same:a===a2,hitWorkers:afterHit-before,totalWorkers:q.workers.length-before,evicted,retained,two:small.get('b')===undefined&&!!small.get('a')&&!!small.get('c'),bytes:bounded.get('large-a')===undefined&&!!bounded.get('large-b'),limit:api.MERGE_PALETTE_CACHE_BYTES};
 });
 assert.deepEqual(cache,{same:true,hitWorkers:2,totalWorkers:4,evicted:true,retained:true,two:true,bytes:true,limit:64*1024*1024});results.cache=cache;results.tests.push('候选返回命中、不重算、两份 LRU、64MiB 上限');
 // 延迟交付真实 Worker 结果，验证取消优先于迟到的 message 回调。
 await page.evaluate(()=>{const q=window.paletteQA;q.mainPixels=0;q.delay=500;q.next={...q.value,options:{colorCount:7,gradient:'off'}};q.oldKey=q.api.mergePaletteKey(q.src,80,64,q.next.options,[]);q.beforeReceived=q.received.length;q.render(q.src,q.next);});
 await page.waitForFunction(()=>window.paletteQA.received.length>window.paletteQA.beforeReceived);
 assert.equal(await page.locator('[data-vr-colors] fieldset').evaluate(el=>el.disabled),true);
 assert.match(await page.locator('[data-vr-colors]').innerText(),/正在分析颜色…/);
 await page.locator('[data-vr-corrections]').evaluate(el=>el.open=true);
 assert.equal(await page.getByRole('button',{name:'画分界线',exact:true}).isEnabled(),true);
 await page.evaluate(()=>{const q=window.paletteQA;q.delay=0;q.render(q.src,{...q.value,options:{colorCount:2,gradient:'off'}});});
 await page.waitForFunction(()=>document.querySelectorAll('[data-vr-color]').length===2&&!document.querySelector('[data-vr-colors] fieldset').disabled);await page.waitForTimeout(550);
 assert.equal(await page.evaluate(()=>window.paletteQA.api.cachedMergePalette(window.paletteQA.oldKey)===undefined),true,'取消的旧结果不能进入缓存');
 assert.equal(await page.locator('[data-vr-color]').count(),2,'迟到结果不能替换当前色板');
 assert.equal(await page.evaluate(()=>window.paletteQA.mainPixels),0);results.tests.push('加载时禁用颜色按钮、其他校对可用','切候选终止、迟到结果不写状态/缓存');
 await page.evaluate(()=>{const q=window.paletteQA;q.gesture={kind:'regionMerge',start:[5,7],end:[70,55]};q.tool='regionMerge';q.beforeReceived=q.received.length;q.render();});
 await page.waitForFunction(()=>document.querySelector('[data-vr-region-preview]')?.textContent.includes('2 色 · 2 块'));
 assert.equal(await page.evaluate(()=>window.paletteQA.mainPixels),0);assert.ok((await page.evaluate(()=>window.paletteQA.received)).some(v=>v.blocks>0));results.tests.push('真实 UI 框选只显示 Worker 统计');
 await page.evaluate(()=>{const q=window.paletteQA;q.delay=500;q.beforeReceived=q.received.length;q.last={...q.value,options:{colorCount:9,gradient:'off'}};q.lastKey=q.api.mergePaletteKey(q.src,80,64,q.last.options,[]);q.render(q.src,q.last);});
 await page.waitForFunction(()=>window.paletteQA.received.length>window.paletteQA.beforeReceived);
 await page.evaluate(()=>window.paletteQA.unmount());await page.waitForTimeout(550);
 assert.equal(await page.evaluate(()=>window.paletteQA.workers.every(w=>w.terminated)),true,'卸载后所有单次 Worker 都应终止');
 assert.equal(await page.evaluate(()=>window.paletteQA.api.cachedMergePalette(window.paletteQA.lastKey)===undefined),true);results.tests.push('卸载终止 Worker 并拒绝迟到缓存');
 await page.evaluate(()=>{const q=window.paletteQA;q.delay=0;q.tool=null;q.gesture=null;q.render('data:image/png;base64,YmFk');});
 await page.locator('[data-vr-colors] > summary').click();await page.locator('[data-vr-colors] [role="alert"]').waitFor();
 assert.match(await page.locator('[data-vr-colors] [role="alert"]').innerText(),/解码失败/);assert.equal(await page.locator('[data-vr-colors] fieldset').evaluate(el=>el.disabled),true);results.tests.push('解码失败显示原因');
 await page.evaluate(()=>{const q=window.paletteQA;q.savedFetch=window.fetch;window.fetch=(src,...args)=>String(src)==='data:image/png;base64,c3RyaW5nLWVycm9y'?Promise.reject('本地资产读取失败'):q.savedFetch(src,...args);q.render('data:image/png;base64,c3RyaW5nLWVycm9y');});
 await page.waitForFunction(()=>document.querySelector('[data-vr-colors] [role="alert"]')?.textContent==='本地资产读取失败',undefined,{timeout:1000});
 await page.evaluate(()=>{window.fetch=window.paletteQA.savedFetch;});results.tests.push('原生字符串错误也显示原因');
 await page.evaluate(()=>{const q=window.paletteQA;q.unmount();q.savedWorker=window.Worker;window.Worker=undefined;q.render(q.src,{...q.value,options:{colorCount:11}});});
 await page.locator('[data-vr-colors] > summary').click();await page.locator('[data-vr-colors] [role="alert"]').waitFor();
 assert.match(await page.locator('[data-vr-colors] [role="alert"]').innerText(),/无法创建颜色分析工作线程/);
 assert.equal(await page.evaluate(()=>window.paletteQA.mainPixels),0,'无 Worker 时也不得在主线程回退计算');
 await page.evaluate(()=>{window.Worker=window.paletteQA.savedWorker;window.paletteQA.unmount();});results.tests.push('Worker 不可用时明确失败，无主线程回退');
 assert.ok((await page.evaluate(()=>window.paletteQA.sent)).every(v=>v.detached.length>0&&v.detached.every(Boolean)),'所有标签/字节输入都必须使用 Transferable');
 console.log('PASS：'+results.tests.join('；'));
 assert.deepEqual(results.errors,[]);assert.deepEqual(results.requests,[]);
}catch(e){results.failure=e.stack;throw e;}finally{await browser?.close();await server.close();await writeFile(join(out,'palette-worker.json'),JSON.stringify(results,null,2));}

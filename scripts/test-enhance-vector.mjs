/** P15-U6：离线结构化矢量放大；不调用模型，所有构建/临时文件位于本工作区 G 盘。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p15-u6'),evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-vector");
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
process.env.MOMO_QA_CACHE=cache;process.env.MOMO_QA_PORT??='1630';
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const {build,backend}=await import('./vector-structured-test-utils.mjs');
const require=createRequire(path.resolve('package.json'));
const canvasPackage=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
const {createCanvas,ImageData,Path2D}=require(path.resolve('node_modules/.pnpm',canvasPackage,'node_modules/@napi-rs/canvas'));
const raster={...backend,async renderPng(svg,width,height){
  const pixels=await this.renderToPixels(svg,width,height),canvas=createCanvas(width,height);
  canvas.getContext('2d').putImageData(new ImageData(pixels.rgba,width,height),0,0);
  return new Uint8Array(await canvas.encode('png'));
}};
const measure=process.argv.includes('--measure'),fixtures=process.argv.includes('--fixtures'),benchmarkOnly=process.argv.includes('--benchmark-only');
const source=measure?
  "export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {visibleBlockDifference} from './src/core/vectorRebuild/structured/optimize';":
  "export * from './src/core/enhanceVector';";
if(!measure)assert.ok(await fs.stat('src/core/enhanceVector.ts').catch(()=>null),'尚未实现 vectorUpscale 核心模块');
const bundle=await build({stdin:{contents:source,resolveDir:root},bundle:true,write:false,format:'esm',platform:'node'});
const moduleFile=path.join(cache,measure?'calibration-api.mjs':'enhance-vector-api.mjs');
await fs.writeFile(moduleFile,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(moduleFile).href+'?'+Date.now());
const rows=[],tests=[];
async function test(name,fn){try{await fn();tests.push({name,exitCode:0});console.log('通过：'+name);}catch(e){tests.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+' / '+e.message);}}
const flat=(transparent=false)=>{
  const width=80,height=60,rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgba.set(x>=16&&x<64&&y>=12&&y<48?[24,110,190,255]:[245,235,215,transparent?0:255],(y*width+x)*4);
  return {width,height,rgba};
};
/** 与 P14 sr_bench 相同的 Y' 和 11×11 高斯窗；只平均完整、不透明窗口。 */
function quality(a,b){
  assert.equal(a.width,b.width);assert.equal(a.height,b.height);
  const w=a.width,h=a.height,k=Array.from({length:11},(_,i)=>Math.exp(-((i-5)**2)/(2*1.5**2))),norm=k.reduce((s,n)=>s+n,0);
  k.forEach((n,i)=>{k[i]=n/norm;});
  const ring=Array.from({length:11},()=>new Float64Array(w*5)),opaque=Array.from({length:11},()=>new Uint8Array(w));
  const la=new Float64Array(w),lb=new Float64Array(w),valid=new Uint8Array(w);let error=0,rgbError=0,samples=0,sum=0,windows=0;
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4;la[x]=.299*a.rgba[i]+.587*a.rgba[i+1]+.114*a.rgba[i+2];lb[x]=.299*b.rgba[i]+.587*b.rgba[i+1]+.114*b.rgba[i+2];
      valid[x]=Number(a.rgba[i+3]===255&&b.rgba[i+3]===255);
      if(valid[x]){error+=(la[x]-lb[x])**2;for(let c=0;c<3;c++)rgbError+=(a.rgba[i+c]-b.rgba[i+c])**2;samples++;}
    }
    const row=ring[y%11],vrow=opaque[y%11];
    for(let x=5;x<w-5;x++){
      const o=x*5;let ok=1;row.fill(0,o,o+5);
      for(let j=0;j<11;j++){
        const t=x+j-5,aa=la[t],bb=lb[t],q=k[j];ok&=valid[t];
        row[o]+=q*aa;row[o+1]+=q*bb;row[o+2]+=q*aa*aa;row[o+3]+=q*bb*bb;row[o+4]+=q*aa*bb;
      }vrow[x]=ok;
    }
    if(y<10)continue;
    for(let x=5;x<w-5;x++){
      let am=0,bm=0,as=0,bs=0,ab=0,ok=1;const o=x*5;
      for(let j=0;j<11;j++){
        const index=(y-10+j)%11,r=ring[index],q=k[j];ok&=opaque[index][x];
        am+=q*r[o];bm+=q*r[o+1];as+=q*r[o+2];bs+=q*r[o+3];ab+=q*r[o+4];
      }
      if(!ok)continue;
      const va=Math.max(0,as-am*am),vb=Math.max(0,bs-bm*bm),cov=ab-am*bm;
      sum+=Math.max(-1,Math.min(1,((2*am*bm+6.5025)*(2*cov+58.5225))/((am*am+bm*bm+6.5025)*(va+vb+58.5225))));windows++;
    }
  }
  return {psnrY:error?10*Math.log10(255**2/(error/samples)):null,psnrRGB:rgbError?10*Math.log10(255**2/(rgbError/(samples*3))):null,ssim:sum/windows,samples,windows};
}
function nearest(image,width,height){
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const src=(Math.min(image.height-1,Math.floor((y+.5)*image.height/height))*image.width+Math.min(image.width-1,Math.floor((x+.5)*image.width/width)))*4;
    rgba.set(image.rgba.subarray(src,src+4),(y*width+x)*4);
  }return {width,height,rgba};
}
function onWhite(image){
  const rgba=image.rgba.slice();
  for(let i=0;i<rgba.length;i+=4){const a=rgba[i+3]/255;for(let c=0;c<3;c++)rgba[i+c]=Math.round(rgba[i+c]*a+255*(1-a));rgba[i+3]=255;}
  return {...image,rgba};
}
async function benchmark(svg,suitable){
  const input=await backend.decode(await fs.readFile('work/build-cache/p14/upscale-fixtures/10-sheet-1024.jpg'));
  const gt=await backend.decode(await fs.readFile('work/build-cache/p14/upscale-fixtures/gt/10-sheet-gt.png'));
  const png=await raster.renderPng(svg,3840,1920),vector=await backend.decode(png),nn=nearest(input,3840,1920);
  const result={suitable,diagnosticOnly:!suitable,options:'容差1 / 渐变auto / stacked / 结构优化auto / 自动颜色数 / geometry / cpu',svgSha256:createHash('sha256').update(svg).digest('hex'),
    dimensions:[3840,1920],method:"共同白衬色包含全部像素；Y'=0.299R+0.587G+0.114B, sRGB 0–255；SSIM 11×11高斯窗 sigma=1.5 K1=.01 K2=.03，仅完整窗；另附P14原定义的不透明像素口径；无对齐、无锐化、无调参",
    nearest:quality(nn,gt),vector:quality(onWhite(vector),gt),vectorOpaqueOnly:quality(vector,gt),p14Reference:{psnrDb:33.6,ssim:null,source:'本轮任务 brief 给定；未提供该次原始输出，未重跑模型'}};
  await fs.writeFile(path.join(evidence,'sheet-diagnostic.svg'),svg);
  await fs.writeFile(path.join(evidence,'benchmark.json'),JSON.stringify(result,null,2));
  const regions=[['标题',1050,280,900,430],['渐变与楼群',1000,790,1300,460],['小字',2250,180,900,700],['气球',3000,1150,800,650]];
  for(const [name,x,y,w,h] of regions){
    const c=createCanvas(w*3,h),ctx=c.getContext('2d');
    for(const [index,pixels] of [nn,vector,gt].entries()){
      const crop=new Uint8ClampedArray(w*h*4);
      for(let row=0;row<h;row++)crop.set(pixels.rgba.subarray(((y+row)*3840+x)*4,((y+row)*3840+x+w)*4),row*w*4);
      ctx.putImageData(new ImageData(crop,w,h),index*w,0);
    }
    await fs.writeFile(path.join(evidence,`crop-${name}.png`),await c.encode('png'));
  }
  const preview=createCanvas(1024,512),ctx=preview.getContext('2d'),full=createCanvas(3840,1920);
  full.getContext('2d').putImageData(new ImageData(vector.rgba,3840,1920),0,0);ctx.drawImage(full,0,0,1024,512);
  await fs.writeFile(path.join(evidence,'sheet-vector-preview.png'),await preview.encode('png'));
  console.log('总稿4K诊断：'+JSON.stringify(result));
}
/** 只替换 Node 中不存在的宿主传输；实际结构化算法、原尺寸守门和离屏绘制仍执行。 */
async function runtimeApi(native){
  const result=await build({stdin:{contents:"export * from './src/core/enhanceVector';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node',plugins:[{
    name:'u6-host-transport',setup(b){
      b.onResolve({filter:/^\.\/utils$|^\.\/vectorRebuild\/structured\/client$|^@tauri-apps\/(?:api\/(?:core|path)|plugin-fs)$/},args=>{
        if(!args.importer.replaceAll('\\','/').endsWith('/src/core/enhanceVector.ts'))return;
        return {path:args.path,namespace:'u6-host'};
      });
      b.onLoad({filter:/.*/,namespace:'u6-host'},({path:p})=>({contents:p==='./utils'?`export const isTauri=${native};`:
        p.endsWith('/client')?"export const startStructuredRedraw=(input,options)=>globalThis.__u6Runtime.start(input,options);export const releaseStructuredSession=id=>globalThis.__u6Runtime.release(id);":
        p.endsWith('/core')?"export const invoke=(...args)=>globalThis.__u6Runtime.invoke(...args);":
        p.endsWith('/path')?"export const tempDir=async()=>globalThis.__u6Runtime.tmp;export const join=async(...p)=>p.join('/');":
        "export const readFile=(...args)=>globalThis.__u6Runtime.read(...args);export const remove=(...args)=>globalThis.__u6Runtime.remove(...args);",loader:'js'}));
    },
  }]});
  const file=path.join(cache,native?'native-api.mjs':'browser-api.mjs');await fs.writeFile(file,result.outputFiles[0].text);
  return import(pathToFileURL(file).href+'?'+Date.now());
}
async function runtimeTests(){
  const p=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {StructuredStageCache} from './src/core/vectorRebuild/structured/stageCache';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node'});
  const f=path.join(cache,'runtime-pipeline.mjs');await fs.writeFile(f,p.outputFiles[0].text);const pipeline=await import(pathToFileURL(f).href);
  globalThis.Path2D=Path2D;
  globalThis.OffscreenCanvas=class{
    constructor(w,h){this.canvas=createCanvas(w,h);}
    get width(){return this.canvas.width;}set width(v){this.canvas.width=v;}
    get height(){return this.canvas.height;}set height(v){this.canvas.height=v;}
    getContext(...args){return this.canvas.getContext(...args);}
    async convertToBlob(){return new Blob([await this.canvas.encode('png')],{type:'image/png'});}
  };
  const calls=[],released=[],removed=[];
  const runtime=globalThis.__u6Runtime={tmp:cache.replaceAll('\\','/'),
    start(input,options){calls.push(structuredClone(input.options));return {promise:pipeline.structuredRedraw(input,backend,options.onProgress),cancel(){}};},
    release(id){released.push(id);},
    async invoke(command,args){assert.equal(command,'vector_export');calls.push(args);runtime.png=await raster.renderPng(args.svg,args.wMm,args.hMm);},
    async read(file){assert.match(file,/momo-vector-upscale-.*\.png$/);return runtime.png;},
    async remove(file){removed.push(file);},
  };
  try{
    const browser=await runtimeApi(false),native=await runtimeApi(true);
    await test('浏览器默认路线用离屏曲线渲染，透明、渐变和尺寸正确',async()=>{
      const input=flat(true),result=await browser.vectorUpscale(input,{width:320,height:240});assert.equal(result.suitable,true);
      const png=await backend.decode(result.png);assert.equal(png.width,320);assert.equal(png.height,240);assert.equal(png.rgba[3],0);
      assert.match(result.notices.join(' '),/浏览器/);assert.equal(calls[0].partEngine,'geometry');assert.ok(released.length>0);
      const w=80,h=60,rgba=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set([40+x*2,100+x,160+x,255],(y*w+x)*4);
      const gradient=await browser.vectorUpscale({width:w,height:h,rgba},{width:320,height:240});assert.equal(gradient.suitable,true);assert.match(gradient.svg,/<linearGradient/);
      const pixels=await backend.decode(gradient.png);assert.ok(pixels.rgba[(120*320+280)*4]-pixels.rgba[(120*320+40)*4]>90);
    });
    await test('浏览器超预算提前报桌面提示，原生预算也提前拒绝',async()=>{
      const before=calls.length;await assert.rejects(()=>browser.vectorUpscale(flat(),{width:10000,height:7500}),/浏览器.*桌面/);
      await assert.rejects(()=>native.vectorUpscale(flat(),{width:12000,height:9000}),/6400/);assert.equal(calls.length,before);
    });
    await test('桌面入口复用 vector_export PNG 并清理临时文件',async()=>{
      const before=removed.length,result=await native.vectorUpscale(flat(),{width:320,height:240});assert.equal(result.suitable,true);
      const call=calls.findLast(c=>c.format==='png');assert.equal(call.wMm,320);assert.equal(call.hMm,240);assert.equal(call.svg,result.svg);
      assert.equal(removed.length,before+1);assert.ok(removed.at(-1).startsWith(runtime.tmp));
      const png=await backend.decode(result.png);assert.equal(png.width,320);assert.equal(png.height,240);
    });
    await test('热缓存的本次优化耗时为零，不沿用首次优化耗时',async()=>{
      const original=runtime.start,stageCache=new pipeline.StructuredStageCache();
      runtime.start=(input,options)=>({promise:pipeline.structuredRedraw(input,backend,options.onProgress,undefined,undefined,stageCache),cancel(){}});
      try{
        const first=await native.vectorUpscale(flat(),{width:320,height:240}),events=[];
        const second=await native.vectorUpscale(flat(),{width:320,height:240},{},{onProgress:p=>events.push(p)});
        assert.equal(first.suitable,true);assert.equal(second.suitable,true);assert.equal(first.svg,second.svg);
        assert.ok(events.some(p=>p.detail.includes('结果已就绪')),'必须实际命中结构化输出缓存');
        assert.ok(first.metrics.optimizeMs>0);assert.equal(second.metrics.optimizeMs,0);assert.equal(second.metrics.optimization.elapsedMs,0);
        assert.ok(second.metrics.vectorizeMs<=second.metrics.elapsedMs);
      }finally{runtime.start=original;}
    });
    await test('原生渲染途中取消立即拒绝，宿主结束后才清理，不读取迟到文件',async()=>{
      const before=removed.length,controller=new AbortController();let enter,finish,cleaned,reads=0;
      const entered=new Promise(r=>{enter=r;}),gate=new Promise(r=>{finish=r;}),cleanup=new Promise(r=>{cleaned=r;});
      runtime.invoke=async()=>{enter();await gate;};runtime.read=async()=>{reads++;throw Error('不应读取迟到结果');};runtime.remove=async file=>{removed.push(file);cleaned();};
      const pending=native.vectorUpscale(flat(),{width:160,height:120},{},{signal:controller.signal});
      await entered;controller.abort();await assert.rejects(()=>pending,{name:'AbortError'});assert.equal(removed.length,before);
      finish();await cleanup;assert.equal(removed.length,before+1);assert.equal(reads,0);
    });
  }finally{delete globalThis.__u6Runtime;delete globalThis.OffscreenCanvas;delete globalThis.Path2D;}
}
if(benchmarkOnly){
  const previous=JSON.parse(await fs.readFile(path.join(evidence,'benchmark.json'),'utf8'));
  await benchmark(await fs.readFile(path.join(evidence,'sheet-diagnostic.svg'),'utf8'),previous.suitable);
}
if(!measure&&!benchmarkOnly){
  await test('预检与大面积颜色偏移指标可独立检查',async()=>{
    assert.equal(typeof api.precheckVectorUpscale,'function','缺少快速预检');
    assert.equal(typeof api.vectorColorShift,'function','缺少分块平均色差');
    const input=flat(),same=api.vectorColorShift(input,input);assert.equal(same.warning,false);
    const shifted=structuredClone(input);for(let i=0;i<shifted.rgba.length;i+=4)for(let c=0;c<3;c++)shifted.rgba[i+c]=Math.max(0,shifted.rgba[i+c]-18);
    assert.equal(api.vectorColorShift(input,shifted).warning,true);
    assert.equal((await api.precheckVectorUpscale(input)).rejected,false);
  });
  await test('PSNR/SSIM 实现可检出相同图和常量亮度偏移',async()=>{
    const a=flat(),b=structuredClone(a);assert.equal(quality(a,a).ssim,1);assert.equal(quality(a,a).psnrY,null);
    for(let i=0;i<b.rgba.length;i+=4)for(let c=0;c<3;c++)b.rgba[i+c]=Math.max(0,b.rgba[i+c]-10);
    const q=quality(a,b);assert.ok(Math.abs(q.psnrY-28.1308036)<1e-5);assert.ok(q.ssim<1);
  });
  await test('纯色平面稿按目标尺寸输出 PNG、SVG 和指标，三阶段进度有序',async()=>{
    const events=[],result=await api.vectorUpscale(flat(),{width:320,height:240},{rasterBackend:raster},{onProgress:p=>events.push(p)});
    assert.equal(result.suitable,true);assert.ok(result.svg.startsWith('<svg'));
    const png=await backend.decode(result.png);assert.equal(png.width,320);assert.equal(png.height,240);
    assert.ok(result.metrics.objects>0);assert.ok(result.metrics.anchors>0);assert.ok(result.metrics.elapsedMs>=0);
    assert.deepEqual([...new Set(events.map(p=>p.stage))],['矢量化','优化','渲染']);
    assert.ok(events.every((p,i)=>!i||p.fraction>=events[i-1].fraction));assert.equal(events.at(-1).fraction,1);
    assert.equal(result.metrics.optimization.active,'after');
  });
  await test('透明平面稿保留 Alpha，原图像素不变',async()=>{
    const input=flat(true),copy=input.rgba.slice(),result=await api.vectorUpscale(input,{width:240,height:180},{rasterBackend:raster});
    assert.equal(result.suitable,true);const png=await backend.decode(result.png);
    assert.equal(png.rgba[3],0);assert.equal(png.rgba[(90*240+120)*4+3],255);assert.deepEqual(input.rgba,copy);
  });
  await test('明确关闭优化仍完成三阶段并报告关闭',async()=>{
    const result=await api.vectorUpscale(flat(),{width:160,height:120},{structureOptimize:'off',rasterBackend:raster});
    assert.equal(result.suitable,true);assert.equal(result.metrics.optimization,undefined);
  });
  await test('优化故障退回未优化 SVG，并向调用方提供原因',async()=>{
    let renders=0;
    const result=await api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:{...raster,async renderToPixels(...args){
      if(++renders===2)throw Error('离线优化栅格故障');return raster.renderToPixels(...args);
    }}});
    assert.equal(result.suitable,true);assert.equal(result.metrics.optimization.active,'before');assert.match(result.notices.join(' '),/离线优化栅格故障/);
    const png=await backend.decode(result.png);assert.equal(png.width,160);assert.equal(png.height,120);
  });
  await test('编码图片可输入，旧对象的视觉来源和掩码字段不进入管线',async()=>{
    const input=flat(),c=createCanvas(input.width,input.height);c.getContext('2d').putImageData(new ImageData(input.rgba,input.width,input.height),0,0);
    const encoded=await c.encode('png'),result=await api.vectorUpscale(new Uint8Array(encoded),{width:160,height:120},{rasterBackend:raster});assert.equal(result.suitable,true);
    const url=await api.vectorUpscale('data:image/png;base64,'+encoded.toString('base64'),{width:160,height:120},{rasterBackend:raster});assert.equal(url.suitable,true);assert.equal(url.svg,result.svg);
    const legacy=await api.vectorUpscale({...input,masks:[{label:'不允许进入的旧视觉数据'}]},{width:160,height:120},{partEngine:'vision',partVisionModelId:'不允许调用',rasterBackend:raster});
    assert.equal(legacy.suitable,true);assert.equal(legacy.svg,result.svg);
  });
  await test('纹理退回不会调用目标渲染，仍保留 SVG 与原尺寸回评指标',async()=>{
    const width=40,height=32,rgba=new Uint8ClampedArray(width*height*4);let seed=71;
    for(let i=0;i<rgba.length;i+=4){for(let c=0;c<3;c++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;rgba[i+c]=seed>>>24;}rgba[i+3]=255;}
    let renders=0;const result=await api.vectorUpscale({width,height,rgba},{width:200,height:160},{rasterBackend:{...raster,async renderPng(...args){renders++;return raster.renderPng(...args);}}});
    assert.equal(result.suitable,false);assert.equal(renders,0);assert.equal(result.png,undefined);assert.ok(result.svg.length>0);assert.match(result.reason,/纹理|细节/);assert.ok(result.metrics.fidelity.rmseRGB>0);
  });
  await test('非整数、非正数和改变长宽比的目标尺寸被拒绝',async()=>{
    for(const target of [{width:0,height:100},{width:40.5,height:30},{width:100,height:100},{width:40000,height:30000},{width:12000,height:9000}])
      await assert.rejects(()=>api.vectorUpscale(flat(),target,{rasterBackend:raster}),/尺寸|比例/);
  });
  await test('栅格后端错误尺寸和伪 PNG 不得当作放大成功',async()=>{
    await assert.rejects(()=>api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:{...raster,async renderPng(){return raster.renderPng('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><path fill="red" d="M0 0H4V4H0Z"/></svg>',4,4);}}}),/尺寸/);
    await assert.rejects(()=>api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:{...raster,async renderPng(){return new Uint8Array([1,2,3]);}}}),/PNG/);
    let count=0;
    await assert.rejects(()=>api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:{...raster,async renderToPixels(...args){const p=await raster.renderToPixels(...args);if(++count>=2)return {...p,width:p.width+1};return p;}}}),/尺寸/);
  });
  await test('预先取消、矢量化中取消、优化前取消和渲染中取消均抛 AbortError',async()=>{
    const c=new AbortController();c.abort();await assert.rejects(()=>api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:raster},{signal:c.signal}),{name:'AbortError'});
    for(const phase of ['矢量化','优化','渲染']){
      const controller=new AbortController();
      await assert.rejects(()=>api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:raster},{signal:controller.signal,onProgress:p=>{if(p.stage===phase)controller.abort();}}),{name:'AbortError'});
    }
    let entered;const ready=new Promise(resolve=>{entered=resolve;}),controller=new AbortController();
    const pending=api.vectorUpscale(flat(),{width:160,height:120},{rasterBackend:{...raster,renderPng(){entered();return new Promise(()=>{});}}},{signal:controller.signal});
    await ready;controller.abort();await assert.rejects(()=>pending,{name:'AbortError'});
  });
  await runtimeTests();
}
const cases=[
  ['画板1','转矢量测试/画板 1.png',true],['画板2','转矢量测试/画板 2.png',true],['画板3','转矢量测试/画板 3.png',true],
  ['秋日海报','work/build-cache/parts-fixtures/autumn-poster-crop.png',true],
  ['总稿1024','work/build-cache/p14/upscale-fixtures/10-sheet-1024.jpg',true],
  ['火星','work/build-cache/p14/upscale-fixtures/03-mars.png',false],
  ['地铁','work/build-cache/p14/upscale-fixtures/02-subway512.png',false],
  ['跳伞','work/build-cache/p14/upscale-fixtures/06-skydive.png',false],
];
if(measure||fixtures)for(const [name,file,want] of cases){
  const image=await backend.decode(await fs.readFile(file));console.log(`开始：${name} ${image.width}×${image.height}`);
  if(measure){
    const start=performance.now();
    try{
      const result=await api.structuredRedraw({...image,options:{tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',partEngine:'geometry',computeDevice:'cpu'}},backend,p=>{if(p.stage!=='几何'||!p.completed||p.completed===p.total)console.log(`${name} ${p.stage} ${p.completed}/${p.total}`);});
      const rendered=await backend.renderToPixels(result.svg,image.width,image.height),blocks=api.visibleBlockDifference(image.rgba,rendered.rgba,image.width,image.height,1);
      rows.push({name,file,want,width:image.width,height:image.height,color:result.metrics.color,edge:result.metrics.edge,corePixels:blocks.corePixels,coreRatio:blocks.corePixels/(image.width*image.height),optimization:result.optimization,elapsedMs:performance.now()-start});
      delete rows.at(-1).optimization?.alternate;
      await fs.writeFile(path.join(cache,name+'.svg'),result.svg);
    }catch(e){rows.push({name,file,want,error:e.stack,elapsedMs:performance.now()-start});}
    console.log(JSON.stringify(rows.at(-1)));
    await fs.writeFile(path.join(evidence,'calibration.json'),JSON.stringify({options:{tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',partEngine:'geometry',computeDevice:'cpu'},rows},null,2));
  }else await test(name+'适用性与尺寸',async()=>{
    const target=name==='总稿1024'?{width:3840,height:1920}:{width:image.width*2,height:image.height*2};
    const result=await api.vectorUpscale(image,target,{rasterBackend:raster});
    rows.push({name,file,want,suitable:result.suitable,reason:result.reason,metrics:result.metrics});
    if(result.svg)await fs.writeFile(path.join(cache,name+'.svg'),result.svg);
    if(name==='总稿1024')await benchmark(result.svg,result.suitable);
    assert.equal(result.suitable,want,JSON.stringify(rows.at(-1)));
    if(want){const png=await backend.decode(result.png);assert.equal(png.width,target.width);assert.equal(png.height,target.height);await fs.writeFile(path.join(cache,name+'-upscale.png'),result.png);}
    else {assert.match(result.reason,/细节|纹理|照片/);assert.equal(result.png,undefined);}
  });
}
if(!measure&&!benchmarkOnly){
  const exitCode=tests.some(t=>t.exitCode)?1:0;
  await fs.writeFile(path.join(evidence,fixtures?'fixtures.json':'unit.json'),JSON.stringify({command:process.argv.slice(1).join(' '),exitCode,tests,rows},null,2));
  process.exitCode=exitCode;
}

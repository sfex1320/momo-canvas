import path from 'node:path';
import fs from 'node:fs/promises';

import {createRequire} from 'node:module';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const cache=path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/masked-texture');
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache,'evidence'));
await Promise.all([cache,evidence].map(p=>fs.mkdir(p,{recursive:true})));
const srv=await createServer({root:process.cwd(),configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:[],noDiscovery:true,include:[...Object.keys(require('../package.json').dependencies),'react/jsx-runtime','react/jsx-dev-runtime','react-dom/client','zustand/react/shallow','zustand/shallow','opencc-js/t2cn','pdf-lib/es/utils/png']},server:{host:'127.0.0.1',port:0,watch:null,hmr:false},logLevel:'error'});
let browser;try{
  await srv.listen();
  browser=await chromium.launch({headless:true,args:['--disk-cache-dir='+path.join(cache,'browser')]});
  const page=await browser.newPage();
  const origin='http://127.0.0.1:'+srv.httpServer.address().port;
  await page.route(origin+'/masked-texture-check.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>去纹理验收</title>'}));
  if(process.env.MOMO_QA_TEXTURE_IMAGE)await page.route(origin+'/reference.png',r=>r.fulfill({path:process.env.MOMO_QA_TEXTURE_IMAGE,contentType:'image/png'}));
  await page.goto(origin+'/masked-texture-check.html',{timeout:120000});
  const result=await page.evaluate(async checkReal=>{
    const {filterMaskedTexture:filter,filterBackgroundTone,compositeMaskedTexture:composite}=await import('/src/core/maskedTextureClient.ts');
    const {encodeTexturePng}=await import('/src/core/maskedTexturePng.ts');
    const signal=new AbortController().signal, checks=[];
    const assert=(value,name,detail='')=>{if(!value)throw Error(name+' '+detail);checks.push(name);};
    async function raw(url){
      const d=new ImageDecoder({type:'image/png',data:await(await fetch(url)).arrayBuffer(),colorSpaceConversion:'none'});
      try{const {image}=await d.decode();try{
        const buf=new Uint8ClampedArray(image.allocationSize());await image.copyTo(buf);
        if(image.format==='BGRA' || image.format==='BGRX')for(let i=0;i<buf.length;i+=4){const r=buf[i+2];buf[i+2]=buf[i];buf[i]=r;if(image.format==='BGRX')buf[i+3]=255;}
        return {data:buf,width:image.codedWidth,height:image.codedHeight};
      }finally{image.close();}}finally{d.close();}
    }
    const w=240,h=164,rgba=new Uint8ClampedArray(w*h*4),selection=new Uint8ClampedArray(rgba.length);
    async function input(fx,fy,rough=false) {
      let seed=1841;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const p=(y*w+x)*4;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const rgb=(x>155?145:85)+x*.1+y*.04+14*Math.cos(2*Math.PI*(fx*x+fy*y)/64)+(rough?(seed/2**32-.5)*12:0);
        rgba[p]=rgb;rgba[p+1]=rgb+8;rgba[p+2]=rgb+25;rgba[p+3]=x<4?x*23:255;
        selection[p]=selection[p+1]=selection[p+2]=255;selection[p+3]=x>=10&&x<202&&y>8&&y<151?255:0;
      }
      return encodeTexturePng({width:w,height:h,data:rgba});
    }
    const asBlob=async url=>(await fetch(url)).blob();
    {
      const fill=new Uint8ClampedArray(w*h*4), mask=new Uint8ClampedArray(fill.length);
      let seed=927;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=4*(y*w+x);
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const shift=Math.round((seed/2**32-.5)*8+2*Math.sin(.51*x+.17*y));
        fill.set([80+shift,96+shift,124+shift,255],i);
        if(x>w/3 || y<h/2)mask.set([255,255,255,255],i);
      }
      const url=await encodeTexturePng({width:w,height:h,data:fill});
      const chosen=await asBlob(await encodeTexturePng({width:w,height:h,data:mask}));
      const repaired=await filterBackgroundTone(url,chosen,signal);
      assert(repaired.toneKind==='flat','含颗粒平涂识别为纯色');
      const out=(await raw(repaired.url)).data;let before=0,after=0,outside=0;
      for(let i=0;i<fill.length;i+=4){
        if(mask[i]){before+=(fill[i]-80)**2;after+=(out[i]-80)**2;}
        else if(fill[i]!==out[i] || fill[i+1]!==out[i+1] || fill[i+2]!==out[i+2])outside++;
      }
      assert(!outside && after<.5*before,'净化底色降低选区误差并保留选区外');
      const radial=new Uint8ClampedArray(fill.length);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=4*(y*w+x),v=Math.round(60+Math.min(60,Math.hypot(x-w*.65,y-h*.23)*.21));
        radial.set([v,v+14,v+37,255],i);
      }
      const clean=await encodeTexturePng({width:w,height:h,data:radial});
      const kept=(await raw((await filterBackgroundTone(clean,chosen,signal)).url)).data;
      assert(radial.every((value,i)=>value===kept[i]),'干净径向色阶逐像素保持');
    }
    const stripeTests=[];
    for(const [fx,fy] of [[8,0],[0,11],[7,9],[7.5,3.5],[32,0],[0,32],[32,32]]){
      const url=await input(fx,fy),mask=await asBlob(await encodeTexturePng({width:w,height:h,data:selection}));
      const smooth=await filter(url,mask,false,signal),filtered=await filter(url,mask,true,signal);
      const base=(await raw(smooth.url)).data,out=(await raw(filtered.url)).data;
      assert(filtered.stripeApplied,'检出人工周期 '+[fx,fy]);assert(!smooth.stripeApplied,'关闭条纹处理 '+[fx,fy]);
      let outside=0,alpha=0,filteredError=0,baseError=0,count=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const p=(y*w+x)*4;if(selection[p+3]===0)for(let q=0;q<4;q++){if(rgba[p+q]!==out[p+q])outside++;}
        if(rgba[p+3]!==out[p+3])alpha++;
        if(x>30&&x<142&&y>30&&y<130){const clean=85+x*.1+y*.04;filteredError+=Math.abs(out[p]-clean);baseError+=Math.abs(base[p]-clean);count++;}
      }
      assert(!outside&&!alpha,'滤纹逐字节选区外与 Alpha '+[fx,fy]);
      assert(filteredError<baseError*.66,'附加去峰有效 '+[fx,fy],JSON.stringify([filteredError/count,baseError/count]));
      stripeTests.push({fx,fy,plainMAE:baseError/count,notchedMAE:filteredError/count});
    }
    // 七像素间距的细棱叠加独立 RGB 噪声。细棱仅占右侧，左侧仍是无规则噪声。
    let random=1125;
    const normal=()=>{let sum=-6;for(let i=0;i<12;i++){random=(Math.imul(random,1664525)+1013904223)>>>0;sum+=random/2**32;}return sum;};
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=(y*w+x)*4,clean=85+x*.1+y*.04;
      for(let c=0;c<3;c++) rgba[p+c]=clean+5*normal()+(x>=110?8*Math.sin(2*Math.PI*x/7):0);
      rgba[p+3]=255;selection.fill(255,p,p+4);
    }
    const noisyLines=await encodeTexturePng({width:w,height:h,data:rgba});
    const fullMask=await asBlob(await encodeTexturePng({width:w,height:h,data:selection}));
    const plainLines=await filter(noisyLines,fullMask,false,signal), cleanedLines=await filter(noisyLines,fullMask,true,signal);
    assert(cleanedLines.stripeApplied,'独立 RGB 噪声下检出七像素间距细纹');
    const lineError=async url=>{
      const {data}=await raw(url);let total=0,count=0;
      for(let y=28;y<h-28;y++)for(let x=132;x<w-20;x++){total+=Math.abs(data[(y*w+x)*4]-(85+x*.1+y*.04));count++;}
      return total/count;
    };
    assert(await lineError(cleanedLines.url)<.68*await lineError(plainLines.url),'混合噪声中的规则细纹还原误差降低');
    const flat=await input(0,0,true),mask=await asBlob(await encodeTexturePng({width:w,height:h,data:selection}));
    assert(!(await filter(flat,mask,true,signal)).stripeApplied,'无峰渐变、单强边与随机噪声不触发条纹抑制');
    // An undamaged gradient and protected hairline should survive the automatic path exactly.
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=(y*w+x)*4,v=130+Math.round(30*x/w);
      rgba.set(x===92?[10,14,20,255]:[v,v+4,v+8,255],p);
      selection.fill(255,p,p+4);
    }
    const pristine=await encodeTexturePng({width:w,height:h,data:rgba});
    const unchanged=await filter(pristine,fullMask,true,signal);
    assert(unchanged.unchanged && !unchanged.stripeApplied,'干净渐变及发丝线自动保持原像素');
    const pristineResult=(await raw(unchanged.url)).data;
    assert(pristineResult.every((v,i)=>v===rgba[i]),'干净选区 RGBA 逐值相同');
    await input(0,0,true);
    const replacement=new Uint8ClampedArray(w*h*4);for(let p=0;p<replacement.length;p+=4)replacement.set([220,31,47,255],p);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=(y*w+x)*4;selection[p+3]=x<9?0:x<20?128:255;}
    const compositeMask=await asBlob(await encodeTexturePng({width:w,height:h,data:selection}));
    const candidate=await encodeTexturePng({width:w,height:h,data:replacement});
    const comp=await raw(await composite(flat,candidate,compositeMask,signal));
    let error=0;
    for(let p=0;p<rgba.length;p+=4){for(let c=0;c<3;c++){const expected=new Uint8ClampedArray([rgba[p+c]+(replacement[p+c]-rgba[p+c])*selection[p+3]/255])[0];if(comp.data[p+c]!==expected)error++;}if(comp.data[p+3]!==rgba[p+3])error++;}
    assert(!error,'回贴精确含隐含 RGB、低 Alpha 与半覆盖',String(error));
    const white=new Uint8ClampedArray(120*82*4).fill(255);
    const resized=await raw(await composite(flat,await encodeTexturePng({width:120,height:82,data:white}),compositeMask,signal));
    assert(resized.width===w&&resized.height===h&&resized.data[100*4]===255,'等比候选对齐原尺寸');
    const reject=async(promise,match)=>{try{await promise;return false}catch(e){return match.test(e.message);}};
    assert(await reject(composite(flat,await encodeTexturePng({width:82,height:120,data:white}),compositeMask,signal),/画幅/),'错误画幅拒绝回贴');
    assert(await reject(filter(flat,await asBlob(await encodeTexturePng({width:120,height:82,data:white})),true,signal),/尺寸/),'错误蒙版尺寸拒绝写入');
    assert(await reject(filter(flat,await asBlob(await encodeTexturePng({width:w,height:h,data:new Uint8ClampedArray(rgba.length)})),true,signal),/为空/),'空选区拒绝写入');
    const stop=new AbortController();const pending=filter(flat,compositeMask,true,stop.signal);stop.abort();
    assert(await reject(pending,/abort|取消/i),'中止请求拒绝产出');

    if(!checkReal)return {checks,stripeTests};
    const url=location.origin+'/reference.png',before=await raw(url);const time=performance.now();
    const selectionCanvas=document.createElement('canvas');selectionCanvas.width=before.width;selectionCanvas.height=before.height;
    const ctx=selectionCanvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(2270,100,720,480);
    const chosen=await new Promise(resolve=>selectionCanvas.toBlob(resolve,'image/png'));
    const actual=await filter(url,chosen,true,signal), elapsedMs=performance.now()-time;const after=await raw(actual.url);
    let changedInside=0,outside=0,alpha=0;
    for(let y=0;y<before.height;y++)for(let x=0;x<before.width;x++){
      const p=(y*before.width+x)*4,inside=x>=2270&&x<2990&&y>=100&&y<580;
      if(after.data[p+3]!==before.data[p+3])alpha++;
      for(let c=0;c<3;c++)if(after.data[p+c]!==before.data[p+c]){if(inside)changedInside++;else outside++;}
    }
    assert(!outside&&!alpha&&changedInside>100,'真实4K只改变所选山景');
    return {checks,stripeTests,real:{width:before.width,height:before.height,elapsedMs,stripeApplied:actual.stripeApplied,changedInside,outside,alpha}};
  },Boolean(process.env.MOMO_QA_TEXTURE_IMAGE));
  console.log(JSON.stringify(result,null,2));
  await fs.writeFile(path.join(evidence,'results.json'),JSON.stringify(result,null,2));
}finally{await browser?.close();await srv.close();}


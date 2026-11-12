// 复用test-thumb-main-eager的独立React/esbuild/Playwright入口；不连接Momo/Vite。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
const [sourceArg='src/ui/Thumb.tsx',outArg=process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/thumb-main-intrinsic',projectArg=process.cwd()]=process.argv.slice(2);
assert(sourceArg&&outArg,'必须指定Thumb候选和独占证据目录');
const sourcePath=resolve(sourceArg),out=resolve(outArg),project=resolve(projectArg),source=await readFile(sourcePath,'utf8');
await mkdir(out,{recursive:true});
const require=createRequire(join(project,'package.json')),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const sha=b=>createHash('sha256').update(b).digest('hex'),thumbPath=join(project,'src/ui/Thumb.tsx'),infoPath=join(project,'src/core/imageInfo.ts');
const assetsPath=join(project,'src/core/stores/assetStore.ts'),filesPath=join(project,'src/core/services/assetFiles.ts');
const entry=`
import React,{useState,useLayoutEffect} from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {Thumb,makeThumb} from ${JSON.stringify(thumbPath)};import {imageDims} from ${JSON.stringify(infoPath)};
import {useAssets} from ${JSON.stringify(assetsPath)};
const urls={portrait:'https://thumb-fixture.invalid/portrait.png',landscape:'https://thumb-fixture.invalid/landscape.png',unknown:'https://thumb-fixture.invalid/unknown.png'};
const assets=[{id:'portrait',kind:'image',path:'C:/qa/portrait.png',width:800,height:1200},{id:'landscape',kind:'image',path:'C:/qa/landscape.png',width:1600,height:800}];
useAssets.setState({loaded:true,items:assets});
function App(){const [src,setSrc]=useState(urls.portrait);window.__thumbFixture.change=(name)=>flushSync(()=>setSrc(urls[name]));useLayoutEffect(()=>{const e=document.querySelector('#main'),i=e.querySelector('img');window.__thumbFixture.frames.push({requested:src,src:i?.getAttribute('src'),height:e.getBoundingClientRect().height,naturalWidth:i?.naturalWidth});},[src]);return <><section id="main" className="mnode"><header/><div><Thumb src={src} className="img-main" res/></div></section><section id="gallery"><Thumb src={urls.portrait} className="gallery-thumb"/></section><section id="fixed" className="mnode"><header/><Thumb src={src} className="img-main" style={{height:111,objectFit:'fill'}}/></section>{[urls.portrait,urls.unknown].map((url,index)=><section key={url} id={"explicit-"+index} className="mnode"><header/><Thumb src={url} className="img-main" style={{aspectRatio:'1 / 1',objectFit:'cover'}}/></section>)}</>;}
window.__thumbFixture={urls,change:null,assets,frames:[],add(a){useAssets.setState({items:[...assets,a]});},async cache(src){return imageDims(src);}};
createRoot(document.getElementById('root')).render(<App/>);
`;
// 只控制新读取边界：真实Zustand库、登记元数据和原assetUrl语义；不载入完整业务store。
const bundled=await build({stdin:{contents:entry,resolveDir:project,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'original-thumb-controlled-assets',setup(b){b.onLoad({filter:/[\\/]src[\\/]ui[\\/]Thumb\.tsx$/},()=>({contents:source,loader:'tsx',resolveDir:join(project,'src/ui')}));b.onLoad({filter:/[\\/]src[\\/]core[\\/]stores[\\/]assetStore\.ts$/},()=>({contents:"import {create} from 'zustand';export const useAssets=create(()=>({loaded:false,items:[]}));",loader:'ts',resolveDir:project}));b.onLoad({filter:/[\\/]src[\\/]core[\\/]services[\\/]assetFiles\.ts$/},()=>({contents:"export const assetUrl=path=>path.startsWith('C:/qa/')?'https://thumb-fixture.invalid/'+path.split('/').at(-1):path;export const fetchBytes=async src=>({bytes:new Uint8Array(await (await fetch(src)).arrayBuffer()),mime:'image/gif'});",loader:'ts'}));}}]});
const {chromium}=require(process.env.MOMO_QA_PLAYWRIGHT??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1000,height:700},serviceWorkers:'block'}),page=await context.newPage();
const checks=[],errors=[],requests=[],held=[];let hold=true;
page.on('pageerror',e=>errors.push(e.message));
// 所有请求均在本地拦截；未调用route.continue，不产生网络连接。精确阻塞解码，不靠sleep碰运气。
const pngs=await page.evaluate(()=>{const image=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').fillRect(0,0,w,h);return c.toDataURL('image/png').split(',')[1];};return{portrait:image(800,1200),landscape:image(1600,800),unknown:image(400,100)};});
await context.route('**/*',async route=>{const url=route.request().url();requests.push(url);const name=/\/(portrait|landscape|unknown)\.png$/u.exec(url)?.[1];if(!url.startsWith('https://thumb-fixture.invalid/')||!name){errors.push('禁止外部请求');return route.abort();}if(hold)await new Promise(r=>held.push(r));return route.fulfill({status:200,contentType:'image/png',headers:{'cache-control':'no-store'},body:Buffer.from(pngs[name],'base64')}).catch(()=>{});});
const check=(name,passed,observation)=>checks.push({name,passed:!!passed,observation});
const metric=()=>page.locator('#main').evaluate(e=>{const img=e.querySelector('img'),r=e.getBoundingClientRect();return{height:r.height,width:r.width,complete:img?.complete,naturalWidth:img?.naturalWidth,naturalHeight:img?.naturalHeight,src:img?.getAttribute('src'),aspectRatio:img?.style.aspectRatio,imageHeight:img?.getBoundingClientRect().height,loading:img?.loading};});
try{
 await page.setContent('<!doctype html><style>.mnode{width:404px}.mnode header{height:27px}.mnode .img-main{display:block;width:100%}.thumb-wrap{position:relative;display:block}.res-badge{position:absolute;right:0;bottom:0}.thumb-ph{min-height:60px}</style><div id="root"></div>');
 await page.addScriptTag({content:bundled.outputFiles[0].text});await page.waitForSelector('#main img',{state:'attached'});
 const cold=await metric();check('冷挂载图片尚未解码，首帧已按图库真实800×1200保留633px节点高度',cold.naturalWidth===0&&!cold.complete&&Math.abs(cold.height-(27+404*1200/800))<.01,cold);
 await page.evaluate(()=>window.__thumbFixture.change('landscape'));const switched=await metric(),firstCommit=await page.evaluate(()=>window.__thumbFixture.frames.find(f=>f.requested.endsWith('/landscape.png')));check('换src首个layout提交且新图仍阻塞时使用其1600×800比例与URL，不沿用旧图',switched.naturalWidth===0&&switched.src.endsWith('/landscape.png')&&Math.abs(switched.height-(27+404*800/1600))<.01&&firstCommit?.src.endsWith('/landscape.png')&&Math.abs(firstCommit.height-switched.height)<.01,{...switched,firstCommit});
 const fixed=await page.locator('#fixed img').evaluate(e=>({height:e.getBoundingClientRect().height,objectFit:e.style.objectFit}));check('原调用方明确固定height/objectFit保持',fixed.height===111&&fixed.objectFit==='fill',fixed);
 const explicit=await page.locator('[id^=explicit-]').evaluateAll(nodes=>nodes.map(node=>{const img=node.querySelector('img');return{height:node.getBoundingClientRect().height,imageHeight:img.getBoundingClientRect().height,aspectRatio:img.style.aspectRatio,objectFit:img.style.objectFit,naturalWidth:img.naturalWidth};}));check('当前调用方显式1/1及cover在已登记和未知src解码前均保持',explicit.length===2&&explicit.every(e=>e.naturalWidth===0&&e.aspectRatio==='1 / 1'&&e.objectFit==='cover'&&e.height===431&&e.imageHeight===404),explicit);
 const gallery=await page.locator('#gallery img').evaluate(e=>({loading:e.loading,aspectRatio:e.style.aspectRatio,width:e.getAttribute('width'),height:e.getAttribute('height')}));check('普通gallery继续lazy，不注入主图尺寸',gallery.loading==='lazy'&&!gallery.aspectRatio&&gallery.width===null&&gallery.height===null,gallery);
 await page.evaluate(()=>window.__thumbFixture.change('unknown'));const unknown=await metric();check('未登记的新src不借上一src比例或模型尺寸',unknown.src.endsWith('/unknown.png')&&!unknown.aspectRatio,unknown);
 await page.evaluate(()=>window.__thumbFixture.change('portrait'));hold=false;for(const release of held.splice(0))release();
 await page.waitForFunction(()=>{const i=document.querySelector('#main img');return i?.complete&&i.naturalWidth===800;});const ready=await metric();check('实际解码后与加载前保持同一真实比例，eager主图仍正常完成',ready.complete&&ready.loading==='eager'&&ready.naturalWidth===800&&ready.naturalHeight===1200&&Math.abs(ready.height-cold.height)<.01,ready);
 check('夹具未调用业务写入/原生/模型，全部请求本地拦截且无页面异常',errors.length===0,{errors,locallyInterceptedRequests:requests.length,outboundConnections:0});
}catch(e){errors.push(e.stack??String(e));}
finally{hold=false;for(const release of held.splice(0))release();const result={schemaVersion:1,status:checks.length&&checks.every(c=>c.passed)&&!errors.length?'PASS_ISOLATED_REAL_THUMB_INTRINSIC':'FAIL_ISOLATED_REAL_THUMB_INTRINSIC',sourcePath,sourceSHA256:sha(await readFile(sourcePath)),imageInfoSHA256:sha(await readFile(infoPath)),browser:await browser.version(),checks,errors,businessWrites:0,newModelCalls:0,outboundConnections:0};await writeFile(join(out,'result.json'),JSON.stringify(result,null,2)+'\n');await context.close();await browser.close();console.log(JSON.stringify({status:result.status,pass:checks.filter(c=>c.passed).length,fail:checks.filter(c=>!c.passed).length,errors:errors.length}));process.exitCode=result.status.startsWith('PASS')?0:1;}

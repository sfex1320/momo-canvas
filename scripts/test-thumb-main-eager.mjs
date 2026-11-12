import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';

// 仅独立浏览器夹具；不连接 Momo/Vite，不读取用户素材，不允许网络请求。
// node SCRIPT THUMB_SOURCE OUT_DIR [PROJECT_ROOT] [--typecheck]
const [sourceArg = 'src/ui/Thumb.tsx', outArg = process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/thumb-main-eager', projectArg = process.cwd()] = process.argv.slice(2);
assert(sourceArg && outArg, '必须指定 Thumb 源及独占证据目录');
const sourcePath = resolve(sourceArg), out = resolve(outArg), project = resolve(projectArg);
await mkdir(out, { recursive: true });
const require = createRequire(join(project, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const source = await readFile(sourcePath, 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex');
const sourceSHA256 = sha(await readFile(sourcePath));
const thumbPath = join(project, 'src/ui/Thumb.tsx');
const imageInfoPath = join(project, 'src/core/imageInfo.ts');

if (process.argv.includes('--typecheck')) {
  // 与原 tsc --noEmit 同一 tsconfig/编译器，仅把待审 Thumb 原字节覆入编译 host。
  const ts = require('typescript');
  const configPath = join(project, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert(!config.error, '原 tsconfig 必须可读');
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, project);
  const host = ts.createCompilerHost(parsed.options);
  const originalRead = host.readFile.bind(host);
  host.readFile = p => resolve(p).toLowerCase() === resolve(thumbPath).toLowerCase() ? source : originalRead(p);
  const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true }, host);
  const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
  const result = { mode: 'tsc-noEmit-candidate-overlay', sourcePath, sourceSHA256, project, typescript: ts.version, diagnostics: diagnostics.map(d => ({ file: d.file?.fileName, start: d.start, code: d.code, message: ts.flattenDiagnosticMessageText(d.messageText, '\n') })) };
  await writeFile(join(out, 'typecheck.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ mode: result.mode, diagnostics: diagnostics.length, sourceSHA256 }));
  process.exit(diagnostics.length ? 1 : 0);
}

const entry = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Thumb,makeThumb} from ${JSON.stringify(thumbPath)};
import {useImageDims} from ${JSON.stringify(imageInfoPath)};
const originalBitmap=window.createImageBitmap.bind(window);
let bitmapCalls=0, hold=false, releaseOld;
window.createImageBitmap=async(...args)=>{
  bitmapCalls++;
  const bitmap=await originalBitmap(...args);
  if(hold && args[1]?.resizeWidth && bitmap.width===512 && bitmap.height===320){
    window.__thumbFixture.held=true;
    await new Promise(resolve=>{releaseOld=resolve;});
  }
  return bitmap;
};
function image(w,h,seed){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const context=c.getContext('2d'),d=context.createImageData(w,h);
  let n=seed;for(let i=0;i<d.data.length;i+=4){n=(Math.imul(n,1664525)+1013904223)>>>0;d.data[i]=n&255;d.data[i+1]=(n>>>8)&255;d.data[i+2]=(n>>>16)&255;d.data[i+3]=255;}
  context.putImageData(d,0,0);return c.toDataURL('image/png');
}
const src=image(1536,1024,9),oldSource=image(1600,1000,31),newSource=image(900,1200,73);
const classCases=[['main','img-main'],['multi','other\\timg-main\\nactive'],['gallery','gallery-thumb'],['suffix','img-main-preview'],['prefix','prefix-img-main'],['none',undefined]];
function App(){
  const dims=useImageDims(src),[race,setRace]=useState(null);
  window.__thumbFixture.change=src=>flushSync(()=>setRace(src));
  return <><output id="dims">{dims ? dims.w+'x'+dims.h : ''}</output>{classCases.map(([id,className],i)=><section key={id} id={id} className="mnode" style={{left:-20000-i*1000,top:0}}><header/><div className="mnode-body"><Thumb src={src} className={className} res/></div></section>)}<section id="race" className="mnode" style={{left:20,top:100}}>{race&&<Thumb src={race} className="img-main"/>}</section></>;
}
window.__thumbFixture={held:false,change:null,startOld(){hold=true;this.change(oldSource);},startNew(){this.change(newSource);},release(){hold=false;releaseOld();},async cache(){const before=bitmapCalls;const a=await makeThumb(src),b=await makeThumb(src);return {same:a===b,extraBitmapCalls:bitmapCalls-before};}};
createRoot(document.getElementById('root')).render(<App/>);
`;
const bundled = await build({ stdin: { contents: entry, resolveDir: project, loader: 'tsx' }, write: false, bundle: true, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'candidate-thumb', setup(b) { b.onLoad({ filter: /[\\/]src[\\/]ui[\\/]Thumb\.tsx$/ }, () => ({ contents: source, loader: 'tsx', resolveDir: join(project, 'src/ui') })); b.onLoad({filter:/[\\/]src[\\/]core[\\/]stores[\\/]assetStore\.ts$/},()=>({contents:"import {create} from 'zustand';export const useAssets=create(()=>({loaded:false,items:[]}));",loader:'ts',resolveDir:project})); b.onLoad({filter:/[\\/]src[\\/]core[\\/]services[\\/]assetFiles\.ts$/},()=>({contents:'export const assetUrl=path=>path;export const fetchBytes=async src=>({bytes:new Uint8Array(await (await fetch(src)).arrayBuffer()),mime:"image/gif"});',loader:'ts'})); } }] });
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block' });
const page = await context.newPage(), errors = [], network = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
await context.route('**/*', route => { network.push(route.request().url().split(':')[0]); return route.abort(); });
const check = (name, passed, observation) => checks.push({ name, passed: Boolean(passed), observation });
const metrics = selector => page.locator(selector).evaluate(e => { const img=e.querySelector('img'),r=e.getBoundingClientRect(); return { width:r.width,height:r.height,left:r.left,loading:img?.loading,complete:img?.complete,naturalWidth:img?.naturalWidth,naturalHeight:img?.naturalHeight,imageWidth:img?.getBoundingClientRect().width,imageHeight:img?.getBoundingClientRect().height }; });
try {
  await page.setContent('<!doctype html><meta charset="utf-8"><style>.mnode{position:absolute;width:404px}.mnode header{height:27px}.mnode .img-main{display:block;width:100%}.thumb-wrap{display:block;position:relative}.res-badge{position:absolute;right:0;bottom:0}</style><div id="root"></div>');
  await page.addScriptTag({ content: bundled.outputFiles[0].text });
  await page.waitForFunction(() => document.querySelector('#dims')?.textContent === '1536x1024' && document.querySelectorAll('section img').length === 6);
  // 冷启后不滚动/聚焦离屏节点：给真实 eager 解码留出有界时间，旧 lazy 不会因此进入视口。
  await page.waitForFunction(() => [...document.querySelectorAll('#main img,#multi img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 3000 }).catch(() => {});
  const observed = {};
  for (const id of ['main', 'multi', 'gallery', 'suffix', 'prefix', 'none']) observed[id] = await metrics('#'+id);
  check('离屏主图无需滚入视口即完成且404宽节点不坍缩', observed.main.loading === 'eager' && observed.main.complete && observed.main.naturalWidth === 512 && Math.abs(observed.main.width-404)<0.01 && Math.abs(observed.main.height-(27+404*341/512))<0.1, observed.main);
  check('多个class及tab/newline中的完整img-main token同样加载', observed.multi.loading === 'eager' && observed.multi.complete && observed.multi.imageHeight > 200, observed.multi);
  check('gallery/相似token/无class继续lazy', ['gallery','suffix','prefix','none'].every(id => observed[id].loading === 'lazy'), Object.fromEntries(['gallery','suffix','prefix','none'].map(id=>[id,observed[id].loading])));
  const cache = await page.evaluate(() => window.__thumbFixture.cache());
  check('原makeThumb降采样和缓存复用保持', cache.same && cache.extraBitmapCalls === 0 && observed.main.naturalHeight <= 341, cache);
  await page.evaluate(() => window.__thumbFixture.startOld());
  await page.waitForFunction(() => window.__thumbFixture.held);
  await page.evaluate(() => window.__thumbFixture.startNew());
  await page.waitForFunction(() => {const i=document.querySelector('#race img');return i?.complete&&i.naturalWidth===384&&i.naturalHeight===512;}, null, { timeout: 3000 }).catch(() => {});
  const beforeLate = await page.locator('#race img').getAttribute('src');
  await page.evaluate(() => window.__thumbFixture.release());
  await page.waitForTimeout(100);
  const afterLate = await page.locator('#race img').getAttribute('src'), race = await metrics('#race');
  check('src切换后旧makeThumb迟到结果不能覆盖新图', beforeLate === afterLate && race.complete && race.naturalWidth === 384 && race.naturalHeight === 512, { sameBeforeAfterLate: beforeLate === afterLate, ...race });
  check('夹具未滚动/聚焦节点，0网络/0页面异常', await page.evaluate(() => scrollX === 0 && scrollY === 0 && document.activeElement === document.body) && network.length === 0 && errors.length === 0, { network, errors });
} catch (e) { errors.push(e.stack ?? String(e)); }
finally {
  const result = { schemaVersion: 1, status: checks.every(c=>c.passed)&&errors.length===0 ? 'PASS_ISOLATED_REAL_THUMB_OFFSCREEN' : 'FAIL_ISOLATED_REAL_THUMB_OFFSCREEN', sourcePath, sourceSHA256, imageInfoSHA256: sha(await readFile(imageInfoPath)), browser: await browser.version(), checks, errors, businessWrites:0,newModelCalls:0,networkRequests:network.length };
  await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2));
  await context.close(); await browser.close();
  console.log(JSON.stringify({ status: result.status, passed: checks.filter(c=>c.passed).length, failed: checks.filter(c=>!c.passed).length, errors:errors.length, sourceSHA256 }));
  process.exitCode = result.status.startsWith('PASS') ? 0 : 1;
}

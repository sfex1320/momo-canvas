/** 真管线栅格异常 → 原结果候选 → 真控件三主题提示，不启动 MOMO。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-optfix','fallback-ui'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-structure-optimize-fallback-ui"),port=Number(process.env.MOMO_QA_PORT??1477);
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;
await fs.writeFile(path.join(cache,'index.html'),'<meta charset="utf-8"><div id="root"></div><script type="module" src="./harness.tsx"></script>');
await fs.writeFile(path.join(cache,'harness.tsx'),`
import React from 'react';import {createRoot} from 'react-dom/client';import {VectorStructureOptimization} from '/src/modules/canvas/VectorStructuredControls';
import {structuredRedraw} from '/src/core/vectorRebuild/structured/pipeline';import {compactStructuredResult,validateStructured} from '/src/core/vectorRebuild/structuredCandidate';import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/canvas/canvas.css';import '/src/modules/canvas/vectorRebuild.css';
const width=96,height=64,rgba=new Uint8ClampedArray(width*height*4);for(let y=10;y<54;y++)for(let x=15;x<81;x++)rgba.set([20,100,210,255],(y*width+x)*4);
const input={width,height,rgba,options:{tolerance:1}},backend=createOffscreenRasterBackend(),before=await structuredRedraw({...input,options:{structureOptimize:'off'}},backend);let calls=0;
const after=await structuredRedraw(input,{...backend,async renderToPixels(...args){if(++calls===2)throw Error('测试优化栅格失败');return backend.renderToPixels(...args);}});
const value=validateStructured(JSON.parse(JSON.stringify(compactStructuredResult(after,1))));window.result={svgEqual:before.svg===after.svg,metricsEqual:JSON.stringify(before.metrics)===JSON.stringify(after.metrics),failure:value.optimization.failure};
createRoot(document.getElementById('root')).render(<main className="vr-quality" style={{padding:32,width:600}}><h3>结构化重绘完成</h3><VectorStructureOptimization value={value} disabled={false} onSwitch={()=>{throw Error('失败记录不得切换');}}/><div data-vr-retained-result dangerouslySetInnerHTML={{__html:after.svg}}/></main>);
`);
const server=await createServer({configFile:false,root,plugins:[react()],cacheDir:path.join(cache,'vite-cache'),server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},optimizeDeps:{entries:[path.join(cache,'index.html')]}});
const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');let browser;
try{await server.listen();browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.join(cache,'chrome-cache')]});const page=await browser.newPage({viewport:{width:700,height:300}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+port+'/'+path.relative(root,path.join(cache,'index.html')).replaceAll('\\','/'), { timeout: 120000 });await page.waitForSelector('[data-vr-optimization-failure]');
 const result=await page.evaluate(()=>window.result);assert.equal(result.svgEqual,true);assert.equal(result.metricsEqual,true);assert.match(result.failure,/栅格失败/);
 assert.equal(await page.locator('[data-vr-optimization-failure]').innerText(),'结构优化未生效，已保留原结果');assert.equal(await page.getByRole('button').count(),0);assert.equal(await page.locator('[data-vr-retained-result] svg').count(),1);
 result.themes=[];for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);const hint=await page.locator('[data-vr-optimization-failure]').evaluate(e=>({color:getComputedStyle(e).color,fontSize:getComputedStyle(e).fontSize,graySmall:e.classList.contains('vr-hint')}));assert.ok(hint.graySmall);assert.ok(parseFloat(hint.fontSize)<=12,'使用既有小字字号');result.themes.push({theme,...hint});await page.screenshot({path:path.join(out,'fallback-'+theme+'.png')});}
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(out,'fallback-ui-results.json'),JSON.stringify({...result,errors},null,2));console.log(JSON.stringify(result));
}finally{await browser?.close();await server.close();}

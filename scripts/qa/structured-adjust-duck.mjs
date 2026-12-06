/** 原尺寸 2880² 小黄鸭的取消恢复实测；复用既有 Vite，不启动桌面软件。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]='G:/Project/momo智能画布/work/build-cache/tmp';
const browser=await chromium.launch({headless:true}),page=await browser.newPage();
try{
 await page.goto('http://[::1]:1430/scripts/qa/structured-adjust.html', { timeout: 120000 });await page.waitForFunction(()=>window.structuredAdjustReady,null,{timeout:180000});
 console.log('开始真实 2880² 取消恢复实测');
 const result=await page.evaluate(()=>window.structuredAdjustQA.benchmark('/work/build-cache/vector-samples/duck-2880.png'));
 await fs.writeFile('docs/qa/structured-adjust-20261102/duck-2880-benchmark.json',JSON.stringify(result,null,2));
 assert.ok(result.canceled);assert.ok(result.stopMs<1000);assert.equal(result.recoverCalls,0);assert.equal(result.width,2880);assert.ok(!result.stages.some(p=>['主色','部件','笔触','层序'].includes(p.stage)));
 console.log('PASS',JSON.stringify({...result,stages:`${result.stages.length} 次进度，未重跑前置阶段`}));
}finally{await browser.close();}

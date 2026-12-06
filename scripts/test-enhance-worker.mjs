/** U7：直接运行前端构建产物中的预检 Worker，防止开发服务器掩盖打包依赖问题。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/enhance-worker'),dist=path.resolve(process.env.MOMO_QA_DIST??'work/build-cache/p15-u7/dist');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
process.env.MOMO_QA_CACHE=cache;await fs.mkdir(cache,{recursive:true});
const {backend}=await import('./vector-structured-test-utils.mjs'),require=createRequire(import.meta.url);
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const files=await fs.readdir(path.join(dist,'assets')).catch(async error=>{if(error.code!=='ENOENT')throw error;const message='缺少生产构建产物：'+path.join(dist,'assets')+'；请在主仓完成前端生产构建，并用 MOMO_QA_DIST 指向该 dist。本项未执行 Worker 验收，按失败退出（1），不自动构建。';const evidence=process.env.MOMO_QA_EVIDENCE??cache;await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'worker-summary.json'),JSON.stringify({exitCode:1,status:'missing-artifact',required:dist,message},null,2));throw Error(message);}),entry=files.find(n=>/^enhanceEstimate-.*\.js$/.test(n));
assert.ok(entry,'构建必须生成单独的预检 Worker 产物');
const port=Number(process.env.MOMO_QA_PORT??1640),requests=[],errors=[];let server,browser;
try{
 server=createServer(async(req,res)=>{try{
  requests.push(req.url);if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><title>预检 Worker 产物验收</title>');return;}
  if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
  const file=path.resolve(dist,'.'+new URL(req.url,'http://127.0.0.1').pathname);
  assert.ok(file.startsWith(dist+path.sep),'只读本工作区构建产物');
  const bytes=await fs.readFile(file);res.writeHead(200,{'Content-Type':'text/javascript'});res.end(bytes);
 }catch(e){errors.push(String(e));res.writeHead(500);res.end('构建文件读取失败');}});
 await new Promise((r,j)=>{server.once('error',j);server.listen(port,'127.0.0.1',r);});
 browser=await chromium.launch({headless:true});const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${port}/`, { timeout: 120000 });
 const source=await backend.decode(await fs.readFile('work/build-cache/p14/upscale-fixtures/06-skydive.png'));
 const result=await page.evaluate(async({entry,width,height,rgba})=>{
  const worker=new Worker('/assets/'+entry,{type:'module',name:'momo-vector-precheck'});
  try{return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('构建 Worker 超过30秒没有返回')),30_000);worker.onmessage=e=>{clearTimeout(timer);e.data.error?reject(Error(e.data.error)):resolve(e.data.result);};worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};worker.postMessage({source:{width,height,rgba:new Uint8ClampedArray(rgba)},limits:{longEdge:384,minLongEdge:128,labMse:12,maeRGB:12,stableRatio:.5}});});}
  finally{worker.terminate();}
 },{entry,width:source.width,height:source.height,rgba:Array.from(source.rgba)});
 assert.equal(result.rejected,true,'打包后的实际 Worker 必须拦下跳伞照片');assert.ok(result.elapsedMs<30_000);
 assert.ok(!requests.some(u=>/\/index-.*\.js/.test(u)),'Worker 不得加载带应用初始化副作用的主入口');assert.deepEqual(errors,[]);
 await fs.mkdir(process.env.MOMO_QA_EVIDENCE??cache,{recursive:true});await fs.writeFile(path.join(process.env.MOMO_QA_EVIDENCE??cache,'worker-summary.json'),JSON.stringify({exitCode:0,entry,result,requests,errors,root},null,2));console.log('通过：构建预检 Worker 独立运行并在30秒内拒绝跳伞照片');
}finally{await browser?.close();await new Promise(r=>server?.close(r)??r());}

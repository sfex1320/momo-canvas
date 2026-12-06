import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({stdin:{contents:"export * from './src/core/agentRuntime/derivedCapabilities/imageEdit';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);
const {imageEditCapability:c,resolveAgentImageGeometry:resolveGeometry}=m.exports;
let checks=0;
for(const data of [{operation:'crop',rect:{x:.25,y:.25,w:.5,h:.5}},{operation:'crop',aspect:'16:9',anchor:'center'},{operation:'resize',width:200,height:100},{operation:'resize',longEdge:1000},{operation:'gridSplit',rows:3,cols:2},{operation:'gridSplit',xs:[.25,.6],ys:[.5]}]){assert.doesNotThrow(()=>c.validate(data));checks++;}
for(const data of [{operation:'crop'},{operation:'__proto__'},{operation:'constructor'},{operation:'crop',rect:{x:.8,y:0,w:.4,h:1}},{operation:'crop',rect:{x:0,y:0,w:1,h:1},aspect:'1:1'},{operation:'crop',aspect:'0:1'},{operation:'crop',aspect:'16:9',anchor:'random'},{operation:'resize',width:100},{operation:'resize',width:100,height:100,longEdge:100},{operation:'resize',width:8193,height:100},{operation:'resize',longEdge:NaN},{operation:'gridSplit',rows:7,cols:1},{operation:'gridSplit',rows:2,cols:2,xs:[]},{operation:'gridSplit',xs:[.6,.3],ys:[]},{operation:'gridSplit',xs:[0],ys:[]},{operation:'gridSplit',xs:[.5,.5],ys:[]},{operation:'gridSplit',xs:[.1,.2,.3,.4,.5,.6],ys:[]},{operation:'crop',rect:{x:0,y:0,w:1,h:1},result:'spoof'}]){assert.throws(()=>c.validate(data));checks++;}
assert.deepEqual(resolveGeometry({operation:'crop',aspect:'16:9',anchor:'center'},{w:320,h:240}).cells,[{x:0,y:30,w:320,h:180}]);checks++;
assert.deepEqual(resolveGeometry({operation:'crop',aspect:'1:1',anchor:'bottom-right'},{w:320,h:240}).cells,[{x:80,y:0,w:240,h:240}]);checks++;
assert.deepEqual(resolveGeometry({operation:'resize',longEdge:1000},{w:320,h:240}).cells,[{x:0,y:0,w:1000,h:750}]);checks++;
assert.deepEqual(resolveGeometry({operation:'gridSplit',rows:2,cols:3},{w:101,h:55}).cells.map(v=>[v.x,v.y,v.w,v.h]),[[0,0,34,28],[34,0,33,28],[67,0,34,28],[0,28,34,27],[34,28,33,27],[67,28,34,27]]);checks++;
assert.throws(()=>resolveGeometry({operation:'resize',longEdge:8192},{w:100000,h:1}),/安全|16/);checks++;
assert.throws(()=>resolveGeometry({operation:'crop',rect:{x:0,y:0,w:.01,h:.01}},{w:100,h:100}),/8|像素/);checks++;
assert.throws(()=>resolveGeometry({operation:'gridSplit',xs:[.001,.002],ys:[]},{w:100,h:100}),/切|像素/);checks++;
const variants=c.schemaVariants(),legacyVariants=variants.filter(s=>['crop','resize','gridSplit','cutout','hybrid'].includes(s.properties.operation.const));
// 旧九种、人工mark一种、付费六种分别核对，避免以总数掩盖分支遗漏。
assert.equal(legacyVariants.length,9);checks++;
assert.deepEqual(Object.fromEntries(['crop','resize','gridSplit','cutout','hybrid'].map(operation=>[operation,legacyVariants.filter(s=>s.properties.operation.const===operation).length])),{crop:2,resize:2,gridSplit:2,cutout:1,hybrid:2});checks++;
assert.deepEqual(variants.filter(v=>v.properties.operation.const==='mark'),[{required:['operation'],properties:{operation:{const:'mark'}}}]);checks++;
assert.throws(()=>c.validate({operation:'mark',strokes:[]}));checks++;
const paidVariants=variants.filter(s=>['outpaint','inpaint','textEdit'].includes(s.properties.operation.const));
assert.equal(paidVariants.length,6);checks++;
for(const operation of ['outpaint','inpaint','textEdit']){assert.equal(paidVariants.filter(s=>s.properties.operation.const===operation).length,2);checks++;}
// 新增免费本地配字分支；旧16种仍由上面的逐类断言保护。
const captionVariants=variants.filter(v=>v.properties.operation.const==='caption');assert.equal(captionVariants.length,1);assert.deepEqual(captionVariants[0].required,['operation','text']);checks+=2;
assert.equal(variants.length,17);checks++;
for(const schema of c.schemaVariants()){assert(schema.required.includes('operation'));assert.equal(typeof schema.properties.operation.const,'string');assert(!('width' in schema.properties&&'longEdge' in schema.properties));checks++;}
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p19-derived/geometry-evidence'),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p19-derived/geometry');await fs.mkdir(out,{recursive:true});await fs.mkdir(cache,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const port=Number(process.env.MOMO_QA_PORT??2040);assert(Number.isInteger(port)&&port>=1024&&port<=65535&&(port<1761||port>1860),'QA端口无效或属于系统保留段');
const origin='http://127.0.0.1:'+port,server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:['scripts/qa/p19-derived-geometry.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},esbuild:{jsx:'automatic'}});
let browser;const errors=[],requests=[];
try{await server.listen();browser=await chromium.launch({headless:true,args:['--explicitly-allowed-ports='+port],executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});const page=await browser.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin&&!['data:','blob:'].includes(u.protocol)){requests.push(u.origin);return route.abort();}return route.continue();});await page.goto(origin+'/scripts/qa/p19-derived-geometry.html', { timeout: 120000 });await page.waitForFunction(()=>window.geometryQA?.done,{timeout:45000});const result=await page.evaluate(()=>window.geometryQA);assert.equal(result.error,undefined,result.error);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);checks+=result.checks;await fs.writeFile(path.join(out,'geometry-summary.json'),JSON.stringify({checks,browser:result,errors,externalRequests:requests,exitCode:0},null,2));console.log(`PASS ${checks} geometry schema/limits/real-pixel/executor/check-gate assertions`);}finally{await browser?.close();await server.close();}

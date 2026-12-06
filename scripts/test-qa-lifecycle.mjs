/** 路由失败必须经过 finally；聚合结束必须保留失败码并清掉自己的子进程。 */
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/ux-p/lifecycle-test');await mkdir(dir,{recursive:true});
const helper=pathToFileURL(resolve('scripts/qa/test-lifecycle.mjs')).href,baseline=process.env.UXP_LIFECYCLE_BASELINE==='1';
const runtime=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
async function run(name,source,env={}){
 const file=join(dir,name+'.mjs');await writeFile(file,source);const start=Date.now();let output='';const child=spawn(process.execPath,[file],{env:{...process.env,...env},windowsHide:true,stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);let timedOut=false;
 let force;
 const timer=setTimeout(()=>{timedOut=true;if(child._handle&&child.exitCode===null&&child.signalCode===null){if(process.platform==='win32')spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:4000});else child.kill();}else console.error('测试主进程已退出，不能凭旧 PID 清理继承管道的后代');force=setTimeout(()=>process.exit(1),2000);},12000);const code=await new Promise(done=>child.once('close',done));clearTimeout(timer);clearTimeout(force);
 await writeFile(join(dir,name+'.log'),output);assert.equal(timedOut,false,name+' 不应挂起');return {code,output,ms:Date.now()-start};
}
const route=await run('route-failure',`
 import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {createServer} from 'node:http';
 ${baseline?'':`import {guardPageRoutes,installBrowserCleanup} from ${JSON.stringify(helper)};`}
 const {chromium}=createRequire(import.meta.url)(${JSON.stringify(join(runtime,'playwright'))});
 const server=createServer((req,res)=>res.end('source'));await new Promise(r=>server.listen(${Number(process.env.MOMO_QA_PORT??2655)},'127.0.0.1',r));
 const browser=await chromium.launch({headless:true}),page=await browser.newPage();
 ${baseline?'':`installBrowserCleanup({browser:()=>browser,server:()=>server.closeAllConnections()});guardPageRoutes(page);`}
 await page.route('**/*',async route=>{const response=await route.fetch();assert.match(await response.text(),/required-marker/);await route.fulfill({response});});
 try{await page.goto('http://127.0.0.1:${Number(process.env.MOMO_QA_PORT??2655)}/');}catch(e){console.error(e.message);process.exitCode=1;}finally{console.log('FINALLY');await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));console.log('BROWSER_CLOSED');}
 `);
assert.equal(route.code,1);assert.match(route.output,/FINALLY/);assert.match(route.output,/BROWSER_CLOSED/);assert.match(route.output,/required-marker/);console.log('通过：路由原断言失败仍执行 finally 并以 1 退出 '+route.ms+'ms');
if(baseline)process.exit(0);
for(const kind of ['unhandledRejection','uncaughtException']){
 const result=await run(kind,`import {installBrowserCleanup} from ${JSON.stringify(helper)};installBrowserCleanup({browser:()=>({close:async()=>console.log('FATAL_BROWSER_CLOSED')}),server:()=>({close:async()=>console.log('FATAL_SERVER_CLOSED')})});${kind==='unhandledRejection'?"Promise.reject(Error('fatal-rejection'));":"setImmediate(()=>{throw Error('fatal-exception');});"}setInterval(()=>{},1000);`);
 assert.equal(result.code,1);assert.match(result.output,/FATAL_BROWSER_CLOSED/);assert.match(result.output,/FATAL_SERVER_CLOSED/);console.log('通过：'+kind+' 关闭资源后失败退出');
}
const shortGrace={MOMO_QA_SUITE_EXIT_GRACE_MS:'300'};
for(const summaryCode of [0,1,2]){
 const leak=await run('suite-leak-'+summaryCode,`import {installSuiteLifecycle,finishSuite} from ${JSON.stringify(helper)};installSuiteLifecycle();setInterval(()=>{},1000);console.log('LAST_STEP_EXIT=${summaryCode}');await finishSuite(${summaryCode});`,shortGrace);
 assert.equal(leak.code,summaryCode||1);
 assert.match(leak.output,/聚合套件已完成但 300 ms 后仍有活动资源，按失败处理（退出码 1）/);
 const diagnostic=leak.output.split(/\r?\n/).find(line=>line.startsWith('聚合套件已完成，仍有活动资源：'));
 assert.ok(diagnostic,'应输出完整诊断');const details=JSON.parse(diagnostic.slice(diagnostic.indexOf('：')+1));
 assert.ok(leak.output.indexOf('按失败处理')<leak.output.indexOf(diagnostic),'失败说明应在诊断前');
 assert.ok(details.resources.includes('Timeout'));assert.ok(Array.isArray(details.handles));assert.ok(Array.isArray(details.children));assert.ok(details.processRecords.some(record=>record.event==='start'));
 console.log('通过：汇总码 '+summaryCode+' 且有残留，退出码 '+leak.code+'，已列出资源、句柄、子进程和进程记录 '+leak.ms+'ms');
}
const clean=await run('suite-clean',`import {installSuiteLifecycle,finishSuite} from ${JSON.stringify(helper)};installSuiteLifecycle();console.log('LAST_STEP_EXIT=0');await finishSuite(0);`,shortGrace);
assert.equal(clean.code,0);assert.doesNotMatch(clean.output,/按失败处理/);console.log('通过：无残留自然退出，退出码 '+clean.code+' '+clean.ms+'ms');
const invalidGraceValues=['0','-1','1.5','invalid',''];
const invalidGraceResults=await Promise.all(invalidGraceValues.map((value,index)=>run('suite-invalid-grace-'+index,`import {finishSuite} from ${JSON.stringify(helper)};setTimeout(()=>console.log('短暂收尾完成'),900);await finishSuite(0);`,{MOMO_QA_SUITE_EXIT_GRACE_MS:value})));
for(const result of invalidGraceResults){assert.equal(result.code,0);assert.match(result.output,/短暂收尾完成/);assert.doesNotMatch(result.output,/按失败处理|仍有活动资源/);}
console.log('通过：非正整数宽限回退默认值，短暂收尾不会误判');
const longGrace=await run('suite-long-grace',`import {finishSuite} from ${JSON.stringify(helper)};setTimeout(()=>console.log('短暂收尾完成'),100);await finishSuite(0);`,{MOMO_QA_SUITE_EXIT_GRACE_MS:'2147483648'});
assert.equal(longGrace.code,0);assert.match(longGrace.output,/短暂收尾完成/);assert.doesNotMatch(longGrace.output,/按失败处理|TimeoutOverflowWarning/);console.log('通过：超出单次计时器范围的正整数不会提前误判');
const descendantFile=join(dir,'descendant-pid.txt');
const tree=await run('process-tree',`import {spawn} from 'node:child_process';import {writeFileSync} from 'node:fs';import {finishSuite} from ${JSON.stringify(helper)};
 const child=spawn(process.execPath,['--input-type=module','-e',${JSON.stringify("import {spawn} from 'node:child_process';import {writeFileSync} from 'node:fs';const p=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});writeFileSync("+JSON.stringify(descendantFile)+",String(p.pid));setTimeout(()=>process.exit(1),150);")}],{stdio:['ignore','pipe','pipe']});
 const code=await new Promise(done=>child.once('close',done));console.log('CHILD_CLOSE='+code);await finishSuite(code);`);
assert.equal(tree.code,1);assert.match(tree.output,/CHILD_CLOSE=1/);const descendantPid=Number(await readFile(descendantFile,'utf8'));assert.throws(()=>process.kill(descendantPid,0));console.log('通过：失败子项的继承管道后代已退出，不阻塞 close');

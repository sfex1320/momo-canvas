import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P10d2：按组件调用点及组/上游功能发现现有回归；只启动隔离浏览器服务。 */
import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {createServer} from './qa/test-lifecycle.mjs';
const root=process.cwd(),out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/canvas-subscriptions'),temp=process.env.TEMP,port=Number(process.env.MOMO_QA_PORT??1430);
const baseline=process.argv.includes('--baseline-failures'),retry=process.argv.includes('--retry-failures'),extraUI=process.argv.includes('--extra-ui'),resultFile=join(out,baseline?'regressions-baseline.json':'regressions.json');
const match=process.argv.find(a=>a.startsWith('--match='))?.slice(8);
if(!/^G:[/\\]/i.test(temp??''))throw Error('TEMP 必须位于 G 盘');
const components=/PromptNode|MultiAngleNode|RelightNode|SceneCompositeNode|DirectorNode|GroupNode|CanvasInputReview|PosterRebuildPanel|AssetLibrary|AtTextArea|RunningNodes|CanvasSearch|SegmentWriter|CanvasPlanCards|AgentRunFeed/;
const functionality=/groupSelected|fitGroupToMembers|relayoutGroup|reflowStoryboardGroup|createStoryboardGroup|stitchStoryboardGroup/;
const names=/^test-(scene-|angle-light|run-window|generation-controls|node-controls|node-image-editing|prompt-output|prompt-history-limit|agent-(group|foreign-group|nested|input-group|shared-output|seed-update|static-text-chat|input-consumer-discovery|input-read-revalidation|input-turn-signal))/;
const files=[];for(const file of (await readdir('scripts')).filter(f=>/^test-.*\.mjs$/.test(f)).sort()){
 if(['test-canvas-drag-perf-runtime.mjs','test-canvas-subscription-regressions.mjs','test-parts-perf-runtime.mjs','test-parts-p5b-suite.mjs'].includes(file))continue;
 const source=await readFile(join('scripts',file),'utf8');if(components.test(source)||functionality.test(source)||names.test(file)||['test-hotkeys.mjs','test-node-feedback-ui.mjs','test-asset-preview-runtime.mjs','test-result-strip-runtime.mjs'].includes(file))files.push({file:'scripts/'+file,source});
}
for(const file of ['scripts/qa/group-interactions.mjs','scripts/qa/canvas-hotkeys.mjs','scripts/qa/angle-light.mjs'])files.push({file,source:await readFile(file,'utf8')});
const previous=baseline||retry||extraUI?JSON.parse(await readFile(join(out,'regressions.json'),'utf8')):[];
if(baseline||retry){const failed=new Set(previous.filter(r=>r.status==='FAIL').map(r=>r.file));for(let i=files.length-1;i>=0;i--)if(!failed.has(files[i].file))files.splice(i,1);}
if(extraUI){const selected=new Set(['scripts/test-asset-preview-runtime.mjs','scripts/test-result-strip-runtime.mjs','scripts/qa/angle-light.mjs']);for(let i=files.length-1;i>=0;i--)if(!selected.has(files[i].file))files.splice(i,1);}
if(match)for(let i=files.length-1;i>=0;i--)if(!new RegExp(match).test(files[i].file))files.splice(i,1);
await mkdir(out,{recursive:true});await writeFile(join(out,'selected-tests.json'),JSON.stringify(files.map(f=>({file:f.file,readsMainFixture:/readFile\([^\n]*(?:N\+|native\+|main\+)/.test(f.source),fixedPorts:[...new Set(f.source.match(/(?:1430|14431|14300)/g)??[])]})),null,2));
if(process.argv.includes('--list')){console.log(files.map(f=>f.file).join('\n'));process.exit(0);}
const results=retry||extraUI?previous.filter(r=>!files.some(f=>f.file===r.file)):baseline&&match?JSON.parse(await readFile(resultFile,'utf8')).filter(r=>!files.some(f=>f.file===r.file)):[];let server;
async function stopVite(){if(server){await server.close();server=undefined;}}
async function startVite(){if(server)return;server=await createServer({root,configFile:false,cacheDir:join(temp,'regression-vite'),optimizeDeps:{entries:['index.html']},server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']},host:'::1',port,strictPort:true,hmr:false,open:false},logLevel:'error'});await server.listen();}
try{for(const {file,source} of files){
 const label=file.replaceAll('/','-').replace(/\.mjs$/,''),evidence=join(temp,'regressions',label);
 await mkdir(evidence,{recursive:true});
 // 原生验收快照不在 worktree；不越界读取主仓的 work/ 目录。
 if(/operation-snapshot-bounded-layout-native-stopped-final|fixtures\/agent-runtime-run8-decision-cancel|variant-native-resumed\/normal-reopen-state/.test(source)){results.push({file,status:'NOT_RUN',reason:'未执行（需原生环境）',detail:'依赖原生快照，worktree 未携带且禁止访问主仓'});console.log('NOT_RUN '+file+'：未执行（需原生环境）');continue;}
 const needsVite=file.startsWith('scripts/qa/')||(/MOMO_QA_(PORT|URL)|\[::1\]:1430/.test(source)&&!source.includes('createServer'));
 if(needsVite)await startVite();else await stopVite();
 const env={...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,MOMO_QA_BASELINE:baseline?'1':'0',MOMO_SOURCE_ROOT:root.replaceAll('\\','/'),MOMO_TEST_SOURCE_ROOT:root.replaceAll('\\','/'),MOMO_TEST_DEPENDENCY_ROOT:root.replaceAll('\\','/'),MOMO_TEST_OUTPUT_DIR:evidence.replaceAll('\\','/'),MOMO_QA_PORT:String(port),MOMO_QA_URL:`http://[::1]:${port}`,MOMO_QA_EVIDENCE:evidence,MOMO_QA_CACHE:evidence,MOMO_QA_VITE_CACHE:join(evidence,'vite'),P9D_EVIDENCE:evidence,STRUCTURED_HOTKEYS_EVIDENCE:evidence};
 for(const parent of source.matchAll(/['"](work\/agent-runs\/[^'"]+(?:-worker))['"]/g))await mkdir(resolve(parent[1]),{recursive:true});
 const extra=file.endsWith('group-interactions.mjs')?['p10d2','--verify']:file.endsWith('test-agent-input-consumer-discovery.mjs')?[root,root,evidence]:[];
 if(/startsWith\(['"]--out=/.test(source))extra.push('--out=p10d2-'+Date.now());
 if(/startsWith\(['"]--label=/.test(source))extra.push('--label=p10d2-'+Date.now());
 const args=['--import','./scripts/ts-resolve.mjs','--import','./scripts/qa/canvas-subscription-worktree.mjs',file,...extra],start=Date.now(),log=join(out,(baseline?'baseline-':'')+label+'.log'),stream=createWriteStream(log);
 const code=await new Promise((done,reject)=>{const child=spawn(process.execPath,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});child.on('error',reject);child.on('close',(code,signal)=>done({code,signal}));});
 await new Promise(done=>stream.end(done));const row={file,...code,durationMs:Date.now()-start,status:code.code===0?'PASS':'FAIL',log};results.push(row);console.log(row.status+' '+file+' '+row.durationMs+'ms');
 await writeFile(resultFile,JSON.stringify(results,null,2));
}}finally{await stopVite();await writeFile(resultFile,JSON.stringify(results,null,2));}
console.log(JSON.stringify({pass:results.filter(r=>r.status==='PASS').length,fail:results.filter(r=>r.status==='FAIL').length,notRun:results.filter(r=>r.status==='NOT_RUN'&&r.reason==='未执行（需原生环境）').length}));
if(results.some(r=>r.status!=='PASS'&&!(r.status==='NOT_RUN'&&r.reason==='未执行（需原生环境）')))process.exitCode=1;

await finishSuite(process.exitCode??0);

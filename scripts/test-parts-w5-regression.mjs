import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P11-W5：顺序运行全部拆件回归；仅在 G 盘快照适配启动、缓存和产物路径，保留断言。 */
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createWriteStream,existsSync} from 'node:fs';
import {mkdir,readdir,readFile,writeFile,copyFile,symlink} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,join,resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const workspace=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const cache=join(workspace,'work/build-cache/p11-w5');
const artifacts=join(cache,'regression-artifacts');
const reportDir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-w5-regression');
const argv=process.argv.slice(2),value=flag=>argv.includes(flag)?argv[argv.indexOf(flag)+1]:undefined;
const baselineRef='780fb66',port=1432;
const runtime='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const python='C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe';
const slash=p=>p.replaceAll('\\','/'),sha=s=>createHash('sha256').update(s).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:workspace,encoding:'utf8',maxBuffer:64*1024**2});
const excluded=new Set(['test-parts-w5-regression.mjs','test-parts-p11-regression.mjs']);
const weight=name=>/-suite\.mjs$/.test(name)?2:/runtime|pixel-worker/.test(name)?1:0;
const scripts=(await readdir(join(workspace,'scripts'))).filter(name=>/^test-(parts-.*|quick-elements.*)\.mjs$/.test(name)&&!excluded.has(name)).sort((a,b)=>weight(a)-weight(b)||a.localeCompare(b)).map(name=>'scripts/'+name);
const selected=value('--only')?scripts.filter(s=>value('--only').split(',').some(part=>s.includes(part))):scripts;
const reportName=value('--report')??'w5-regression';
if(!/^[a-zA-Z0-9_-]+$/.test(reportName))throw Error('--report 只能使用文件名，不含路径');
const reportFile=join(reportDir,reportName+'.json');
const shared=new Set(['scripts/test-parts-p9a-runtime.mjs','scripts/test-parts-popover-runtime.mjs','scripts/test-quick-elements-runtime.mjs']);
const env={...process.env,TEMP:cache,TMP:cache,TMPDIR:cache,QA_PORT:String(port),MOMO_QA_PORT:String(port),MOMO_QA_NODE_MODULES:runtime,MOMO_QA_PYTHON:python,PYTHON:python,PYTHONDONTWRITEBYTECODE:'1',npm_config_cache:join(cache,'npm')};
delete env.QA_URL;delete env.MOMO_QA_URL;
const inventory=await Promise.all(scripts.map(async script=>{const text=await readFile(join(workspace,script),'utf8');return {script,sha256:sha(text),sharedVite:shared.has(script),suite:/-suite\.mjs$/.test(script),selfVite:/createServer.*from ['"]vite['"]|node_modules\/vite\/bin\/vite/.test(text),fixtureReferences:[...new Set(text.match(/(?:work\/build-cache|docs\/qa)\/[\w/.-]+/g)??[])],mockEvidence:text.split(/\r?\n/).filter(line=>/stub|mock|page\.route|b\.onResolve|b\.onLoad|禁止模型|隔离/.test(line)).slice(0,6)};}));
if(!argv.includes('--run')){
 console.log(JSON.stringify({usage:'node scripts/test-parts-w5-regression.mjs --run [--only 子串] [--resume 运行ID]',baselineRef,environment:{TEMP:cache,TMP:cache,TMPDIR:cache,QA_PORT:port,MOMO_QA_PORT:port,MOMO_QA_NODE_MODULES:runtime,MOMO_QA_PYTHON:python,globalQaUrl:false},inventory},null,2));
 process.exit(0);
}
if(!selected.length)throw Error('--only 未匹配回归脚本');
const prior=value('--resume')?JSON.parse(await readFile(reportFile,'utf8')):null;
if(prior&&prior.runId!==value('--resume'))throw Error('--resume 与现有报告运行 ID 不一致');
const runId=prior?.runId??new Date().toISOString().replaceAll(/[:.]/g,'-');
const runRoot=join(artifacts,runId),logDir=join(reportDir,'w5-regression-logs',runId);
await Promise.all([mkdir(runRoot,{recursive:true}),mkdir(logDir,{recursive:true}),mkdir(cache,{recursive:true})]);
const report=prior??{runId,baselineRef,workspace,started:new Date().toISOString(),complete:false,results:[],adaptations:[],snapshots:{}};
report.inventory=inventory;report.selected=selected;report.runnerSha256=sha(await readFile(fileURLToPath(import.meta.url)));
report.environment={TEMP:cache,TMP:cache,TMPDIR:cache,QA_PORT:port,MOMO_QA_PORT:port,MOMO_QA_NODE_MODULES:runtime,MOMO_QA_PYTHON:python,PYTHON:python,globalQaUrl:false};
report.policy={assertions:'不修改；仅环境、端口、Vite启动、缓存、输出路径适配',suiteDuplicates:'全部保留，包括子套件的类型检查和构建门禁',fixtures:'仅当前工作区；缺失不从主仓或外部项目补齐',existingFailure:'当前及780fb66隔离源码运行均失败且同错误签名，才标记既有失败',screenshots:'全部留在regression-artifacts，不写docs截图',network:'测试原有本地mock；不安装、不启动真实模型或ComfyUI'};

async function command(exe,args,{cwd=workspace,childEnv=env,logFile}={}){
 return new Promise(done=>{const started=Date.now(),stream=logFile?createWriteStream(logFile):null;let output='',finished=false;
  const append=chunk=>{output+=chunk.toString();stream?.write(chunk);};
  const child=spawn(exe,args,{cwd,env:childEnv,windowsHide:true,stdio:['ignore','pipe','pipe']});
  append(`命令：${exe} ${args.join(' ')}\n工作目录：${cwd}\nPID：${child.pid}\n`);
  child.stdout.on('data',append);child.stderr.on('data',append);
  const finish=async(code,signal,error)=>{if(finished)return;finished=true;if(error)append(error.stack+'\n');if(stream)await new Promise(r=>stream.end(r));done({exitCode:code,signal,seconds:(Date.now()-started)/1000,output});};
  child.on('error',error=>finish(-1,null,error));child.on('close',(code,signal)=>finish(code,signal));
 });
}

async function walk(folder,fn){for(const entry of await readdir(folder,{withFileTypes:true}).catch(()=>[])){const file=join(folder,entry.name);if(entry.isDirectory())await walk(file,fn);else await fn(file);}}
async function snapshot(kind){
 const target=join(runRoot,kind);await mkdir(target,{recursive:true});
 const roots=['src','scripts','public','docs/qa','skills','integrations','src-tauri/src','package.json','tsconfig.json','tsconfig.node.json','index.html','vite.config.ts'];
 let files;
 if(kind==='baseline'){
  files=git('ls-tree','-r','-z','--name-only',baselineRef,'--',...roots).split('\0').filter(Boolean);
  const archive=join(runRoot,'baseline.tar');
  const present=roots.filter(root=>files.some(file=>file===root||file.startsWith(root+'/')));
  const packed=await command('git',['archive','--format=tar','--output',archive,baselineRef,'--',...present]);if(packed.exitCode)throw Error(packed.output);
  // tar 的归档和落点均相对 G 盘运行目录，避免把盘符识别成远程主机。
  const unpacked=await command('tar',['-xf','baseline.tar','-C','baseline'],{cwd:runRoot});if(unpacked.exitCode)throw Error(unpacked.output);
 }else{
  files=git('ls-files','-z','--cached','--others','--exclude-standard','--',...roots).split('\0').filter(Boolean).filter(file=>!file.startsWith('docs/qa/parts-workflow-20261104/p11-w5/')&&!excluded.has(file.split('/').at(-1)));
  for(const file of files){if(!existsSync(join(workspace,file)))continue;const dest=join(target,file);await mkdir(dirname(dest),{recursive:true});await copyFile(join(workspace,file),dest);}
 }
 const sourceHashes={};await walk(join(target,'src'),async file=>sourceHashes[slash(relative(target,file))]=sha(await readFile(file)));
 report.snapshots[kind]={root:target,created:new Date().toISOString(),sourceHashes,files:files.length};
 await symlink(join(workspace,'node_modules'),join(target,'node_modules'),'junction');
 // 可用输入只引用本工作区；不访问其他 worktree 或主仓夹具。
 for(const input of ['parts-fixtures','real-run']){const original=join(workspace,'work/build-cache',input);if(existsSync(original)){const dest=join(target,'work/build-cache',input);await mkdir(dirname(dest),{recursive:true});await symlink(original,dest,'junction');}}
 const configFile=join(target,'vite.config.ts'),originalConfig=await readFile(configFile,'utf8');
 await writeFile(join(target,'vite.w5-original.ts'),originalConfig);
 const localVite=join(cache,'vite',runId,kind),localOut=join(cache,'dist',runId,kind);
 const wrapped=`import original from './vite.w5-original';\nimport {mergeConfig} from 'vite';\nexport default async env=>mergeConfig(typeof original==='function'?await original(env):await original,{cacheDir:${JSON.stringify(localVite)},build:{outDir:${JSON.stringify(localOut)},emptyOutDir:true},server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});\n`;
 await writeFile(configFile,wrapped);report.adaptations.push({kind,file:'vite.config.ts',originalSha256:sha(originalConfig),adaptedSha256:sha(wrapped),reasons:['包装原配置；仅G盘cache/outDir、watch ignored']});
 const packageFile=join(target,'package.json'),packageSource=await readFile(packageFile,'utf8'),pkg=JSON.parse(packageSource);
 if(pkg.scripts?.build?.includes('vite build')){pkg.scripts.build=pkg.scripts.build.replace(/vite build(?! --configLoader)/g,'vite build --configLoader runner');const changed=JSON.stringify(pkg,null,2)+'\n';await writeFile(packageFile,changed);report.adaptations.push({kind,file:'package.json',originalSha256:sha(packageSource),adaptedSha256:sha(changed),reasons:['suite构建门禁保留；Vite显式runner']});}
 await walk(join(target,'scripts'),async file=>{
  if(!file.endsWith('.mjs'))return;const before=await readFile(file,'utf8');let text=before;const reasons=[];
  const replace=(old,next,reason)=>{if(text.includes(old)){text=text.replaceAll(old,next);if(!reasons.includes(reason))reasons.push(reason);}};
  replace("'work/build-cache/tmp'",JSON.stringify(slash(cache)),'所有TEMP赋值固定本工作区p11-w5');
  replace('G:/Project/momo智能画布/work/build-cache/tmp',slash(cache),'移除硬编码主仓TEMP');
  replace('node_modules/.cache/poster-qa','work/build-cache/p11-w5/poster-qa','PSD临时模块移入G盘工作区缓存');
  // 同步替换生成路径和页面URL；输入夹具路径保持不变。
  text=text.replace(/work\/build-cache\/(qa\/[^'"`\s)]*|p10[a-z0-9][^'"`\s)]*|p11-w2[^'"`\s)]*)/g,match=>{reasons.push('历史缓存及对应页面URL定向p11-w5');return 'work/build-cache/p11-w5/legacy-cache/'+match.slice('work/build-cache/'.length);});
  text=text.replace(/\b(dir|evidence|base|out)=resolve\('docs\/qa([^']*)'/g,(_,name,tail)=>{reasons.push('硬编码证据输出移入regression-artifacts');return name+'=resolve('+JSON.stringify(slash(join(runRoot,kind+'-outputs',tail))) ;});
  if(/import\s*\{\s*createServer\s*\}\s*from\s*['"]vite['"]/.test(text)){
   text=text.replace(/import\s*\{\s*createServer\s*\}\s*from\s*['"]vite['"]/,'import {createServer as __w5CreateServer} from "vite"');
   text+=`\nfunction createServer(options={}){return __w5CreateServer({...options,configLoader:'runner',cacheDir:${JSON.stringify(localVite)},server:{...options.server,port:1432,watch:{...options.server?.watch,ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});}\n`;
   reasons.push('Vite API统一runner/1432/G缓存/watch ignored');
  }
  replace("'node_modules/vite/bin/vite.js','--host'","'node_modules/vite/bin/vite.js','--configLoader','runner','--host'",'suite Vite CLI显式runner');
  if(text!==before){await writeFile(file,text);report.adaptations.push({kind,file:slash(relative(target,file)),originalSha256:sha(before),adaptedSha256:sha(text),reasons:[...new Set(reasons)]});}
 });
 return target;
}

function signature(output){return output.split(/\r?\n/).filter(line=>/AssertionError|Error:|error:|ENOENT|ERR_|TimeoutError|"pass":false/.test(line)).map(line=>slash(line).replaceAll(slash(runRoot),'<snapshot>').replace(/\/(current|baseline)(?=(?:-(?:outputs|evidence))?\/)/g,'/<tree>').replace(/:\d+:\d+/g,':<line>').replace(/\b\d+(?:\.\d+)?ms\b/g,'<ms>').trim()).slice(0,20);}
async function copyLogs(source,dest){await walk(source,async file=>{if(!file.endsWith('.log')&&!file.endsWith('commands.json'))return;const out=join(dest,relative(source,file));await mkdir(dirname(out),{recursive:true});await copyFile(file,out);});}
async function execute(root,script,kind){
 const name=script.split('/').at(-1).replace('.mjs',''),evidence=join(runRoot,kind+'-evidence',name);await mkdir(evidence,{recursive:true});let server;
 try{
  if(shared.has(script)){const require=createRequire(import.meta.url),{createServer}=await import("./qa/test-lifecycle.mjs");server=await createServer({root,configLoader:'runner',cacheDir:join(cache,'vite',runId,kind),server:{host:'::1',port,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});await server.listen();}
  console.log(`开始 ${kind} ${script}`);const logFile=join(logDir,kind+'-'+name+'.log');
  const result=await command(process.execPath,[join(root,script)],{cwd:root,childEnv:{...env,MOMO_QA_EVIDENCE:evidence},logFile});
  console.log(`结束 ${kind} ${script}: exit=${result.exitCode} ${result.seconds.toFixed(1)}s`);
  if(/-suite\.mjs$/.test(script))await copyLogs(join(runRoot,kind+'-outputs'),join(logDir,kind+'-'+name+'-children'));
  return {exitCode:result.exitCode,signal:result.signal,seconds:result.seconds,log:slash(relative(workspace,logFile)),signature:signature(result.output),missingFixture:/ENOENT/.test(result.output)&&/parts-fixtures|real-run|docs[\\/]qa/.test(result.output),scriptSha256:sha(await readFile(join(root,script))),evidence};
 }finally{await server?.close();}
}
async function save(){report.updated=new Date().toISOString();await writeFile(reportFile,JSON.stringify(report,null,2));}

try{
 if(prior){for(const [file,hash]of Object.entries(prior.snapshots.current.sourceHashes))if(sha(await readFile(join(workspace,file)))!==hash)throw Error('续接生产源码已改变，须新运行：'+file);}
 const current=prior?.snapshots.current.root??await snapshot('current');let baseline=prior?.snapshots.baseline?.root;await save();
 for(const script of selected){
  let row=report.results.find(r=>r.script===script);if(row&&row.classification!=='等待基线对照')continue;
  if(!row){row={script,current:await execute(current,script,'current'),classification:'等待基线对照'};report.results.push(row);await save();}
  if(row.current.exitCode===0)row.classification='通过';
  else if(!existsSync(join(workspace,script))||!git('ls-tree','--name-only',baselineRef,'--',script).trim())row.classification='失败（基线无此新脚本）';
  else{baseline??=await snapshot('baseline');row.baseline=await execute(baseline,script,'baseline');row.classification=row.baseline.exitCode!==0&&row.current.signature.length&&JSON.stringify(row.current.signature)===JSON.stringify(row.baseline.signature)?'既有失败（780fb66同因）':row.baseline.exitCode===0?'本次回归失败':'当前/基线均失败，原因待核对';}
  await save();
 }
 report.complete=true;
}catch(error){report.failure=error.stack;console.error(error.stack);process.exitCode=1;}
await save();
const counts=report.results.reduce((out,row)=>(out[row.classification]=(out[row.classification]??0)+1,out),{});
if(report.results.some(row=>row.current.exitCode!==0))process.exitCode=1;
console.log(JSON.stringify({complete:report.complete,counts,report:reportFile},null,2));

await finishSuite(process.exitCode??0);

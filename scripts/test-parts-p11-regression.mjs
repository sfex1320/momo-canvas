import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
/** P11-W2 旧拆件回归入口：源码快照、顺序执行、逐项基线复测，不改旧断言。 */
import {spawn, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {mkdir, readFile, writeFile, copyFile, symlink, readdir} from 'node:fs/promises';
import {join, resolve, dirname, relative} from 'node:path';

const workspace=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const cache=join(workspace,'work/build-cache/p11-w2/regression');
const reportDir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-p11-regression');
const argv=process.argv.slice(2), value=flag=>argv.includes(flag)?argv[argv.indexOf(flag)+1]:undefined;
const reference=value('--baseline')??'780fb66';
const runtime='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const python='C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe';
const port=1432, roots=['src','scripts','public','docs/qa','skills','integrations'];
const git=(...args)=>execFileSync('git',args,{cwd:workspace,encoding:'utf8',maxBuffer:32*1024**2}).trim();
const sha=data=>createHash('sha256').update(data).digest('hex');
const weight=script=>/-suite\.mjs$/.test(script)?2:/runtime|pixel-worker/.test(script)?1:0;
const allScripts=git('ls-tree','-r','--name-only',reference,'--','scripts').split('\n').filter(x=>/^scripts\/test-(parts-.*|quick-elements.*)\.mjs$/.test(x)).sort((a,b)=>weight(a)-weight(b)||a.localeCompare(b));
const selected=value('--only')?allScripts.filter(x=>x.includes(value('--only'))):allScripts;
const sharedServer=new Set(['scripts/test-parts-p9a-runtime.mjs','scripts/test-parts-popover-runtime.mjs','scripts/test-quick-elements-runtime.mjs']);
const env={...process.env,QA_PORT:String(port),MOMO_QA_PORT:String(port),MOMO_QA_NODE_MODULES:runtime,PYTHON:python,
  MOMO_QA_PYTHON:python,
  TEMP:join(cache,'tmp'),TMP:join(cache,'tmp'),TMPDIR:join(cache,'tmp'),npm_config_cache:join(cache,'npm'),
  PYTHONDONTWRITEBYTECODE:'1'};
delete env.MOMO_QA_URL; delete env.QA_URL;
const prior=value('--resume')?JSON.parse(await readFile(join(reportDir,'regression.json'),'utf8')):null;
if(prior&&prior.runId!==value('--resume'))throw Error('--resume与当前regression.json运行ID不一致');
if(prior&&prior.reference!==reference)throw Error('续接基线必须与原运行一致');
const runId=prior?.runId??new Date().toISOString().replaceAll(/[:.]/g,'-');
const runRoot=join(cache,runId), results=prior?.results??[], changes=prior?.changes??[];
const report=prior??{runId,reference,workspace,port,python,runtime,scripts:allScripts,results,changes,snapshots:{},started:new Date().toISOString(),complete:false};
report.selectedScripts=selected;report.runnerSha256=sha(await readFile(fileURLToPath(import.meta.url)));
report.environment={QA_PORT:env.QA_PORT,MOMO_QA_PORT:env.MOMO_QA_PORT,TEMP:env.TEMP,TMP:env.TMP,TMPDIR:env.TMPDIR,MOMO_QA_NODE_MODULES:runtime,MOMO_QA_PYTHON:python,PYTHON:python,QA_URL:'未全局注入'};
const inventory=await Promise.all(allScripts.map(async script=>{
  const text=await readFile(join(workspace,script),'utf8');
  return {script,sha256:sha(text),selfVite:/createServer.*from 'vite'|node_modules\/vite\/bin\/vite/.test(text),
    needsSharedVite:sharedServer.has(script),suite:/-suite\.mjs$/.test(script),
    dependencies:[...new Set(text.match(/(?:work\/build-cache|docs\/qa)\/[\w/.-]+|C:\/[^'"\n]+|G:\/Project\/[^'"\n]+/g)??[])]};
}));
report.inventory=inventory;
if(!argv.includes('--run')){
  console.log(JSON.stringify({usage:'node scripts/test-parts-p11-regression.mjs --run --baseline 780fb66 [--only 子串] [--resume 运行ID]',scripts:inventory},null,2));
  process.exit(0);
}
if(!selected.length)throw Error('--only 没有匹配旧脚本');
await mkdir(runRoot,{recursive:true}); await mkdir(env.TEMP,{recursive:true}); await mkdir(reportDir,{recursive:true});
const logDir=join(reportDir,'regression-logs',runId);await mkdir(logDir,{recursive:true});
const deadlineLoader=join(cache,'deadline.mjs');
await writeFile(deadlineLoader,`import {writeSync} from 'node:fs';\nconst deadline=Number(process.env.MOMO_P11_DEADLINE);if(deadline){setTimeout(()=>{writeSync(2,'P11_DEADLINE_SELF_EXIT: deadline reached; exit124; finally not guaranteed\\n');process.exit(124);},Math.max(1,deadline-Date.now())).unref();}\n`);

async function command(exe,args,options={}){
  const {timeoutMs,logFile,...spawnOptions}=options;
  return new Promise(done=>{
    const started=Date.now(); let log='',timedOut=false,timer,finished=false;const stream=logFile?createWriteStream(logFile):null;
    const append=data=>{log+=data;stream?.write(data);};
    const child=spawn(exe,args,{cwd:workspace,env,windowsHide:true,stdio:['ignore','pipe','pipe'],...spawnOptions});
    if(logFile)append(`命令：${exe} ${args.join(' ')}\nPID：${child.pid}\n超时：${timeoutMs}ms\n`);
    for(const p of [child.stdout,child.stderr])p.on('data',b=>append(b.toString()));
    if(timeoutMs)timer=setTimeout(()=>{
      timedOut=true;append(`\nP11_RUNNER_TIMEOUT: ${timeoutMs}ms；等待测试进程按自身deadline退出，不调用外部终止，不计通过。\n`);
    },timeoutMs);
    const finish=async(exitCode,signal,error)=>{if(finished)return;finished=true;clearTimeout(timer);if(error)append(error.stack+'\n');timedOut||=exitCode===124;if(stream)await new Promise(r=>stream.end(r));done({exitCode:timedOut?124:exitCode,signal,timedOut,timeoutMs,log,seconds:(Date.now()-started)/1000});};
    child.on('error',error=>finish(-1,null,error));child.on('close',(exitCode,signal)=>finish(exitCode,signal));
  });
}
async function snapshot(kind){
  const target=join(runRoot,kind); await mkdir(target,{recursive:true});
  if(kind==='baseline'){
    const archive=join(runRoot,'baseline.tar');
    const paths=git('ls-tree','--name-only',reference,'--',...roots,'package.json','package-lock.json','tsconfig.json','tsconfig.node.json','index.html','vite.config.ts').split('\n').filter(Boolean);
    const archived=await command('git',['archive','--format=tar','--output',archive,reference,'--',...paths]);
    if(archived.exitCode)throw Error(archived.log);
    // 本机GNU tar将G:解析为远端主机；归档与目标均使用本运行目录的相对路径。
    const extracted=await command('tar',['-xf','baseline.tar','-C','baseline'],{cwd:runRoot});if(extracted.exitCode)throw Error(extracted.log);
  }else{
    // git -z 避免中文路径被 core.quotepath 引号转义。
    const literal=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard','--',...roots,'package.json','package-lock.json','tsconfig.json','tsconfig.node.json','index.html','vite.config.ts'],{cwd:workspace,encoding:'utf8',maxBuffer:32*1024**2}).split('\0').filter(Boolean);
    for(const file of literal){
      if(file.startsWith('docs/qa/parts-workflow-20261104/p11-w2/')||file==='scripts/test-parts-p11-regression.mjs')continue;
      const dest=join(target,file);await mkdir(dirname(dest),{recursive:true});await copyFile(join(workspace,file),dest);
    }
  }
  const sourceHashes={};
  async function hashSources(folder){for(const entry of await readdir(folder,{withFileTypes:true})){
    const file=join(folder,entry.name);if(entry.isDirectory())await hashSources(file);
    else sourceHashes[relative(target,file).replaceAll('\\','/')]=sha(await readFile(file));
  }}
  await hashSources(join(target,'src'));
  report.snapshots[kind]={root:target,captured:new Date().toISOString(),sourceHashes};
  await symlink(join(workspace,'node_modules'),join(target,'node_modules'),'junction');
  const packageFile=join(target,'package.json'),packageText=await readFile(packageFile,'utf8'),packageData=JSON.parse(packageText);
  if(packageData.scripts?.build?.includes('vite build')){
    packageData.scripts.build=packageData.scripts.build.replace(/vite build(?! --configLoader)/g,'vite build --configLoader runner');
    await writeFile(packageFile,JSON.stringify(packageData,null,2)+'\n');
    changes.push({kind,file:'package.json',originalSha256:sha(packageText),replacement:'构建子进程vite build增加--configLoader runner，避免共享node_modules/.vite-temp写入'});
  }
  const original=join(target,'vite.config.ts'),originalText=await readFile(original,'utf8');
  await writeFile(join(target,'vite.p11-original.ts'),originalText);
  await writeFile(original,`import original from './vite.p11-original';\nimport {mergeConfig} from 'vite';\nexport default async env => mergeConfig(typeof original==='function'?await original(env):await original,{cacheDir:${JSON.stringify(join(target,'work/build-cache/p11-w2/vite-config'))},build:{outDir:${JSON.stringify(join(target,'work/build-cache/p11-w2/dist'))}},server:{watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});\n`);
  changes.push({kind,file:'vite.config.ts',originalSha256:sha(originalText),replacement:'包装原配置；仅覆盖G盘cacheDir、build.outDir、watch.ignored'});
  async function adapt(folder){for(const item of await readdir(folder,{withFileTypes:true})){
    if(item.isDirectory()){await adapt(join(folder,item.name));continue;}
    if(!item.name.endsWith('.mjs'))continue;
    const file=join(folder,item.name),before=await readFile(file,'utf8');let text=before;const reasons=[];
    if(/import\s*\{createServer\}\s*from\s*'vite'/.test(text)){
      text=text.replace(/import\s*\{createServer\}\s*from\s*'vite'/,"import {createServer as __p11CreateServer} from 'vite'");
      text+=`\nfunction createServer(options={}){return __p11CreateServer({...options,configLoader:'runner',cacheDir:${JSON.stringify(join(target,'work/build-cache/p11-w2/vite-api'))},server:{...options.server,watch:{...options.server?.watch,ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});}\n`;
      reasons.push('Vite API强制runner/G缓存/watch忽略');
    }
    if(text.includes("'node_modules/vite/bin/vite.js','--host'")){
      text=text.replace("'node_modules/vite/bin/vite.js','--host'","'node_modules/vite/bin/vite.js','--configLoader','runner','--host'");reasons.push('Vite CLI使用configLoader runner');
    }
    if(text.includes('G:/Project/momo智能画布/work/build-cache/tmp')){
      text=text.replaceAll('G:/Project/momo智能画布/work/build-cache/tmp',join(target,'work/build-cache/p11-w2/tmp').replaceAll('\\','/'));
      reasons.push('硬编码主仓TEMP隔离到本快照');
    }
    if(['test-parts-text-sheet-runtime.mjs','test-parts-recognition-runtime.mjs','test-photoshop-tiff-runtime.mjs','test-poster-overlay-runtime.mjs'].includes(item.name)&&text.includes(".listen(0,'127.0.0.1'")){
      text=text.replaceAll(".listen(0,'127.0.0.1'",".listen(Number(process.env.MOMO_QA_PORT??1432),'127.0.0.1'");
      reasons.push('单HTTP测试页固定MOMO_QA_PORT1432；跨域测试双服务器随机端口保留');
    }
    if(item.name==='test-poster-psd.mjs'&&text.includes('node_modules/.cache/poster-qa')){
      text=text.replaceAll('node_modules/.cache/poster-qa','work/build-cache/p11-w2/poster-qa');
      reasons.push('PSD导出模块临时文件写入本快照G缓存，避免共享node_modules junction');
    }
    if(text!==before){await writeFile(file,text);changes.push({kind,file:relative(target,file).replaceAll('\\','/'),originalSha256:sha(before),adaptedSha256:sha(text),reasons});}
  }}
  await adapt(join(target,'scripts'));
  const localTmp=join(target,'work/build-cache/p11-w2/tmp');await mkdir(localTmp,{recursive:true});
  return target;
}
if(prior){
  const changed=[];for(const [file,expected]of Object.entries(prior.snapshots.current.sourceHashes))if(sha(await readFile(join(workspace,file)))!==expected)changed.push(file);
  if(changed.length)throw Error('续接时生产源码已变化，必须新建快照：'+changed.join(', '));
  report.resumed=new Date().toISOString();delete report.failure;
}
const current=prior?.snapshots.current.root??await snapshot('current');let baseline=prior?.snapshots.baseline?.root;
const require=createRequire(import.meta.url),{createServer}=await import("./qa/test-lifecycle.mjs");
async function execute(root,script,kind){
  const name=script.split('/').at(-1).replace('.mjs',''),evidence=join(root,'work/build-cache/p11-w2/evidence',name);
  await mkdir(evidence,{recursive:true});let server;
  try{
    if(sharedServer.has(script)){
      server=await createServer({configLoader:'runner',root,cacheDir:join(root,'work/build-cache/p11-w2/vite-shared'),server:{host:'::1',port,strictPort:true,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
      await server.listen();
    }
    console.log(`开始 ${kind} ${script}`);
    const timeoutMs=/-suite\.mjs$/.test(script)?180000:/runtime|worker/.test(script)?90000:45000;
    const logFile=join(logDir,`${kind}-${name}.log`);
    const testEnv={...env,MOMO_QA_EVIDENCE:evidence,MOMO_P11_DEADLINE:String(Date.now()+timeoutMs),NODE_OPTIONS:`${env.NODE_OPTIONS??''} --import ${pathToFileURL(deadlineLoader).href}`.trim()};
    const result=await command(process.execPath,[join(root,script)],{cwd:root,env:testEnv,timeoutMs,logFile});
    console.log(`结束 ${kind} ${script}: exit=${result.exitCode} ${result.seconds.toFixed(1)}s`);
    let nestedLogs;
    if(/-suite\.mjs$/.test(script)){
      const part=script.match(/parts-(p\d+[a-z])-suite/)?.[1],source=join(root,'docs/qa/parts-workflow-20261104',part,'after');
      nestedLogs=join(logDir,`${kind}-${name}-children`);await copyLogs(source,nestedLogs);
    }
    return {...result,log:relative(workspace,logFile).replaceAll('\\','/'),signature:failureSignature(result.log),scriptSha256:sha(await readFile(join(root,script))),evidence,nestedLogs};
  }finally{
    await server?.close();
    if(inventory.find(i=>i.script===script)?.selfVite||sharedServer.has(script)){
      let online=false;for(let n=0;n<5;n++){try{await fetch(`http://[::1]:${port}/`,{signal:AbortSignal.timeout(500)});online=true;}catch{online=false;break;}await new Promise(r=>setTimeout(r,100));}
      if(online)throw Error('本测试后1432仍占用，停止避免连锁端口失败；不调用外部进程终止。');
    }
  }
}
async function copyLogs(source,dest){
  for(const entry of await readdir(source,{withFileTypes:true}).catch(()=>[])){
    const from=join(source,entry.name),to=join(dest,entry.name);
    if(entry.isDirectory())await copyLogs(from,to);
    else if(entry.name.endsWith('.log')||entry.name==='commands.json'){await mkdir(dirname(to),{recursive:true});await copyFile(from,to);}
  }
}
function failureSignature(log){
  return log.split(/\r?\n/).filter(line=>/AssertionError|Error:|error:|ENOENT|ERR_|TimeoutError|"failure"|"pass":false/.test(line))
    .map(line=>line.replaceAll(runRoot,'<snapshot>').replaceAll(runRoot.replaceAll('\\','/'),'<snapshot>').replace(/(?:current|baseline)(?=[\\/])/g,'<tree>').replace(/:\d+:\d+/g,':<line>').replace(/\b\d+(?:\.\d+)?ms\b/g,'<ms>').trim()).slice(0,20);
}
async function save(){
  report.updated=new Date().toISOString();await writeFile(join(reportDir,'regression.json'),JSON.stringify(report,null,2));
  const lines=['# P11-W2 旧拆件回归','',`基线：${reference}。26个旧脚本来自基线清单，顺序运行；生产源码在启动时复制。`,
    '','旧脚本及断言未修改。快照仅调整Vite启动、G盘缓存/输出与硬编码主仓TEMP；替换与哈希见regression.json。旧脚本截图及产物留在work/build-cache/p11-w2/regression，不复制到本证据目录。',
    '',`状态：${report.complete?'已结束':'运行中'}。`, '', '| 脚本 | 当前退出码 | 基线退出码 | 判定 |','|---|---:|---:|---|',
    ...results.map(r=>`| ${r.script} | ${r.current.exitCode} | ${r.baseline?.exitCode??'—'} | ${r.classification} |`),'',
    '通过表示原脚本退出码为0。既有失败仅在同一脚本基线同样失败且错误签名相同时记录；签名不同需人工核对。没有把限时或跳过计为通过。','',`完整日志：[regression-logs/${runId}](./regression-logs/${runId})。`];
  await writeFile(join(reportDir,'regression.md'),lines.join('\n')+'\n');
}
try{
  for(const script of selected){
    if(results.some(r=>r.script===script&&r.classification!=='等待基线对照'))continue;
    let record=results.find(r=>r.script===script);
    if(!record){record={script,current:await execute(current,script,'current'),classification:'等待基线对照'};results.push(record);}
    if(record.current.exitCode===0)record.classification='通过';await save();
    if(record.current.exitCode!==0){
      baseline??=await snapshot('baseline');record.baseline=await execute(baseline,script,'baseline');
      record.classification=record.current.timedOut||record.baseline.timedOut?'超时未通过（需查看当前/基线）':record.baseline.exitCode===0?'本次行为改变失败':
        JSON.stringify(record.current.signature)===JSON.stringify(record.baseline.signature)&&record.current.signature.length?'既有失败（基线同因）':'两者失败，原因待核对';
    }
    await save();
  }
  report.complete=true;
}catch(error){report.failure=error.stack;process.exitCode=1;console.error(error.stack);}
await save();
if(results.some(r=>r.current.exitCode!==0))process.exitCode=1;
console.log(JSON.stringify({complete:report.complete,counts:results.reduce((a,r)=>(a[r.classification]=(a[r.classification]??0)+1,a),{}),report:join(reportDir,'regression.json')},null,2));

await finishSuite(process.exitCode??0);

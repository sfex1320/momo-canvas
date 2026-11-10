/** 本任务运行辅助器（不是自动发现的测试叶子）；固定G盘落点与退出码记录。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const root=process.cwd(),base=path.resolve('work/build-cache/p18-w5'),evidence=path.resolve('docs/qa/p18/w5');
const [target,...args]=process.argv.slice(2);if(!target||!/^test-[\w-]+\.mjs$/.test(target)&&!['bench-vector-structured-optimize-speed.mjs','run-p13-integ.mjs','tsc','build'].includes(target))throw Error('请指定本任务检查');
const portArg=args.find(v=>v.startsWith('--w5-port='));if(portArg)args.splice(args.indexOf(portArg),1);
const port=Number(portArg?.split('=')[1]??process.env.MOMO_QA_PORT??1640);if(port<1640||port>1649)throw Error('QA端口必须在1640–1649');
const name=target.replace(/\.mjs$/,'')+(target==='run-p13-integ.mjs'?'-final':''),benchmark=target==='bench-vector-structured-optimize-speed.mjs';
const dir=benchmark?base:path.join(base,name),proof=benchmark?evidence:path.join(evidence,name);
await fs.mkdir(dir,{recursive:true});await fs.mkdir(proof,{recursive:true});
const env={...process.env,TEMP:base,TMP:base,TMPDIR:base,MOMO_QA_CACHE:dir,MOMO_QA_EVIDENCE:proof,MOMO_QA_OUT:dir,MOMO_QA_VITE_CACHE:path.join(dir,'vite'),MOMO_QA_DIST:path.join(base,'dist'),npm_config_cache:path.join(base,'npm-cache'),MOMO_QA_PORT:String(port),MOMO_QA_PORT_END:'1649'};
env.MOMO_QA_REAL_CACHE=path.join(base,'test-vector-structure-optimize-real');
if(target.includes('-ui'))env.MOMO_P13_INTEG='1';
// 本任务只有十个端口；静态预检保留全部用例，使用该范围允许的最大并行数。
if(target==='run-p13-integ.mjs'){env.MOMO_QA_PORT='1640';env.MOMO_QA_JOBS='10';env.MOMO_QA_BROWSER_JOBS='6';}
const start=performance.now(),log=[];
const command=target==='build'||target==='tsc'?process.env.ComSpec:process.execPath;
const argv=target==='build'?['/d','/s','/c','npm run build -- --configLoader runner --outDir work/build-cache/p18-w5/dist']:target==='tsc'?['/d','/s','/c','npx --no-install tsc --noEmit']:[path.join(root,'scripts',target),...args];
const child=spawn(command,argv,{cwd:root,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
await fs.writeFile(path.join(dir,'running.json'),JSON.stringify({pid:child.pid,command,argv,startedAt:new Date().toISOString()},null,2));
const liveLog=path.join(dir,'running.log');await fs.writeFile(liveLog,'');let writes=Promise.resolve();
for(const stream of [child.stdout,child.stderr])stream.on('data',bytes=>{const text=bytes.toString();log.push(text);process.stdout.write(text);writes=writes.then(()=>fs.appendFile(liveLog,text));});
const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',(code,signal)=>resolve(code??(signal?1:0)));});
await writes;await fs.writeFile(path.join(dir,'running.json'),JSON.stringify({pid:child.pid,command,argv,finishedAt:new Date().toISOString(),exitCode:code},null,2));
const label=args.length?'-'+args.map(s=>s.replace(/[^\w-]/g,'')).join('-'):'';
const previous=path.join(proof,name+label+'-exit.json');
try{const value=JSON.parse(await fs.readFile(previous,'utf8'));if(value.exitCode!==0){await fs.copyFile(previous,path.join(proof,name+label+'-previous-exit.json'));await fs.copyFile(path.join(proof,name+label+'.log'),path.join(proof,name+label+'-previous.log'));}}catch(error){if(error.code!=='ENOENT')throw error;}
await fs.writeFile(path.join(proof,name+label+'.log'),log.join(''));
await fs.writeFile(path.join(proof,name+label+'-exit.json'),JSON.stringify({target,args,command,argv,exitCode:code,elapsedMs:performance.now()-start,cache:path.relative(root,dir),evidence:path.relative(root,proof),port:env.MOMO_QA_PORT},null,2));
process.exitCode=code;

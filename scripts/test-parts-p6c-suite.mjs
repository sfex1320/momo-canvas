import {installSuiteLifecycle,finishSuite} from './qa/test-lifecycle.mjs';
installSuiteLifecycle();
import {productionBuildCommand} from './qa/p18-integ-shared-build.mjs';
/** P6c 验收入口：隔离服务、G 盘缓存、逐命令原始日志；不启动 MOMO。 */
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {createServer} from './qa/test-lifecycle.mjs';
const phase=process.argv[2]??'after',only=process.argv[3];
if(!/^(before|red|after)$/.test(phase))throw Error('阶段无效');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/parts-p6c-suite',phase);await mkdir(dir,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])if(!/^G:[\\/]/i.test(process.env[key]??''))throw Error(`${key} 必须在 G 盘`);
process.env.MOMO_QA_NODE_MODULES??='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
process.env.MOMO_QA_PORT??='1488';process.env.npm_config_cache??=resolve(process.env.MOMO_QA_CACHE??dir,'npm');
let server;
const commands=[
 ['rules','node',['scripts/test-quick-elements.mjs']],
 ['runtime','node',['scripts/test-quick-elements-runtime.mjs']],
 ['text-vector','node',['scripts/test-parts-text-vector-runtime.mjs']],
 ['cross-origin','node',['scripts/test-parts-cross-origin.mjs']],
 ['export','node',['scripts/test-parts-export.mjs']],
 ['planar','node',['scripts/qa/planar-ui.mjs']],
 ['types','node',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],
 ['build','npm',['run','build']],
 ['poster-psd','node',['scripts/test-poster-psd.mjs']],
 ...(phase==='before'?[]:[['popover','node',['scripts/test-parts-popover-runtime.mjs']],['poster-overlay','node',['scripts/test-poster-overlay-runtime.mjs']]])
];
const results=only?JSON.parse(await readFile(join(dir,'commands.json'),'utf8').catch(()=>'[]')):[];
const createQaServer=()=>createServer({configLoader:'runner',optimizeDeps:{entries:['scripts/qa/ux-audit.html','scripts/qa/quick-elements.html']},cacheDir:resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/parts-p6c-suite','vite'),server:{host:'::1',port:Number(process.env.MOMO_QA_PORT),strictPort:true},logLevel:'error'});
try{
 for(const [name,bin,args]of commands){
  if(only&&name!==only)continue;
  if(['planar','popover'].includes(name)){server=await createQaServer();await server.listen();}
  const evidence=join(dir,name);await mkdir(evidence,{recursive:true});
  const log=join(dir,name+'.log'),stream=createWriteStream(log);let output='';const started=Date.now();
  console.log(`开始 ${phase} ${bin} ${args.join(' ')}`);
  const exitCode=await new Promise((accept,reject)=>{
   const build=bin==='npm'?productionBuildCommand():{command:bin==='node'?process.execPath:bin,args};const child=spawn(build.command,build.args,{cwd:process.cwd(),env:{...process.env,MOMO_QA_EVIDENCE:evidence},stdio:['ignore','pipe','pipe']});
   for(const pipe of [child.stdout,child.stderr])pipe.on('data',chunk=>{output+=chunk.toString();stream.write(chunk);});
   child.on('error',reject);child.on('close',accept);
  });
  await new Promise(r=>stream.end(r));await server?.close();server=undefined;
  const passedLines=(output.match(/^通过[：:]/gm)??[]).length;
  const summary=output.match(/"passed"\s*:\s*(\d+)/);
  const nested=[...output.matchAll(/(?:快速拆件真实执行器与协议|文字与矢量运行时|原生 SVG 文字|P3面板运行时|P6b 识图核心)\s+(\d+)\s*项通过/g)];
  const passed=['types','build'].includes(name)?+(exitCode===0):nested.length?nested.reduce((n,m)=>n+Number(m[1]),0):summary?+summary[1]:passedLines||(+(output.match(/(?:共|完成|通过)\s*(\d+)\s*项/)?.[1]??0));
  const record={name,command:`${bin} ${args.join(' ')}`,exitCode,passed,passedLines,seconds:(Date.now()-started)/1000,log};
  const index=results.findIndex(r=>r.name===name);if(index>=0)results[index]=record;else results.push(record);
  console.log(`结束 ${name}: exit=${exitCode} 通过=${passed}`);await writeFile(join(dir,'commands.json'),JSON.stringify(results,null,2));
 }
}finally{await server?.close();}
process.exitCode=results.some(r=>r.exitCode!==0)?1:0;

await finishSuite(process.exitCode??0);

/** P6b 八项验收，所有日志和浏览器产物固定到本轮证据，不覆盖前期记录。 */
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
const phase=process.argv[2]??'after';
if(!/^(before|red|after)$/.test(phase))throw Error('阶段无效');
const dir=resolve('docs/qa/parts-workflow-20261104/p6b',phase);await mkdir(dir,{recursive:true});
for(const k of ['TEMP','TMP','TMPDIR']){if(!/^G:[\\/]/i.test(process.env[k]??''))throw Error(`${k} 必须位于G盘`);}
process.env.MOMO_QA_NODE_MODULES??='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
process.env.MOMO_QA_PORT??='1486';process.env.npm_config_cache=resolve('work/build-cache/npm');
const server=await createServer({cacheDir:resolve('node_modules/.vite'),server:{host:'::1',port:Number(process.env.MOMO_QA_PORT),strictPort:true},logLevel:'error'});
const commands=[['detect','node',['scripts/test-parts-detect.mjs']],['screenshot','node',['scripts/qa/parts-detect.mjs']],['rules','node',['scripts/test-quick-elements.mjs']],['runtime','node',['scripts/test-quick-elements-runtime.mjs']],['text-vector','node',['scripts/test-parts-text-vector-runtime.mjs']],['cross-origin','node',['scripts/test-parts-cross-origin.mjs']],['types','node',['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.json']],['build','npm',['run','build']]];
const only=process.argv[3];
const results=only?JSON.parse(await (await import('node:fs/promises')).readFile(join(dir,'commands.json'),'utf8')):[];
try{
 await server.listen();
 for(const [name,bin,args]of commands){
  if(only&&name!==only)continue;
  const evidence=join(dir,name);await mkdir(evidence,{recursive:true});
  const log=join(dir,name+'.log'),stream=createWriteStream(log);let output='';const started=Date.now();
  console.log(`开始 ${phase} ${bin} ${args.join(' ')}`);
  const code=await new Promise((accept,reject)=>{
   const child=spawn(process.platform==='win32'&&bin==='npm'?'cmd.exe':bin,process.platform==='win32'&&bin==='npm'?['/d','/s','/c','npm run build']:args,{cwd:process.cwd(),env:{...process.env,MOMO_QA_EVIDENCE:evidence},stdio:['ignore','pipe','pipe']});
   for(const pipe of [child.stdout,child.stderr])pipe.on('data',chunk=>{output+=chunk.toString();stream.write(chunk);});
   child.on('error',reject);child.on('close',accept);
  });
  await new Promise(r=>stream.end(r));
  const passedLines=(output.match(/^通过[：:]/gm)??[]).length;
  const summaries=[...output.matchAll(/(?:快速拆件真实执行器与协议|文字与矢量运行时|原生 SVG 文字|P3面板运行时|P6b 识图核心)\s+(\d+)\s*项通过/g)];
  const passed=name==='screenshot'?+(output.match(/真实夹具\s+(\d+)\s+项通过/)?.[1]??0):
   ['types','build'].includes(name)?+(code===0):summaries.length?summaries.reduce((n,m)=>n+(+m[1]),0):passedLines;
  const record={name,command:`${bin} ${args.join(' ')}`,exitCode:code,passed,passedLines,seconds:(Date.now()-started)/1000,log};
  const previous=results.findIndex(r=>r.name===name);if(previous>=0)results[previous]=record;else results.push(record);
  console.log(`结束 ${name}: exit=${code} 通过=${passed}`);await writeFile(join(dir,'commands.json'),JSON.stringify(results,null,2));
 }
}finally{await server.close();}
process.exitCode=results.some(r=>r.exitCode!==0)?1:0;

/** P6c 验收入口：隔离服务、G 盘缓存、逐命令原始日志；不启动 MOMO。 */
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
const phase=process.argv[2]??'after',only=process.argv[3];
if(!/^(before|red|after)$/.test(phase))throw Error('阶段无效');
const dir=resolve('docs/qa/parts-workflow-20261104/p6c',phase);await mkdir(dir,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])if(!/^G:[\\/]/i.test(process.env[key]??''))throw Error(`${key} 必须在 G 盘`);
process.env.MOMO_QA_NODE_MODULES??='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
process.env.MOMO_QA_PORT??='1488';process.env.npm_config_cache=resolve('work/build-cache/npm');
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
const server=await createServer({cacheDir:resolve('node_modules/.cache/p6c-vite'),server:{host:'::1',port:Number(process.env.MOMO_QA_PORT),strictPort:true},logLevel:'error'});
try{
 await server.listen();
 for(const [name,bin,args]of commands){
  if(only&&name!==only)continue;
  const evidence=join(dir,name);await mkdir(evidence,{recursive:true});
  const log=join(dir,name+'.log'),stream=createWriteStream(log);let output='';const started=Date.now();
  console.log(`开始 ${phase} ${bin} ${args.join(' ')}`);
  const exitCode=await new Promise((accept,reject)=>{
   const child=spawn(process.platform==='win32'&&bin==='npm'?'cmd.exe':bin,process.platform==='win32'&&bin==='npm'?['/d','/s','/c','npm run build']:args,{cwd:process.cwd(),env:{...process.env,MOMO_QA_EVIDENCE:evidence},stdio:['ignore','pipe','pipe']});
   for(const pipe of [child.stdout,child.stderr])pipe.on('data',chunk=>{output+=chunk.toString();stream.write(chunk);});
   child.on('error',reject);child.on('close',accept);
  });
  await new Promise(r=>stream.end(r));
  const passedLines=(output.match(/^通过[：:]/gm)??[]).length;
  const summary=output.match(/"passed"\s*:\s*(\d+)/);
  const nested=[...output.matchAll(/(?:快速拆件真实执行器与协议|文字与矢量运行时|原生 SVG 文字|P3面板运行时|P6b 识图核心)\s+(\d+)\s*项通过/g)];
  const passed=['types','build'].includes(name)?+(exitCode===0):nested.length?nested.reduce((n,m)=>n+Number(m[1]),0):summary?+summary[1]:passedLines||(+(output.match(/(?:共|完成|通过)\s*(\d+)\s*项/)?.[1]??0));
  const record={name,command:`${bin} ${args.join(' ')}`,exitCode,passed,passedLines,seconds:(Date.now()-started)/1000,log};
  const index=results.findIndex(r=>r.name===name);if(index>=0)results[index]=record;else results.push(record);
  console.log(`结束 ${name}: exit=${exitCode} 通过=${passed}`);await writeFile(join(dir,'commands.json'),JSON.stringify(results,null,2));
 }
}finally{await server.close();}
process.exitCode=results.some(r=>r.exitCode!==0)?1:0;

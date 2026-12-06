/** stk4-cache：只读真实副本的离线往返与独立进程读写基准，不执行产品回归。 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,stat,realpath,unlink} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,relative,isAbsolute,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as runner from '../run-p13-integ.mjs';

const workspace=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const script=fileURLToPath(import.meta.url),args=process.argv.slice(2);
const option=name=>args.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3);
const inside=(root,path)=>{const rel=relative(root,path);return !isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..\\')&&!rel.startsWith('../');};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return sorted.length%2?sorted[(sorted.length-1)/2]:(sorted[sorted.length/2-1]+sorted[sorted.length/2])/2;};

async function localPath(value,label){
 assert.ok(value,label+' 必须显式指定');
 const path=resolve(workspace,value);
 assert.ok(/^G:[\\/]/i.test(path)&&inside(workspace,path),label+' 必须在当前 G 盘工作区');
 let ancestor=path;
 for(;;){
  try{const actual=await realpath(ancestor);assert.ok(inside(await realpath(workspace),actual),label+' 不得经链接跳出工作区');break;}
  catch(error){if(error.code!=='ENOENT')throw error;const parent=dirname(ancestor);assert.notEqual(parent,ancestor);ancestor=parent;}
 }
 return path;
}

async function fileSha(path){
 const hasher=createHash('sha256');
 for await(const chunk of createReadStream(path))hasher.update(chunk);
 return hasher.digest('hex');
}

/** 直接取指定快照中的原实现；共享 JSON 原子写入器保持与新版本相同。 */
function baselineCache(){
 const source=execFileSync('git',['show','19d1aa59:scripts/run-p13-integ.mjs'],{cwd:workspace,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
 const start=source.indexOf('const cacheChangeLimit=20'),end=source.indexOf('async function walk(',start);
 assert.ok(start>=0&&end>start,'基线缓存函数锚点必须存在');
 const block=source.slice(start,end).replace(/\bexport\s+/g,'');
 const load=new Function('hash','jsonFile','writeJson',block+'\nreturn {readResultsCache,compactResultsCache,writeResultsCache,expandResultsCache};');
 return load(sha,path=>readFile(path,'utf8').then(JSON.parse).catch(()=>undefined),runner.createJsonWriter());
}

function keySizes(value){
 return Object.fromEntries(Object.entries(value).map(([key,part])=>[key,{
  bytes:Buffer.byteLength(JSON.stringify(part)??'null'),
  count:part&&typeof part==='object'?Object.keys(part).length:undefined,
 }]));
}

function equalTable(before,after,label){
 assert.deepEqual(Object.keys(after??{}).sort(),Object.keys(before??{}).sort(),label+' 的键集合必须一致');
 for(const key of Object.keys(before??{}))assert.deepEqual(after[key],before[key],label+' 逐条还原不一致：'+key);
 return Object.keys(before??{}).length;
}

function metrics(mode,started,extra={}){
 const memory=process.memoryUsage();
 return {mode,elapsedMs:performance.now()-started,peakRssBytes:process.resourceUsage().maxRSS*1024,rssBytes:memory.rss,heapUsedBytes:memory.heapUsed,...extra};
}

async function verify(fixture,out){
 const beforeStat=await stat(fixture),beforeSha256=await fileSha(fixture),baseline=baselineCache();
 let raw=JSON.parse(await readFile(fixture,'utf8'));
 const beforeKeys=keySizes(raw),original=baseline.expandResultsCache(raw);
 raw=undefined;
 assert.ok(original?.tests,'真实副本必须含测试记录');
 const output=join(out,'results-compacted.json');
 assert.notEqual(output,fixture,'原始夹具始终只读');
 const started=performance.now(),written=await runner.writeResultsCache(output,original);
 assert.equal(written.written,true,written.error);
 const convertedMs=performance.now()-started,afterStat=await stat(output);
 assert.ok(afterStat.size<=60_000_000,'等价压缩文件必须不超过 60,000,000 字节，实际 '+afterStat.size);
 let packed=JSON.parse(await readFile(output,'utf8'));
 const afterKeys=keySizes(packed);
 packed=undefined;
 const restored=await runner.readResultsCache(output);
 assert.ok(restored?.tests,'新格式须正常读取');
 const compared={tests:equalTable(original.tests,restored.tests,'tests'),fingerprintEvidence:equalTable(original.fingerprintEvidence,restored.fingerprintEvidence,'fingerprintEvidence'),dependencyFiles:equalTable(original.dependencyFiles,restored.dependencyFiles,'dependencyFiles')};
 // 存储表示单独标记，原有 schemaVersion 和其余元数据必须逐项保持。
 for(const key of Object.keys(original))if(!['tests','fingerprintEvidence','dependencyFiles'].includes(key))assert.deepEqual(restored[key],original[key],'顶层元数据不一致：'+key);
 const finalStat=await stat(fixture),afterSha256=await fileSha(fixture);
 assert.equal(finalStat.size,beforeStat.size,'原夹具大小不变');
 assert.equal(finalStat.mtimeMs,beforeStat.mtimeMs,'原夹具修改时间不变');
 assert.equal(afterSha256,beforeSha256,'原夹具 SHA-256 不变');
 return {passed:true,fixture,output,baselineRef:'19d1aa59',beforeBytes:beforeStat.size,afterBytes:afterStat.size,limitBytes:60_000_000,convertedMs,characters:written.characters,compared,beforeKeys,afterKeys,fixtureSha256:beforeSha256,fixtureMtimeMs:beforeStat.mtimeMs,peakRssBytes:process.resourceUsage().maxRSS*1024};
}

async function benchmark(mode,fixture,out){
 const baseline=baselineCache(),modern=mode.startsWith('new-'),action=mode.split('-')[1];
 const api=modern?runner:baseline;
 if(action==='read'){
  const input=modern?join(out,'results-compacted.json'):fixture;
  globalThis.gc?.();
  const started=performance.now(),value=await api.readResultsCache(input);
  assert.ok(value?.tests,'读基准必须得到测试记录');
  return metrics(mode,started,{records:Object.keys(value.tests).length,inputBytes:(await stat(input)).size});
 }
 assert.equal(action,'write','只允许 read/write 基准');
 // 两条写入路线从同一个原始副本、同一个基线读取器开始；这段读入不计写入时间。
 const value=await baseline.readResultsCache(fixture);
 assert.ok(value?.tests,'写基准必须得到相同的原始测试记录');
 globalThis.gc?.();
 const output=join(out,mode+'.json'),started=performance.now();
 const written=await api.writeResultsCache(output,value,{maxCharacters:1_000_000_000});
 assert.equal(written.written,true,written.error);
 const result=metrics(mode,started,{records:Object.keys(value.tests).length,outputBytes:(await stat(output)).size,characters:written.characters});
 await unlink(output);
 return result;
}

async function child(mode,fixture,out){
 const started=performance.now(),temp=join(out,'tmp');
 await mkdir(temp,{recursive:true});
 const result=await new Promise((done,reject)=>{
  const proc=spawn(process.execPath,['--expose-gc',script,'--child='+mode,'--fixture='+fixture,'--out='+out],{cwd:workspace,env:{...process.env,TEMP:temp,TMP:temp,TMPDIR:temp},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';
  proc.stdout.on('data',bytes=>{stdout+=bytes;});
  proc.stderr.on('data',bytes=>{stderr+=bytes;if(stderr.length>16000)stderr=stderr.slice(-16000);});
  proc.once('error',reject);
  proc.once('close',(exitCode,signal)=>{
   if(exitCode!==0){reject(Error(mode+' 子进程失败：exit='+exitCode+' signal='+signal+' '+stderr+' '+stdout.slice(0,4000)));return;}
   try{done(JSON.parse(stdout));}catch(error){reject(Error(mode+' 子进程输出不是摘要 JSON：'+error.message+' '+stdout.slice(0,4000)));}
  });
 });
 return {...result,processElapsedMs:performance.now()-started};
}

async function main(){
 assert.equal(resolve(process.cwd()),workspace,'请从本工作区根目录执行');
 const allowed=['fixture','out','repetitions','child'];
 for(const arg of args)assert.ok(allowed.some(name=>arg.startsWith('--'+name+'=')),'未知参数：'+arg);
 const fixture=await localPath(option('fixture'),'--fixture'),out=await localPath(option('out'),'--out');
 assert.ok(!inside(out,fixture),'输出目录不得包含只读原夹具');
 await mkdir(out,{recursive:true});
 const mode=option('child');
 if(mode){
  assert.ok(['verify','baseline-read','new-read','baseline-write','new-write'].includes(mode),'未知子进程模式');
  const result=mode==='verify'?await verify(fixture,out):await benchmark(mode,fixture,out);
  process.stdout.write(JSON.stringify(result));return;
 }
 const repetitions=Number(option('repetitions')??3);
 assert.ok(Number.isSafeInteger(repetitions)&&repetitions>=3&&repetitions<=20,'重复次数必须为 3–20 的整数');
 const report={schemaVersion:1,startedAt:new Date().toISOString(),workspace,baselineRef:'19d1aa59',node:process.version,repetitions,method:'各路线独立子进程顺序执行；读基准包括文件读取及内存还原；写基准先用同一基线读取器加载原副本，再计紧凑编码、安全容量检查及原子落盘；旧写入上限显式设为10亿字符，仅为测量原先可成功写入的路径。maxRSS为整个子进程峰值，单位统一为字节。',roundtrip:await child('verify',fixture,out),measurements:[],medians:{}};
 for(let repetition=1;repetition<=repetitions;repetition++){
  for(const route of ['baseline-read','new-read','baseline-write','new-write']){
   const measurement={repetition,...await child(route,fixture,out)};
   report.measurements.push(measurement);
   process.stderr.write(JSON.stringify({repetition,mode:route,elapsedMs:measurement.elapsedMs,peakRssBytes:measurement.peakRssBytes})+'\n');
  }
 }
 for(const route of ['baseline-read','new-read','baseline-write','new-write']){
  const rows=report.measurements.filter(row=>row.mode===route);
  report.medians[route]={elapsedMs:median(rows.map(row=>row.elapsedMs)),peakRssBytes:median(rows.map(row=>row.peakRssBytes)),processElapsedMs:median(rows.map(row=>row.processElapsedMs))};
 }
 report.comparison=Object.fromEntries(['read','write'].map(action=>{
  const before=report.medians['baseline-'+action],after=report.medians['new-'+action];
  return [action,{elapsedRatio:after.elapsedMs/before.elapsedMs,peakRssRatio:after.peakRssBytes/before.peakRssBytes,elapsedNotHigher:after.elapsedMs<=before.elapsedMs,peakRssNotHigher:after.peakRssBytes<=before.peakRssBytes}];
 }));
 const finalStat=await stat(fixture);
 assert.equal(finalStat.mtimeMs,report.roundtrip.fixtureMtimeMs);
 assert.equal(await fileSha(fixture),report.roundtrip.fixtureSha256);
 report.finishedAt=new Date().toISOString();report.passed=true;
 const reportFile=join(out,'results-cache-benchmark.json');
 await writeFile(reportFile,JSON.stringify(report,null,2));
 process.stdout.write(JSON.stringify({passed:true,reportFile,beforeBytes:report.roundtrip.beforeBytes,afterBytes:report.roundtrip.afterBytes,compared:report.roundtrip.compared,medians:report.medians,comparison:report.comparison})+'\n');
}

try{await main();}catch(error){process.stderr.write(String(error.stack??error).slice(0,8000)+'\n');process.exitCode=1;}

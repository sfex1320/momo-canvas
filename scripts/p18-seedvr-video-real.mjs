/** 沙箱外单次真实验收；使用产品工作流构造器和 runComfyTemplate，绝不自动补跑。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';

const args=process.argv.slice(2),usage='node scripts/p18-seedvr-video-real.mjs <ComfyUI地址> <视频路径> [--resolution 720|1080|1440|2160] [--batch 5] [--model 模型文件名] [--no-audio] [--ffprobe ffprobe路径] [--out 本工作区输出目录]';
if(args.includes('--help')||args.length<2){console.log(usage);process.exit(args.includes('--help')?0:1);}
const root=process.cwd(),value=(flag,fallback)=>{const i=args.indexOf(flag);return i<0?fallback:args[i+1];};
const within=file=>{const r=relative(root,resolve(file));assert.ok(r!== '..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'路径必须在当前工作区内：'+file);return resolve(file);};
const videoPath=within(args[1]),out=within(value('--out','work/build-cache/p18-w12/real'));
assert.match(root.replaceAll('\\','/'),/^G:\//i,'构建与临时文件必须在 G 盘');
await fs.mkdir(out,{recursive:true});const cache=join(out,'runtime');await fs.mkdir(cache,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const ffprobe=value('--ffprobe','ffprobe'),reportPath=join(out,'report.json');
const probe=file=>{
 const j=JSON.parse(execFileSync(ffprobe,['-v','error','-count_frames','-show_entries','stream=codec_type,width,height,avg_frame_rate,nb_read_frames:format=duration','-of','json',file],{encoding:'utf8',windowsHide:true,env:process.env}));
 const v=j.streams.find(s=>s.codec_type==='video');assert.ok(v,'文件没有视频轨');const [n,d]=v.avg_frame_rate.split('/').map(Number);
 return {width:v.width,height:v.height,fps:d?n/d:0,frames:Number(v.nb_read_frames),durationSec:Number(j.format.duration),hasAudio:j.streams.some(s=>s.codec_type==='audio')};
};
const report={task:'p18-w12-real',startedAt:new Date().toISOString(),videoPath,host:args[0],realComfy:true,submitted:0,progress:[],notice:'ComfyUI output/momo_tmp 下留有本次结果，可手动清理'};
const checkpoint=()=>fs.writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
let result,service,host,controller=new AbortController(),inference=false,cancellation;
const stop=()=>{controller.abort();if(inference&&!cancellation)cancellation=service.interruptComfy(host);};process.once('SIGINT',stop);
try {
 // 先核 ffprobe 和输入，避免提交成功后才发现无法验收帧率/音轨。
 report.source=probe(videoPath);
 const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
 const entry=join(cache,'entry.ts'),bundle=join(cache,'run.mjs');
 await fs.writeFile(entry,`export * from ${JSON.stringify(join(root,'src/core/enhanceSeedvrVideoWorkflow.ts').replaceAll('\\','/'))};export * from ${JSON.stringify(join(root,'src/core/services/comfy.ts').replaceAll('\\','/'))};`);
 await build({entryPoints:[entry],bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'silent'});
 service=await import(pathToFileURL(bundle).href);host=service.normalizeHost(args[0]);
 const online=await service.pingComfy(host);assert.equal(online.ok,true,online.err??'ComfyUI 不可用');
 const info=await service.fetchObjectInfo(host);assert.ok(info,'无法读取 object_info');
 const plan=service.buildSeedvrVideoWorkflow(info,{resolution:Number(value('--resolution','720')),batchSize:Number(value('--batch','5')),ditModel:value('--model',undefined),keepAudio:!args.includes('--no-audio')});
 report.plan={models:plan.models,resolution:plan.resolution,batchSize:plan.batchSize,temporalOverlap:plan.temporalOverlap,keepAudio:plan.keepAudio,notices:plan.notices};
 await fs.writeFile(join(out,'workflow.json'),JSON.stringify(plan.workflow,null,2)+'\n');await checkpoint();
 const bytes=await fs.readFile(videoPath),mime=/\.webm$/i.test(videoPath)?'video/webm':/\.mov$/i.test(videoPath)?'video/quicktime':'video/mp4';
 const src='data:'+mime+';base64,'+bytes.toString('base64'),started=performance.now();let lastMessage='',lastTime=started;
 result=await service.runComfyTemplate(host,plan.template,{[plan.template.params[0].key]:plan.seed},{
  upstreamVideos:[src],signal:controller.signal,
  beforeSubmit:async()=>{assert.equal(report.submitted,0,'禁止重复提交');report.submitted++;await checkpoint();},
  onPromptId:async id=>{report.promptId=id;inference=true;await checkpoint();if(controller.signal.aborted)stop();},
  onProgress:(message,percent)=>{const now=performance.now();report.progress.push({message,percent,elapsedMs:Math.round(now-started),previousStageMs:Math.round(now-lastTime)});lastTime=now;if(message.startsWith('回传视频'))inference=false;if(message!==lastMessage){console.log(message+(percent===undefined?'':` ${Math.round(percent)}%`));lastMessage=message;}},
 });
 inference=false;controller.signal.throwIfAborted();assert.equal(result.videos.length,1,'未返回唯一视频');
 const blob=await(await fetch(result.videos[0])).blob(),ext=blob.type.includes('webm')?'webm':'mp4';
 report.outputPath=join(out,'seedvr2-result.'+ext);await fs.writeFile(report.outputPath,new Uint8Array(await blob.arrayBuffer()));
 report.elapsedMs=Math.round(performance.now()-started);report.output=probe(report.outputPath);
 report.checks={shortEdge:Math.min(report.output.width,report.output.height)===plan.resolution,fps:Math.abs(report.output.fps-report.source.fps)<.001,frames:report.output.frames===report.source.frames,audio:report.output.hasAudio===(plan.keepAudio&&report.source.hasAudio)};
 report.exitCode=Object.values(report.checks).every(Boolean)?0:1;
 if(report.exitCode)report.error='实际尺寸/帧率/帧数/音轨中存在未通过项，请检查 report.json；本脚本不会重提任务';
 console.log('结果：'+report.outputPath);console.log(report.notice);process.exitCode=report.exitCode;
}catch(error){report.exitCode=1;report.error=error.stack??String(error);process.exitCode=1;console.error(report.error);}
finally{await cancellation;process.removeListener('SIGINT',stop);for(const src of result?.videos??[])if(src.startsWith('blob:'))URL.revokeObjectURL(src);report.finishedAt=new Date().toISOString();await checkpoint();console.log('报告：'+reportPath);}

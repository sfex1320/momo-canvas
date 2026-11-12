/** 沙箱外单次视频验收：显式授权后复用已验证的P18产品工作流脚本，再按P19加强帧数和音轨检查。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const args=process.argv.slice(2),usage='MOMO_QA_ALLOW_REAL_SEEDVR_VIDEO=1 node scripts/p19-derived-video-real.mjs <本机ComfyUI地址> <本工作区视频> [--resolution 720] [--batch 5] [--ffprobe 路径] [--ffmpeg 路径] [--out 本工作区目录]';
if(args.includes('--help')){console.log(usage);process.exit(0);}
if(process.env.MOMO_QA_ALLOW_REAL_SEEDVR_VIDEO!=='1'){console.error('未授权真实ComfyUI调用，本脚本没有连接服务。\n'+usage);process.exit(2);}
assert(args.length>=2,usage);assert(!args.includes('--no-audio'),'P19 Agent视频放大必须保留原音轨');
const host=new URL(args[0]);assert(['http:','https:'].includes(host.protocol)&&['127.0.0.1','localhost','[::1]'].includes(host.hostname)&&!host.username&&!host.password&&!host.search&&!host.hash,'只允许已启动的本机ComfyUI');
const root=process.cwd(),value=(flag,fallback)=>{const i=args.indexOf(flag);return i<0?fallback:args[i+1];};
const within=p=>{const full=resolve(p),r=relative(root,full);assert(r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r),'只允许当前工作区文件');return full;};
const output=within(value('--out','work/build-cache/p19-derived/video-real')),input=within(args[1]);
assert.match(output.replaceAll('\\','/'),/^G:\//iu,'临时文件和证据必须在G盘');
await fs.mkdir(output,{recursive:true});for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=output;
const ffprobe=value('--ffprobe','ffprobe'),ffmpeg=value('--ffmpeg','ffmpeg');
const probe=file=>JSON.parse(execFileSync(ffprobe,['-v','error','-count_frames','-show_entries','stream=codec_type,width,height,nb_read_frames,sample_rate,channels:format=duration','-of','json',file],{encoding:'utf8',windowsHide:true,env:process.env}));
const source=probe(input),sourceVideo=source.streams.filter(s=>s.codec_type==='video'),sourceAudio=source.streams.filter(s=>s.codec_type==='audio');
assert.equal(sourceVideo.length,1,'验收仅接一条真实视频轨');assert(sourceAudio.length<=1,'多音轨保留需另行人工验收，不自动交付');assert(Number.isSafeInteger(Number(sourceVideo[0].nb_read_frames))&&Number(sourceVideo[0].nb_read_frames)>0,'无法完整读取原片帧数');
// 在提交前先核原音频可完整解码；128MiB上限只拒绝，不截短或比较局部片段。
const hashAudio=(file,stream)=>{
 const rate=Number(stream.sample_rate),channels=Number(stream.channels);assert(Number.isSafeInteger(rate)&&rate>0&&Number.isSafeInteger(channels)&&channels>0,'原音轨参数无效');
 const pcm=execFileSync(ffmpeg,['-hide_banner','-nostdin','-v','error','-xerror','-err_detect','explode','-threads','2','-i',file,'-map','0:a:0','-vn','-sn','-c:a','pcm_f32le','-ar',String(rate),'-ac',String(channels),'-f','f32le','pipe:1'],{windowsHide:true,env:process.env,maxBuffer:128*1024*1024});
 assert(pcm.length>0&&pcm.length%(4*channels)===0,'原音轨PCM样本不完整');
 return createHash('sha256').update(JSON.stringify({version:'momo-ffmpeg-pcm-f32le-v1',rate,channels,length:pcm.length/(4*channels)})).update(pcm).digest('hex');
};
const sourceAudioSha256=sourceAudio.length?hashAudio(input,sourceAudio[0]):undefined;
if(!args.includes('--out'))process.argv.push('--out',output);
await import('./p18-seedvr-video-real.mjs');
const reportPath=join(output,'report.json'),report=JSON.parse(await fs.readFile(reportPath,'utf8'));
report.task='p19-derived-video-real';report.authorization='MOMO_QA_ALLOW_REAL_SEEDVR_VIDEO=1';
if(report.outputPath){
 const actual=probe(within(report.outputPath)),video=actual.streams.filter(s=>s.codec_type==='video'),audio=actual.streams.filter(s=>s.codec_type==='audio');
 const frames=video.length===1&&Number(video[0].nb_read_frames)===Number(sourceVideo[0].nb_read_frames);
 const audioMetadata=audio.length===sourceAudio.length&&(!sourceAudio.length||audio[0].sample_rate===sourceAudio[0].sample_rate&&audio[0].channels===sourceAudio[0].channels);
 let outputAudioSha256,audioContentVerified=sourceAudio.length===0&&audio.length===0,audioError;
 if(audioMetadata&&sourceAudio.length===1)try{outputAudioSha256=hashAudio(within(report.outputPath),audio[0]);audioContentVerified=sourceAudioSha256===outputAudioSha256;if(!audioContentVerified)audioError='原片与结果PCM不同（可能被重编码），不能证明原音轨保留';}catch(error){audioError=String(error);}
 const audioPreserved=audioMetadata&&audioContentVerified&&Math.abs(Number(actual.format.duration)-Number(source.format.duration))<=.05;
 const scale=Number(value('--resolution','720'))/Math.min(sourceVideo[0].width,sourceVideo[0].height),wantedW=Math.max(2,Math.round(sourceVideo[0].width*scale/2)*2),wantedH=Math.max(2,Math.round(sourceVideo[0].height*scale/2)*2);
 report.p19={sourceProbe:source,outputProbe:actual,expectedWidth:wantedW,expectedHeight:wantedH,dimensions:video.length===1&&video[0].width===wantedW&&video[0].height===wantedH,frames,audioPreserved,audioContentVerified,sourceAudioSha256,outputAudioSha256,audioError,audioMethod:'完整PCM逐样本SHA-256相等；无相似阈值'};
 if(!report.p19.dimensions||!frames||!audioPreserved)report.exitCode=1;
}
process.exitCode=report.exitCode??1;await fs.writeFile(reportPath,JSON.stringify(report,null,2)+'\n');console.log('P19严格验收退出码：'+process.exitCode);

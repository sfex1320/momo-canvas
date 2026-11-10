/** 视频工作流合同：连线、音轨和约束错误会使这些断言失败。无真实服务/GPU。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w12/unit');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(cache,{recursive:true});
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-seedvr-video-workflow");await mkdir(evidence,{recursive:true});
assert.ok(existsSync('src/core/enhanceSeedvrVideoWorkflow.ts'),'缺少视频工作流构造器');
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const file=join(cache,'workflow.mjs');
await build({entryPoints:['src/core/enhanceSeedvrVideoWorkflow.ts'],bundle:true,platform:'node',format:'esm',outfile:file,logLevel:'silent'});
const {buildSeedvrVideoWorkflow,normalizeSeedvrVideoBatch,estimateSeedvrVideoResources}=await import(pathToFileURL(file).href+'?t='+Date.now());
const info=JSON.parse(await readFile('scripts/fixtures/seedvr-video-object-info.json','utf8')),checks=[];
const test=(name,fn)=>{fn();checks.push({name,ok:true});console.log('PASS '+name);};
test('真实定义：完整视频链、固定种子、缓存与分块，共享加载器',()=>{
 const before=JSON.stringify(info),p=buildSeedvrVideoWorkflow(info,{resolution:1080}),w=p.workflow;
 assert.deepEqual(Object.values(w).map(n=>n.class_type),['LoadVideo','GetVideoComponents','SeedVR2LoadDiTModel','SeedVR2LoadVAEModel','SeedVR2VideoUpscaler','CreateVideo','SaveVideo']);
 assert.deepEqual(w['2'].inputs.video,['1',0]);assert.deepEqual(w['5'].inputs.image,['2',0]);
 assert.deepEqual(w['5'].inputs.dit,['3',0]);assert.deepEqual(w['5'].inputs.vae,['4',0]);
 assert.deepEqual(w['6'].inputs.images,['5',0]);assert.deepEqual(w['6'].inputs.audio,['2',1]);assert.deepEqual(w['6'].inputs.fps,['2',2]);
 assert.deepEqual(w['7'].inputs.video,['6',0]);assert.match(w['7'].inputs.filename_prefix,/^momo_tmp\//);
 assert.equal(w['7'].inputs.format,'mp4');assert.equal(w['7'].inputs['format.codec'],'h264');
 assert.equal(w['3'].inputs.model,'seedvr2_ema_3b-Q4_K_M.gguf');
 for(const id of ['3','4']){assert.equal(w[id].inputs.cache_model,true);assert.equal(w[id].inputs.offload_device,'cpu');}
 assert.equal(w['4'].inputs.encode_tiled,true);assert.equal(w['4'].inputs.decode_tiled,true);
 assert.equal(w['5'].inputs.seed,42);assert.equal(w['5'].inputs.batch_size,5);assert.equal(w['5'].inputs.temporal_overlap,4);
 assert.equal(w['5'].inputs.color_correction,'lab');assert.equal(w['5'].inputs.resolution,1080);assert.equal(w['5'].inputs.max_resolution,0);
 assert.ok(p.template.params.some(x=>x.kind==='seed'&&x.key==='5.seed'));assert.equal(p.template.outputNodeId,'7');
 assert.equal(JSON.stringify(info),before,'不改附件或用户 object_info');
});
test('关闭音轨不传 audio，7B 读取实际选项，FPS 始终直连',()=>{
 const p=buildSeedvrVideoWorkflow(info,{resolution:2160,keepAudio:false,ditModel:'seedvr2_ema_7b-Q4_K_M.gguf',batchSize:9});
 assert.ok(!('audio' in p.workflow['6'].inputs));assert.deepEqual(p.workflow['6'].inputs.fps,['2',2]);
 assert.equal(p.workflow['3'].inputs.model,'seedvr2_ema_7b-Q4_K_M.gguf');assert.equal(p.batchSize,9);
});
test('4n+1 向下取合法批大小并按声明范围钳制',()=>{
 for(const [value,want] of [[1,1],[4,1],[5,5],[6,5],[9,9],[14,13],[-3,1],[99999,16381]])assert.equal(normalizeSeedvrVideoBatch(info,value),want);
 const i=structuredClone(info);i.SeedVR2VideoUpscaler.input.required.batch_size[1].max=12;
 assert.equal(normalizeSeedvrVideoBatch(i,99),9);assert.equal(buildSeedvrVideoWorkflow(i,{batchSize:99}).batchSize,9);
 i.SeedVR2VideoUpscaler.input.required.resolution[1].max=1000;i.SeedVR2VideoUpscaler.input.optional.temporal_overlap[1].max=2;
 const p=buildSeedvrVideoWorkflow(i,{resolution:1080});assert.equal(p.resolution,1000);assert.equal(p.temporalOverlap,2);assert.ok(p.notices.length>0);
 assert.equal(buildSeedvrVideoWorkflow(info,{batchSize:1}).temporalOverlap,0);
});
test('缺节点、模型、跨批参数与不兼容必填项必须中文拒绝',()=>{
 for(const name of ['LoadVideo','GetVideoComponents','CreateVideo','SaveVideo','SeedVR2LoadDiTModel','SeedVR2LoadVAEModel','SeedVR2VideoUpscaler']){
  const i=structuredClone(info);delete i[name];assert.throws(()=>buildSeedvrVideoWorkflow(i),e=>/缺少|未安装|未加载/.test(e.message)&&e.message.includes(name));
 }
 assert.throws(()=>buildSeedvrVideoWorkflow(info,{ditModel:'不存在.gguf'}),/模型.*不可用/);
 const i=structuredClone(info);delete i.SeedVR2VideoUpscaler.input.optional.temporal_overlap;
 assert.throws(()=>buildSeedvrVideoWorkflow(i),/跨批|temporal_overlap/);
 const j=structuredClone(info);j.SeedVR2VideoUpscaler.input.required.new_tensor=['UNKNOWN'];
 assert.throws(()=>buildSeedvrVideoWorkflow(j),/new_tensor/);
 assert.throws(()=>normalizeSeedvrVideoBatch(info,NaN),/批大小/);
});
test('旧版 SaveVideo 枚举、改序输出及 720/1440 档',()=>{
 const i=structuredClone(info);i.SaveVideo.input.required.format=[['auto','mp4'],{default:'auto'}];i.SaveVideo.input.optional.codec=[['auto','h264'],{default:'auto'}];
 i.GetVideoComponents.output=['FLOAT','AUDIO','IMAGE'];
 const p=buildSeedvrVideoWorkflow(i,{resolution:720});assert.deepEqual(p.workflow['5'].inputs.image,['2',2]);assert.deepEqual(p.workflow['6'].inputs.fps,['2',0]);
 assert.equal(p.workflow['7'].inputs.format,'mp4');assert.equal(p.workflow['7'].inputs.codec,'h264');assert.ok(!('format.codec' in p.workflow['7'].inputs));
 assert.equal(buildSeedvrVideoWorkflow(info,{resolution:1440}).resolution,1440);
});
test('长于10秒或超过300帧出现估算提示，批量/尺寸增加资源估计',()=>{
 const small=estimateSeedvrVideoResources({width:640,height:360,durationSec:2,fps:24},{resolution:720,batchSize:5});
 const long=estimateSeedvrVideoResources({width:640,height:360,durationSec:11,fps:24},{resolution:1080,batchSize:9});
 const many=estimateSeedvrVideoResources({width:640,height:360,durationSec:6,fps:60},{resolution:720,batchSize:5});
 assert.equal(small.frames,48);assert.equal(small.longVideo,false);assert.equal(long.longVideo,true);assert.equal(many.longVideo,true);
 assert.ok(long.vramMb>small.vramMb);assert.ok(long.ramMb>small.ramMb);assert.ok(long.secondsHigh>small.secondsHigh);assert.match(long.note,/估算|预计/);
});
test('资源估算包含常驻模型；FP16权重高于Q4，不把小视频内存写成零',()=>{const source={width:16,height:16,durationSec:1,fps:24};const q4=estimateSeedvrVideoResources(source,{resolution:720,ditModel:'seedvr2_ema_3b-Q4_K_M.gguf'}),fp16=estimateSeedvrVideoResources(source,{resolution:720,ditModel:'seedvr2_ema_3b_fp16.safetensors'});assert.ok(q4.ramMb>=2048,'模型常驻CPU时必须计入权重内存');assert.ok(fp16.vramMb>q4.vramMb,'FP16不能沿用Q4显存估计');assert.ok(fp16.ramMb>q4.ramMb);});
await writeFile(join(evidence,'summary.json'),JSON.stringify({exitCode:0,checks,realComfy:false},null,2)+'\n');
console.log('视频工作流单测通过：'+checks.length+' 项');

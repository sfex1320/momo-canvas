import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/ux-h/validation-adapter');
await mkdir(out,{recursive:true});
process.env.TEMP=process.env.TMP=process.env.TMPDIR=out;
const q=globalThis.__uxHValidation={assets:[],templates:[],skills:[],enabled:{},reads:0,writes:0};
const no="()=>{throw Error('校验不得读写用户文件或调用模型');}";
const mocks={
  assetStore:`export const useAssets={getState:()=>({items:globalThis.__uxHValidation.assets,collect:${no}})};`,
  directorStore:`export const useDirector={getState:()=>({updateProject:${no}})};`,
  comfyStore:`export const useComfy={getState:()=>({templates:globalThis.__uxHValidation.templates})};`,
  skillStore:`export const useSkills={getState:()=>({skills:globalThis.__uxHValidation.skills,getById:id=>globalThis.__uxHValidation.skills.find(s=>s.id===id)})};`,
  assetFiles:`export const assetToDataUrl=${no};`,
  utils:`export const hashDataUrl=${no};`,
  shotBiblePins:'export const resolveShotBiblePins=()=>undefined;',
  comfy:'export const isImageLoaderClass=ct=>/loadimage/i.test(ct);export const isVideoLoaderClass=ct=>/loadvideo|videoload/i.test(ct);export const isAudioLoaderClass=ct=>/loadaudio|audioload/i.test(ct);',
  videoGen:'export const videoEngineCapability=()=>({});',
  skillEngine:`export const SKILL_REFERENCE_BUDGET_CHARS=32000;export const prepareSkillReferences=${no};export const buildSkillSystemDetailed=${no};`,
  h3ValidatorSettings:'export const useH3ValidatorSettings={getState:()=>({enabledFor:id=>globalThis.__uxHValidation.enabled[id]??{}})};',
};
const built=await build({stdin:{contents:"export * from './src/core/studio/h3Validation';export {effectiveSlots,refsNoteFromSnapshot} from './src/core/directorRefs';",resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',plugins:[{name:'只隔离存储和模型边界',setup(b){
 b.onResolve({filter:/.*/},a=>{const name=a.path.split('/').pop()?.replace(/\.ts$/,'');return Object.hasOwn(mocks,name)?{path:name,namespace:'mock'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));
}}]});
const modulePath=join(out,'validation-adapter.mjs');await writeFile(modulePath,built.outputFiles[0].text);
const {h3ReferenceSnapshot,validateProjectSegment,validateBatchSegments,effectiveSlots,refsNoteFromSnapshot}=await import(pathToFileURL(modulePath).href);
const slot=(id,extra={})=>({semantic:'referenceImage',assetIds:[id],label:id,auto:false,...extra});
const prompt=(count=3,end='00:06.000')=>`subject_definitions:
<Subject 1> is the person in ${Array.from({length:count},(_,i)=>`<Picture ${i+1}>`).join(' and ')}.
summary:
The person opens the door.
retention_analysis:
<Subject 1>: fully preserved.
detailed_description:
Continuity mode: continuity_relay.
Spatial lock: Camera faces north; the door is on the right.
Continuity bridge in: The person holds the key.
From 00:00.000 to ${end}, <Subject 1> opens the door with the left hand.
Continuity bridge out: The door remains half open.
overall_soundscape:
Quiet room tone.
non_diegetic_music:
None.`;
function fixture(count=3){
 q.assets=['a','b','scene','guide','relay','video','audio','dead'].map(id=>({id,path:`G:/fixture/${id}.png`,deletedAt:id==='dead'?1:undefined}));
 q.templates=[{id:'tpl',name:'H3 Ref2VA',workflow:Object.fromEntries([['h3',{class_type:'MiniMaxH3ReferenceToVideo',inputs:{}}],...Array.from({length:count},(_,i)=>[String(i+1),{class_type:'LoadImage',inputs:{image:''}}])])}];
 q.skills=[];q.enabled={};
 const seg={id:'seg',sceneId:'sc',summary:'Door opening',durationSec:6,dialogue:[],shots:[],takes:[],slots:[slot('relay',{relayKind:'frame'})],promptOverride:prompt()};
 const p={id:'p',characters:[],assetDefinitions:[],globalSlots:[slot('a'),slot('b'),slot('scene'),slot('guide',{semantic:'layoutGuide',referenceRole:'spatialLayout'})],tailFrameRelay:true,defaultRecipeId:'r',recipes:[{id:'r',name:'H3 Ref2VA',engine:'comfy',templateId:'tpl',mode:'r2v',output:'video',capabilitySnapshot:{referenceImages:count,referenceVideos:0,referenceAudio:0,firstFrame:false,lastFrame:false}}],scenes:[{id:'sc',segments:[seg]}]};
 return{p,seg};
}
const tests=[];function test(name,fn){try{fn();tests.push({name,status:'PASS'});}catch(e){tests.push({name,status:'FAIL',error:String(e)});}}
test('真实 effectiveSlots 与容量裁剪保留桥接帧、让出站位图和末尾普通参考，Picture重排一致',()=>{
 const {p,seg}=fixture();const before=structuredClone(p);
 assert.equal(effectiveSlots(p,seg).length,5);
 const refs=h3ReferenceSnapshot(p,seg);assert.equal(refs.pictureCapacity,3);assert.equal(refs.pictureCount,3);
 assert.deepEqual(refs.slots.flatMap(s=>s.assetIds),['a','b','relay']);assert.deepEqual(refs.omitted,['scene','guide']);
 const note=refsNoteFromSnapshot(refs.slots,'video');assert.match(note,/Picture 3/);assert.match(note,/relay/);assert(!note.includes('Picture 4'));
 assert.deepEqual(validateProjectSegment(p,seg),[]);assert.deepEqual(p,before,'校验不得修改原项目');
});
test('关闭接力、hard_cut 与 opening 不把旧桥接帧算为有效参考',()=>{
 for(const mode of ['off','hard_cut','opening']){const {p,seg}=fixture(5);if(mode==='off')p.tailFrameRelay=false;else seg.promptOverride=prompt(4).replace('continuity_relay',mode);const refs=h3ReferenceSnapshot(p,seg);assert.equal(refs.pictureCount,4);assert(!refs.slots.some(s=>s.relayKind));}
});
test('缺失和已删除资产不计入实际参考；无入口模板保留容量0并报告Picture错误',()=>{
 const {p,seg}=fixture(5);p.globalSlots=[slot('a'),slot('missing'),slot('dead')];seg.slots=[];assert.equal(h3ReferenceSnapshot(p,seg).pictureCount,1);
 const zero=fixture(0);assert.equal(h3ReferenceSnapshot(zero.p,zero.seg).pictureCapacity,0);
 assert(validateProjectSegment(zero.p,zero.seg).some(i=>i.ruleId==='H3-PICTURE-CAPACITY'));
});
test('视频与音频在不支持的H3模板不冒充Picture；支持首尾帧按具名入口分离',()=>{
 const {p,seg}=fixture(5);p.globalSlots=[slot('a'),slot('video',{semantic:'referenceVideo'}),slot('audio',{semantic:'referenceAudio'})];seg.slots=[];assert.equal(h3ReferenceSnapshot(p,seg).pictureCount,1);assert.equal(h3ReferenceSnapshot(p,seg).slots.length,1);
 q.templates[0].workflow['1']._meta={title:'首帧'};q.templates[0].workflow['2']._meta={title:'尾帧'};p.globalSlots=[slot('a',{semantic:'firstFrame'}),slot('b',{semantic:'lastFrame'}),slot('scene')];assert.equal(h3ReferenceSnapshot(p,seg).pictureCount,1);
});
test('中文待审草稿优先校验，不能用旧的已对齐稿掩盖改动对白',()=>{
 const {p,seg}=fixture();seg.promptOverride=prompt().replace('opens the door with the left hand.','(S1) says, <d>[Chinese]出发。</d>');seg.h3Prompt={en:{promptBody:seg.promptOverride},zh:{promptBody:seg.promptOverride},zhDraft:{promptBody:seg.promptOverride.replace('出发。','不要。')}};
 assert(validateProjectSegment(p,seg).some(i=>i.ruleId==='H3-DIALOGUE-BILINGUAL'));
});
test('实际Skill路由声明与项目开关同用：必需规则覆盖关闭，外调绑定不污染本地',()=>{
 const {p,seg}=fixture();q.enabled.p={'h3-timeline':false};seg.promptOverride=seg.promptOverride.replace('From 00:00.000 to 00:06.000,','');
 assert(!validateProjectSegment(p,seg).some(i=>i.validatorId==='h3-timeline'));
 q.skills=[{id:'v',enabled:true,validators:['h3-timeline','unknown-ux-h']}];p.skillBindings=[{skillId:'v',enabled:true,values:{},scope:'remote'}];assert(!validateProjectSegment(p,seg).some(i=>i.validatorId==='h3-timeline'));
 p.skillBindings[0].scope='local';assert(validateProjectSegment(p,seg).some(i=>i.validatorId==='h3-timeline'));assert(validateProjectSegment(p,seg).some(i=>i.ruleId==='H3-VALIDATOR-UNKNOWN'));
});
test('配方小数时长能力与统一视频规格钳制真实组装',()=>{
 const {p,seg}=fixture();seg.durationSec=6.5;seg.promptOverride=prompt(3,'00:06.500');p.recipes[0].capabilitySnapshot.durations=[4.5,5,5.5,6,6.5,7];p.recipes[0].capabilitySnapshot.maxDurationSec=14.5;
 assert(!validateProjectSegment(p,seg).some(i=>i.validatorId==='h3-duration'));
 p.recipes[0].capabilitySnapshot.durations=[5,6,7];p.recipes[0].capabilitySnapshot.maxDurationSec=6;assert(validateProjectSegment(p,seg).some(i=>i.ruleId==='H3-DURATION-SPEC'));
});
test('T2VA与I2VA基础三段稿保留旧模式，首帧按实际全部图片计数',()=>{
 for(const mode of ['t2v','i2v']){
  const {p,seg}=fixture(mode==='i2v'?1:0);p.recipes[0].mode=mode;p.recipes[0].name='MiniMax H3 '+mode.toUpperCase();p.tailFrameRelay=false;seg.slots=[];
  q.templates[0].name=p.recipes[0].name;q.templates[0].workflow.h3.class_type=mode==='i2v'?'MiniMaxH3ImageToVideo':'MiniMaxH3TextToVideo';
  p.globalSlots=mode==='i2v'?[slot('a',{semantic:'firstFrame'})]:[];
  seg.promptOverride='integrated_multimodal_description:\n00:00.000-00:06.000 '+(mode==='i2v'?'The woman in <Picture 1>':'A woman')+' (S1) says, <d>[Chinese]出发。</d> She closes her lips.\noverall_soundscape:\nQuiet room tone.\nnon_diegetic_music:\nNone.';
  seg.h3Prompt={en:{promptBody:seg.promptOverride},zh:{promptBody:seg.promptOverride}};
  assert.equal(h3ReferenceSnapshot(p,seg).pictureCount,mode==='i2v'?1:0);
  assert.deepEqual(validateProjectSegment(p,seg),[],mode+' 有效基础三段稿不得套Ref2VA六段规则');
 }
});
test('批量校验逐段收集错误；异常仅一条提醒，继续检查其余片段',()=>{
 const {p,seg}=fixture();const broken={...seg,id:'broken',get promptOverride(){throw Error('校验输入读取异常');}},bad={...seg,id:'bad',promptOverride:'旧稿'};
 const result=validateBatchSegments(p,[broken,bad,seg]);
 assert.deepEqual(result.errors.map(r=>r.segmentId),['bad']);assert.match(result.warning,/校验/);assert.equal(typeof result.warning,'string');
 assert.ok(result.errors[0].issues.length);assert.deepEqual(validateBatchSegments(p,[seg]),{errors:[],warning:''});
});
await writeFile(join(out,'result.json'),JSON.stringify({tests,userFileReads:0,modelCalls:0},null,2));
console.log(JSON.stringify({tests,userFileReads:0,modelCalls:0}));if(tests.some(t=>t.status==='FAIL'))process.exitCode=1;


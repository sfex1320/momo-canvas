import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__visualReview={};let sequence=0;
const reset=()=>{sequence=0;Object.assign(q,{calls:[],frames:[],flushes:0,saveError:false,onFrame:null,onChat:null,onFlush:null,response:undefined,selected:null,items:[{id:'a',kind:'video',path:'a.mp4'},{id:'b',kind:'video',path:'b.mp4'}],project:{id:'p',boardId:'board',name:'测试',script:'原始剧本',scenes:[{id:'scene',segments:['a','b'].map(id=>({id,summary:'镜头'+id,durationSec:5,dialogue:[],shots:[],approvedTakeId:'take-'+id,takes:[{id:'take-'+id,status:'done',assetId:id}],continuityIn:'接稳再松手'}))}],directorSession:{messages:[],epoch:1}}});};
const host={
 shotBibleDependency:()=>undefined,resolveShotBiblePins:()=>undefined,
 chatStream:async(card,messages,opts)=>{q.calls.push({card,messages,opts});await q.onChat?.();return{text:JSON.stringify(q.response??{reply:'实际帧不足以证明精细接触',findings:[{severity:'warning',category:'continuity',targetId:'b',evidence:'票边较小，未证明完整夹持',suggestion:'补近景',frameIds:['current-2'],confidence:0.7}]}),reasoning:''}},
 resolveModelCard:(_role,key)=>{q.selected=key;return {id:'local',model:key==='local::vision'?'vision':'text',name:'本机',protocol:'ollama'}},
 chatCaps:c=>({vision:c.model==='vision'}),
 useDirector:{getState:()=>({getById:id=>id===q.project?.id?q.project:undefined,updateProject:(_id,patch)=>Object.assign(q.project,patch)})},
 flushDirectorProjects:async()=>{q.flushes++;await q.onFlush?.();if(q.saveError)throw Error('磁盘保存失败')},
 useAssets:{getState:()=>({items:q.items})},
 reportForSegment:()=>undefined,
 assetToBlobUrl:async path=>'blob:'+path,
 grabFrame:async(src,point,timeSec)=>{q.frames.push({src,point,timeSec});await q.onFrame?.();return{duration:5,dataUrl:'data:image/png;base64,'+Buffer.from(src+':'+point+':'+timeSec).toString('base64')}},
 uid:()=>String(++sequence),hashDataUrl:v=>'hash:'+v,
};q.host=host;
const target=process.argv[2]??'src/core/studio/directorAgent.ts',source=await readFile(target,'utf8');
const imports=[...source.matchAll(/import\s+(?!type\b)\{([^}]+)\}\s+from\s+["']([^"']+)["']/gs)].map(m=>[m[2],m[1].split(',').map(v=>v.trim().replace(/^type\s+/,'' )).filter(v=>v&&!v.includes(' as '))]);
const mocks=new Map(imports.filter(([path])=>!path.includes('visualReview')).map(([path,names])=>[path,names.map(n=>n==='chatStream'||n==='flushDirectorProjects'?`export const ${n}=(...args)=>globalThis.__visualReview.host.${n}(...args);`:`export const ${n}=globalThis.__visualReview.host.${n};`).join('\n')]));
const built=await build({entryPoints:[target],bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'导演真实函数与隔离宿主',setup(b){b.onResolve({filter:/.*/},a=>mocks.has(a.path)?{path:a.path,namespace:'host'}:undefined);b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:mocks.get(a.path),loader:'js'}));}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const {runVisualReview}=module.exports;
reset();await runVisualReview('p','b',{modelId:'local::vision',sampleTimesSec:[0.1,1,2,3,4.8]});
assert.equal(q.selected,'local::vision','必须使用本次显式模型，不能改/依赖全局默认');
assert.equal(q.calls.length,1);assert.ok(q.calls[0].opts.signal);assert.equal(q.calls[0].messages[0].images.length,6);
assert.equal(q.project.visualReviews.length,1);let r=q.project.visualReviews[0];assert.equal(r.status,'reviewed');assert.equal(r.modelId,'local::vision');assert.equal(r.frames.length,6);assert.deepEqual(r.frames.filter(f=>f.segmentId==='b').map(f=>f.timeSec),[0.1,1,2,3,4.8]);assert.ok(r.frames.every(f=>f.assetId&&f.takeId&&f.contentHash));assert.ok(r.rawResponseText.includes('精细接触'));assert.ok(q.flushes>=2);assert.equal(q.project.directorSession.messages.at(-1).response.findings[0].frameIds[0],'current-2');
reset();const abort=new AbortController();abort.abort();await assert.rejects(runVisualReview('p','b',{modelId:'local::vision',signal:abort.signal}));assert.equal(q.calls.length,0);
reset();q.onFrame=()=>{q.project.scenes[0].segments[1].approvedTakeId='other'};await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/变化|采用|过期/);assert.equal(q.calls.length,0);
reset();q.onChat=()=>{q.project.scenes[0].segments[1].summary='用户新稿'};await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/变化|过期/);assert.equal(q.project.directorSession.messages.length,0);assert.equal(q.project.visualReviews[0].status,'rejected');assert.ok(q.project.visualReviews[0].rawResponseText);
reset();q.onChat=()=>{q.items[1].path='replaced.mp4'};await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/变化|过期/);assert.equal(q.project.directorSession.messages.length,0);
reset();q.project.scenes[0].segments[1].approvedTakeId=null;await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/采用/);assert.equal(q.calls.length,0);
reset();q.saveError=true;await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/保存/);assert.equal(q.calls.length,0);
reset();const old=host.chatStream;host.chatStream=async(...args)=>{q.calls.push(args);return{text:'无法判断',reasoning:''}};await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/结构|JSON|格式/);assert.equal(q.project.directorSession.messages.length,0);assert.equal(q.project.visualReviews[0].status,'rejected');host.chatStream=old;
reset();await assert.rejects(runVisualReview('p','b',{modelId:'local::vision',sampleTimesSec:[0,1,2,3,4,5,6,7,8]}),/抽帧|采样|范围/);assert.equal(q.calls.length,0);
for(const mutation of ['summary','cancel','save']){
 reset();const controller=new AbortController();q.onFlush=()=>{if(q.flushes!==3)return;if(mutation==='summary')q.project.scenes[0].segments[1].summary='最终保存期间用户新稿';else if(mutation==='cancel')controller.abort();else throw Error('最终保存失败')};
 await assert.rejects(runVisualReview('p','b',{modelId:'local::vision',signal:controller.signal}));assert.equal(q.project.directorSession.messages.length,0);assert.equal(q.project.visualReviews[0].status,'rejected');assert.ok(q.project.visualReviews[0].rawResponseText);if(mutation==='summary')assert.equal(q.project.scenes[0].segments[1].summary,'最终保存期间用户新稿');
}
reset();q.response={reply:'归属错误',findings:[{severity:'warning',category:'continuity',targetId:'a',evidence:'只引用当前镜却指给上一镜',suggestion:'重做',frameIds:['current-2'],confidence:0.5}]};await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/证据|格式/);assert.equal(q.project.visualReviews[0].status,'rejected');
reset();q.response={reply:'跨镜对照',findings:[{severity:'warning',category:'continuity',targetId:'a',evidence:'上一镜与本镜切点',suggestion:'检查接力',frameIds:['previous-1','current-1'],confidence:0.5}]};await runVisualReview('p','b',{modelId:'local::vision'});assert.equal(q.project.visualReviews[0].status,'reviewed');
reset();await runVisualReview('p','b',{modelId:'local::vision',ollamaNumPredict:8192});assert.equal(q.calls[0].opts.ollamaNumPredict,8192);assert.equal(q.project.visualReviews[0].request.ollamaNumPredict,8192);
for(const n of [0,31,16385,Infinity,32.5]){reset();await assert.rejects(runVisualReview('p','b',{modelId:'local::vision',ollamaNumPredict:n}),/token|上限/);assert.equal(q.calls.length,0);}
reset();host.chatStream=async()=>({text:'',reasoning:'隔离模拟而非真实思考'});await assert.rejects(runVisualReview('p','b',{modelId:'local::vision'}),/空正文/);assert.equal(q.project.visualReviews[0].status,'rejected');assert.equal(q.project.visualReviews[0].outputDiagnostics.responseCharacters,0);assert.equal(q.project.visualReviews[0].outputDiagnostics.reasoningCharacters,'隔离模拟而非真实思考'.length);assert.equal(q.project.visualReviews[0].rawResponseText,'');assert.ok(!JSON.stringify(q.project.visualReviews[0]).includes('隔离模拟而非真实思考'));host.chatStream=old;
console.log('PASS：真实导演函数显式模型/抽帧/版本与资产归属/取消/保存/畸形回包/无自动生成');
reset();q.project.scenes[0].segments[1].approvedTakeId=null;q.project.scenes[0].segments[1].takes[0].promptSnapshot='原完整H3请求，不是Root事后评价';
await runVisualReview('p','b',{modelId:'local::vision',candidateTakeId:'take-b',includePrevious:false,sampleTimesSec:[0.1,0.75,1.5,2.75,4.25]});
assert.equal(q.calls.length,1);assert.equal(q.calls[0].messages[0].images.length,5);assert.equal(q.project.scenes[0].segments[1].approvedTakeId,null);assert.equal(q.project.visualReviews[0].candidateTakeId,'take-b');assert.equal(q.project.visualReviews[0].includePrevious,false);assert.equal(JSON.parse(q.calls[0].messages[0].text).current.promptSnapshot,'原完整H3请求，不是Root事后评价');
reset();await assert.rejects(runVisualReview('p','b',{modelId:'local::vision',candidateTakeId:'foreign-take',includePrevious:false}),/待审|候选|指定/);assert.equal(q.calls.length,0);
reset();q.onChat=()=>{q.project.scenes[0].segments[0].summary='无关上一镜的新编辑'};await runVisualReview('p','b',{modelId:'local::vision',candidateTakeId:'take-b',includePrevious:false});assert.equal(q.calls.length,1);
reset();q.onFrame=()=>{q.project.scenes[0].segments[1].takes[0].promptSnapshot='迟到修改'};await assert.rejects(runVisualReview('p','b',{modelId:'local::vision',candidateTakeId:'take-b',includePrevious:false}),/变化/);assert.equal(q.calls.length,0);
console.log('PASS：未采用真实候选可显式审片且不批准；单镜排除无关上一镜；真实请求稿与候选身份变化守卫');
reset();const binding={candidateTakeId:'take-b',includePrevious:false},findings=[{severity:'blocker',category:'story',targetId:'b',evidence:'实际编号帧中动作尚未完成',suggestion:'定点返工',frameIds:['current-1'],confidence:.9},{severity:'warning',category:'prompt',targetId:'b',evidence:'票面未符合要求',suggestion:'检查',frameIds:['current-1'],confidence:.8}],raw=JSON.stringify({reply:'未通过',findings}),parent={schemaVersion:1,id:'old-real-format',projectId:'p',segmentId:'b',modelId:'local::vision',startedAt:1,status:'rejected',error:'旧分类白名单拒绝',sourceSignature:module.exports.directorVisualReviewSourceSnapshot('p','b',binding),scope:'sampled-still-frames',...binding,frames:[{id:'current-1',segmentId:'b',takeId:'take-b',assetId:'b',timeSec:1,durationSec:5,contentHash:'fixture'}],request:{system:'原协议含story/prompt',user:'原请求'},rawResponseText:raw};
q.project.visualReviews=[parent];const frozen=JSON.stringify(parent),recovered=await module.exports.revalidateDirectorVisualReview('p',parent.id);assert.equal(q.calls.length,0);assert.equal(recovered.sourceReviewId,parent.id);assert.equal(recovered.status,'reviewed');assert.equal(JSON.stringify(parent),frozen);assert.equal(q.project.visualReviews.length,2);assert.equal((await module.exports.revalidateDirectorVisualReview('p',parent.id)).id,recovered.id);assert.equal(q.project.visualReviews.length,2);assert.throws(()=>module.exports.parseDirectorVisualReviewResponse(JSON.stringify({reply:'x',findings:[{...findings[0],category:'finance'}]}),parent.frames),/证据|格式/);
if(process.argv[3]){const actual=JSON.parse(await readFile(process.argv[3],'utf8')).reviews[0],actualResponse=module.exports.parseDirectorVisualReviewResponse(actual.rawResponseText,actual.frames);assert.equal(actualResponse.findings.length,4);assert(actualResponse.findings.some(f=>f.category==='story'&&f.severity==='blocker'));console.log('PASS：本次真实被拒1858字回包原文重放通过；4条事实/原帧ID不改写，未知分类仍拒绝。0新模型。');}
console.log('PASS：本地重验新增派生回执、旧拒绝原包不变、幂等且零模型；同一导演分类合同贯通。');

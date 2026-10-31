// 真实语音状态机；只替换浏览器录音设备、模型服务和应用存储，不调用收费模型。
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const q = { draft: '', epoch: 0, modelId: 'selected-chat', conversationId: 'conversation', messages: [], errors: [], transcript: '幫我做一張海報。', reply: '帮我做一张海报。', requests: [], stops: 0 };
q.setDraft = v => { q.draft = v; };
globalThis.__voiceQa = q;
const mocks = {
  './stores/agentStore': 'export const useAgent={getState:()=>globalThis.__voiceQa,subscribe:()=>()=>{}};',
  './stores/settingsStore': 'export const resolveModelCard=(role,key)=>({id:key??role,model:role,name:role,protocol:"openai"});',
  './stores/uiStore': 'export const pushError=(...e)=>globalThis.__voiceQa.errors.push(e);export const toast=pushError;',
  './agentEngine': 'export const sendAgentMessage=async()=>{globalThis.__voiceQa.onSend?.();};',
  './services/asr': 'export const transcribe=async(card,req)=>{const q=globalThis.__voiceQa;q.asrReq=req;return q.transcript;};',
  './services/audioGen': 'export const generateAudio=async()=>"";',
  './services/llm': 'export const chatStream=async(card,msgs,opts)=>{const q=globalThis.__voiceQa;q.requests.push({card,msgs,opts});if(q.chatPending)return q.chatPending;return {text:q.reply,reasoning:""};};',
  './utils': 'export const errMsg=e=>String(e.message??e);',
};
let now = 0, level = 0, nextFrame;
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
globalThis.requestAnimationFrame = fn => { nextFrame = fn; return 1; };
globalThis.cancelAnimationFrame = () => { nextFrame = null; };
Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } }, configurable: true });
globalThis.AudioContext = class { createAnalyser() { return { fftSize: 1024, getByteTimeDomainData(buf) { buf.fill(level ? 160 : 128); } }; } createMediaStreamSource() { return { connect() {} }; } async resume() {} async close() {} };
globalThis.MediaRecorder = class {
  static isTypeSupported() { return true; }
  state = 'inactive'; mimeType = 'audio/webm';
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; q.stops++; queueMicrotask(() => { this.ondataavailable?.({data:new Blob(['tail'])});this.onstop?.(); }); }
};
const flush = async () => { for(let i=0;i<15;i++) await Promise.resolve(); };
const tick = async (ms, loud) => { now += ms;level=loud;const f=nextFrame;nextFrame=null;f?.();await flush(); };
const dir=await mkdtemp(join(tmpdir(),'momo-voice-'));
try {
 const result=await build({stdin:{contents:'export * from "./src/core/voiceChat";export * from "./src/core/voiceDraft";export * from "./src/core/voiceText";export * from "./src/core/stores/voiceDraftStore";',resolveDir:resolve('.'),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离外部服务',setup(b){b.onResolve({filter:/.*/},a=>a.importer.includes('src\\core')||a.importer.includes('src/core') ? Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'mock'}:undefined:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const file=join(dir,'voice.cjs');await writeFile(file,result.outputFiles[0].contents);const voice=require(file);
 const run=voice.voiceInputOnce();await flush();await tick(100,true);await tick(1500,false);
 assert.equal(voice.voiceState().phase,'listening','单次长段听写不应因思考停顿自动结束');
 assert.equal(q.stops,0,'结束按钮之前保留完整录音');
 voice.finishVoiceInput();await run;
 assert.equal(q.draft,'帮我做一张海报。');
 assert.ok(q.asrReq.hint.includes('简体中文'));
 assert.equal(q.requests[0].card.id,'selected-chat');
 assert.equal(q.asrReq.audio.size,4,'必须等待 stop 事件后的最后音频块');
 console.log('通过：长段听写停顿、明确结束、当前模型纠错、简体与完整尾音。');
 assert.equal(voice.useVoiceDraft.getState().draft.raw,'幫我做一張海報。');
 voice.applyVoiceDraft('raw');assert.equal(q.draft,'幫我做一張海報。');
 voice.applyVoiceDraft('polished');assert.equal(q.draft,'帮我做一张海报。');
 const record=async()=>{const promise=voice.voiceInputOnce();await flush();await tick(600,true);voice.finishVoiceInput();await flush();return {promise};};
 await (await record()).promise;
 assert.equal(q.draft,'帮我做一张海报。','重录相同句不重复追加');
 assert.equal(voice.normalizeVoiceText('請做一張紅色海報。请做一张红色海报。不要藍色。'),'请做一张红色海报。不要蓝色。');
 assert.equal(voice.normalizeVoiceText('做一张海报。做两张海报。'),'做一张海报。做两张海报。');
 assert.equal(voice.normalizeVoiceText('不要，不要蓝色。'),'不要，不要蓝色。','短否定不当作识别重复删除');
 console.log('通过：繁简完整转换、相同录音不追加、原稿恢复及保守完整句去重。');

 q.draft='我已有的设计要求';q.transcript='背景使用暖色';q.reply='背景使用暖色。';
 let resolveChat;
 q.chatPending=new Promise(resolve=>{resolveChat=resolve;});
 const edited=await record();assert.equal(voice.voiceState().phase,'polishing');
 q.draft='在途人工修改了数字 1280';resolveChat({text:q.reply,reasoning:''});q.chatPending=null;await edited.promise;
 assert.equal(q.draft,'在途人工修改了数字 1280','整理结果不得覆盖人工输入');
 voice.applyVoiceDraft('polished');assert.equal(q.draft,'在途人工修改了数字 1280\n背景使用暖色。');
 voice.applyVoiceDraft('raw');assert.equal(q.draft,'在途人工修改了数字 1280\n背景使用暖色','恢复仅替换本轮听写');
 console.log('通过：异步整理不覆盖人工编辑，显式采用追加，恢复保留人工内容。');

 q.draft='取消前的输入';q.chatPending=new Promise(resolve=>{resolveChat=resolve;});
 const canceled=await record();voice.stopVoiceCall();resolveChat({text:'迟到的结果',reasoning:''});q.chatPending=null;await canceled.promise;
 assert.equal(q.draft,'取消前的输入');assert.equal(voice.useVoiceDraft.getState().draft.raw,'背景使用暖色');
 assert.equal(voice.useVoiceDraft.getState().draft.status,'ready');
 q.chatPending=Promise.reject(new Error('离线'));q.chatPending.catch(()=>{});
 await (await record()).promise;q.chatPending=null;
 assert.equal(q.draft,'取消前的输入\n背景使用暖色');assert.ok(voice.useVoiceDraft.getState().draft.warning.includes('保留'));
 console.log('通过：取消后迟到结果无效，离线整理保留识别原文与简体草稿。');

 assert.ok(voice.voiceCorrectionIssue('宽度 1280，不要蓝色。','宽度 1920，不要蓝色。'));
 assert.ok(voice.voiceCorrectionIssue('宽度 1280，不要蓝色。','宽度 1280，要蓝色。'));
 assert.ok(voice.voiceCorrectionIssue('不要蓝色，只保留人物。','不要红色，只保留人物。'));
 assert.equal(voice.voiceCorrectionIssue('第一张宽度1280，不要蓝色。背景用暖色。','第一张宽度1280，不要蓝色。\n背景用暖色。'),undefined);
 q.transcript='宽度1280，不要蓝色。';q.reply='宽度1920，要蓝色。';q.draft='';await(await record()).promise;
 assert.equal(q.draft,'宽度1280，不要蓝色。','模型篡改数字/否定则拒收整理稿');
 q.transcript='背景使用暖色';q.reply='<think>用户也许还想补充数字99</think>背景使用暖色。';q.draft='';await(await record()).promise;
 assert.equal(q.draft,'背景使用暖色。','整理只能采用最终正文，不能把思考写入输入框');
 console.log('通过：数字、否定对象和限制条件改变时拒收，长段分行保持条件。');

 const structuredRaw='幫我做三張海報，尺寸1280×720。風格使用賽博朋克。保留產品標誌，不要添加人物。背景偏深藍，文字只用白色。預算最多100元。';
 const structuredReply='需求：\n- 帮我做三张海报，尺寸1280×720。\n风格：\n- 风格使用赛博朋克。\n- 背景偏深蓝。\n限制：\n- 保留产品标志，不要添加人物。\n- 文字只用白色。\n- 预算最多100元。';
 assert.equal(voice.voiceCorrectionIssue(structuredRaw,structuredReply),undefined,'无编号项目符号与对应分组不应被当作限制条件改写');
 q.draft='';q.transcript=structuredRaw;q.reply=structuredReply;await(await record()).promise;
 assert.equal(q.draft,structuredReply,'真实听写链应采用结构化整理结果');
 assert.equal(voice.useVoiceDraft.getState().draft.raw,structuredRaw,'结构化整理必须保留完整识别原文');
 voice.applyVoiceDraft('raw');assert.equal(q.draft,structuredRaw);
 voice.applyVoiceDraft('polished');assert.equal(q.draft,structuredReply);
 assert.ok(voice.voiceCorrectionIssue(structuredRaw,structuredReply.replace('100元','120元')),'项目符号不能绕过数字保护');
 assert.ok(voice.voiceCorrectionIssue(structuredRaw,structuredReply.replace('不要添加人物','不要添加产品')),'项目符号不能绕过否定对象保护');
 assert.ok(voice.voiceCorrectionIssue(structuredRaw,structuredReply.replace('- 预算','1. 预算')),'自动编号增加的数字必须拒收');
 assert.equal(voice.voiceCorrectionIssue('位移-10像素，只保留人物。','- 位移-10像素。\n• 只保留人物。'),undefined,'移除纯格式符号时不得删除数字负号');
 assert.ok(voice.voiceCorrectionIssue('位移-10像素，只保留人物。','- 位移10像素。\n• 只保留人物。'),'负号仍属于严格数字保护');
 console.log('通过：长段需求按无编号项目符号结构化，原文可恢复，数字与否定保护保持严格。');

 q.draft='旧会话';q.chatPending=new Promise(resolve=>{resolveChat=resolve;});
 const switched=await record();q.epoch++;q.conversationId='new-conversation';q.draft='新会话草稿';resolveChat({text:q.reply,reasoning:''});q.chatPending=null;await switched.promise;
 assert.equal(q.draft,'新会话草稿');assert.equal(voice.applyVoiceDraft('raw'),false,'旧会话原文不可污染新会话');
 q.transcript='不要';q.reply='确认';q.resolver=()=>{};q.draft='';const chatCount=q.requests.length;
 q.onSend=()=>{assert.equal(q.draft,'不要');voice.stopVoiceCall();};
 await voice.startVoiceCall();await tick(600,true);await tick(1500,false);await flush();
 assert.equal(q.requests.length,chatCount,'挂起确认不可经过生成式纠错');
 assert.equal(voice.voiceState().phase,'idle');
 q.resolver=null;q.draft='人工写到一半的内容';q.transcript='背景使用暖色';q.reply='背景使用暖色';
 q.onSend=()=>voice.stopVoiceCall();
 await voice.startVoiceCall();await tick(600,true);await tick(1500,false);await flush();
 assert.equal(q.draft,'人工写到一半的内容','通话也不可覆写已有人工草稿');
 assert.equal(voice.voiceState().phase,'idle','需人工处理草稿冲突时停止自动通话');
 assert.equal(voice.useVoiceDraft.getState().draft.raw,'背景使用暖色');
 console.log('通过：切换会话隔离旧结果，连续通话确认/取消原意保持。');
} finally { await rm(dir,{recursive:true,force:true}); }

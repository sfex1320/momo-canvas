const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 原Store + 原persist；只替换Tauri文件IPC，用真实临时JSON证明冷加载行为，不调用模型或用户App。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const project=resolve(process.argv.find(x=>x.startsWith('--project='))?.slice(10)??fileURLToPath(new URL('..',import.meta.url)));
const dependencyRoot=existsSync(join(project,'node_modules/vite'))?project:process.cwd();
const require=createRequire(join(dependencyRoot,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const output=resolve(process.argv.find(x=>x.startsWith('--out='))?.slice(6)??join(agentEvidenceDir('conversation-journal')));
const baseline=process.argv.find(x=>x.startsWith('--baseline='))?.slice(11),onlyContent=process.argv.includes('--only-content'),match=process.argv.find(x=>x.startsWith('--match='))?.slice(8);
await mkdir(output,{recursive:true});
const rows=[];
globalThis.window={...(()=>{const events=new EventTarget();return{addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events)}})(),__TAURI_INTERNALS__:{}};
const journalSymbol=Symbol.for('momo.agent-conversation-journal.v1');
async function fixture(name){
 if(globalThis[journalSymbol])globalThis[journalSymbol].owner={};delete globalThis[journalSymbol];
 const dir=await mkdtemp(join(output,name+'-'));
 const host={dir,writes:[],failSave:false,readGate:null,saveGate:null};
 class LazyStore{
  constructor(file){this.file=file;this.values={};}
  async get(key){let book;try{book=JSON.parse(await readFile(join(dir,this.file),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}const value=book[key];if(host.readGate&&this.file==='agent-conversation.json'){const gate=host.readGate;host.readGate=null;gate.enter();await gate.promise;}return structuredClone(value);}
  async set(key,value){this.values[key]=structuredClone(value);}
  async save(){if(host.saveGate&&this.file==='agent-conversation.json'){const gate=host.saveGate;host.saveGate=null;gate.enter();await gate.promise;}if(host.failSave&&this.file==='agent-conversation.json')throw Error('测试磁盘不可写');let stored={};try{stored=JSON.parse(await readFile(join(dir,this.file),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}await writeFile(join(dir,this.file),JSON.stringify({...stored,...this.values}));host.writes.push(this.file);}
 }
 host.LazyStore=LazyStore;globalThis.__journalFileHost=host;
 const load=async(engine=false)=>{
  // 复用原路由验收已有外部端口；保留真实Store、真实persist与真实引擎函数。
  let mocks={};if(engine){const ts=require('typescript'),source=ts.createSourceFile('routing.mjs',await readFile(join(project,'scripts/test-agent-routing.mjs'),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);let expression;function find(n){if(ts.isVariableDeclaration(n)&&n.name.getText(source)==='mocks')expression=n.initializer.getText(source);ts.forEachChild(n,find);}find(source);assert.ok(expression);mocks=new Function('return ('+expression+')')();delete mocks['./stores/agentStore'];delete mocks['./utils'];}
  const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/stores/agentStore.ts';"+(engine?"export {sendAgentMessage,sendSideChat} from './src/core/agentEngine.ts';":''),resolveDir:project},bundle:true,write:false,format:'cjs',platform:'node',nodePaths:[join(dependencyRoot,'node_modules')],plugins:[{name:'仅隔离原路由外部端口与Tauri文件IPC',setup(b){if(baseline)b.onLoad({filter:/[\\/]stores[\\/]agentStore\.ts$/},async()=>({contents:await readFile(resolve(project,baseline,'agentStore.ts'),'utf8'),loader:'ts'}));b.onResolve({filter:/^\./},a=>a.importer.endsWith('agentEngine.ts')&&mocks[a.path]?{path:a.path,namespace:'engine-port'}:undefined);b.onLoad({filter:/.*/,namespace:'engine-port'},a=>({contents:mocks[a.path],loader:'js'}));b.onResolve({filter:/^@tauri-apps\/plugin-store$/},()=>({path:'file-ipc',namespace:'qa'}));b.onLoad({filter:/.*/,namespace:'qa'},()=>({contents:'export const LazyStore=globalThis.__journalFileHost.LazyStore;',loader:'js'}));}}]});
  const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);return m.exports;
 };
 const cold=async()=>{if(globalThis[journalSymbol])globalThis[journalSymbol].owner={};delete globalThis[journalSymbol];return load();};
 return {host,load,cold,async disk(file='agent-conversation.json'){return JSON.parse(await readFile(join(dir,file),'utf8'));},async seed(value,file='agent-conversation.json'){await writeFile(join(dir,file),JSON.stringify({v1:value}));}};
}
const tick=()=>new Promise(r=>setImmediate(r));
async function flush(api){if(api.flushAgentConversation)await api.flushAgentConversation();else await tick();}
async function test(name,fn){if(onlyContent&&rows.length||match&&!name.includes(match))return;try{await fn();rows.push({name,pass:true});console.log('通过：'+name);}catch(e){rows.push({name,pass:false,error:e.stack});console.log('失败：'+name+' — '+e.message);}}
function gate(){let release,enter;const promise=new Promise(r=>release=r),entered=new Promise(r=>enter=r);return {promise,entered,release,enter};}
async function populated(f){const api=await f.load();await api.useAgent.getState().initPrefs();api.useAgent.getState().pushUser('原有效检查点',[]);await flush(api);return api;}
await test('原Store已发送正文、完整媒体、摘要和run引用通过真实JSON冷加载恢复',async()=>{
 const f=await fixture('content'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();
 s.pushUser('主角阿青，保持蓝色雨衣',['data:image/png;base64,aGVsbG8=']);const id=s.beginAssistant();s.updateMsg(id,{text:'已生成夜景',agentRunId:'run-original',results:[{kind:'image',src:'http://asset.localhost/C%3A%5Cassets%5Cblue.png',prompt:'阿青夜景'},{kind:'video',src:'https://media.example.test/clip.mp4',prompt:'继续蓝雨衣'}]});s.setSummary('阿青穿蓝色雨衣',1);await flush(api);
 const reloaded=await f.cold();await reloaded.useAgent.getState().initPrefs();const r=reloaded.useAgent.getState();assert.equal(r.messages.length,2,'已发送的两条正文在重启后丢失');assert.equal(r.messages[0].text,'主角阿青，保持蓝色雨衣');assert.deepEqual(r.messages[0].images,['data:image/png;base64,aGVsbG8=']);assert.equal(r.messages[1].agentRunId,'run-original');assert.equal(r.messages[1].results[1].src,'https://media.example.test/clip.mp4');assert.equal(r.summary,'阿青穿蓝色雨衣');assert.equal(r.summaryUpto,1);assert.equal(r.running,false);assert.equal(r.conversationId,s.conversationId);assert.ok(!(await readFile(join(f.host.dir,'agent-prefs.json'),'utf8')).includes('主角阿青'));
});
await test('运行中确认和步骤冷加载只显示中断历史，不恢复旧授权或思考正文',async()=>{
 const f=await fixture('interrupted'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();s.setDraft('未发送的私有草稿');s.addAttachments(['data:image/png;base64,bm90c2VudA==']);s.pushUser('开始制作',[]);const id=s.beginAssistant();s.updateMsg(id,{text:'已完成前半段',reasoning:'隐藏思考正文'});s.addStep(id,'think','不能保存的think正文');s.addStep(id,'image','正在生成原镜头');api.useAgent.setState({running:true});void s.askQuestion(id,'允许采用原镜头吗？',['采用','取消']);await flush(api);const raw=await readFile(join(f.host.dir,'agent-conversation.json'),'utf8');for(const hidden of ['隐藏思考正文','不能保存的think正文','未发送的私有草稿','bm90c2VudA==','resolver'])assert.ok(!raw.includes(hidden),hidden);
 const next=await f.cold();await next.useAgent.getState().initPrefs();const n=next.useAgent.getState(),m=n.messages[1];assert.equal(n.running,false);assert.equal(n.resolver,null);assert.equal(n.draft,'');assert.deepEqual(n.attachments,[]);assert.equal(m.question,undefined);assert.match(m.text,/允许采用原镜头/);assert.match(m.text,/中断/);assert.equal(m.steps[0].status,'error');n.answer(id,'采用');assert.equal(n.messages[1].question,undefined);
});
await test('已回答决定仅作为历史文本保存，不成为新一轮确认',async()=>{
 const f=await fixture('answered'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();s.pushUser('检查原结果',[]);const id=s.beginAssistant();const p=s.askQuestion(id,'保留哪一版？',['甲','乙']);s.answer(id,'甲');assert.equal(await p,'甲');await flush(api);const next=await f.cold();await next.useAgent.getState().initPrefs();assert.match(next.useAgent.getState().messages[1].text,/历史回答/);assert.match(next.useAgent.getState().messages[1].text,/甲/);assert.equal(next.useAgent.getState().messages[1].question,undefined);assert.equal(next.useAgent.getState().resolver,null);
});
await test('旧偏好无会话文件正常迁移，模型选择和预算不改且正文不混入偏好',async()=>{
 const f=await fixture('legacy');await f.seed({conversationId:'old-chat',modelId:'old::chat',imageModelId:'old::image',videoModelId:'old::video',webSearch:false,thinkingOn:false},'agent-prefs.json');const api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();assert.equal(s.conversationId,'old-chat');assert.equal(s.modelId,'old::chat');assert.equal(s.imageModelId,'old::image');assert.equal(s.videoModelId,'old::video');assert.equal(s.webSearch,false);assert.equal(s.thinkingOn,false);assert.deepEqual(s.messages,[]);assert.equal(s.running,false);assert.ok(!f.host.writes.includes('agent-conversation.json'));s.pushUser('迁移后的正文',[]);await flush(api);assert.ok(!(await readFile(join(f.host.dir,'agent-prefs.json'),'utf8')).includes('迁移后的正文'));assert.equal((await f.disk()).v1.messages[0].text,'迁移后的正文');
});
await test('坏JSON、未知版本、错误摘要下标关闭保存且clear不覆盖原文件',async()=>{
 for(const variant of ['json','version','index','type','duplicate','extra']){const f=await fixture('corrupt-'+variant);const api=await populated(f);const original=await f.disk();if(variant==='json')await writeFile(join(f.host.dir,'agent-conversation.json'),'{坏JSON');else {const record=original.v1;if(variant==='version')record.schemaVersion=2;if(variant==='index'){record.summary='摘要';record.summaryUpto=99;}if(variant==='type')record.messages[0].time='昨日';if(variant==='duplicate')record.messages.push(structuredClone(record.messages[0]));if(variant==='extra')record.messages[0].question={text:'坏记录旧授权',answer:'确认',options:[]};await f.seed(record);}const bytes=await readFile(join(f.host.dir,'agent-conversation.json'));const next=await f.cold();await next.useAgent.getState().initPrefs();assert.ok(next.useAgent.getState().conversationError);next.useAgent.getState().clear();await assert.rejects(flush(next),/检查点/);assert.deepEqual(await readFile(join(f.host.dir,'agent-conversation.json')),bytes);void api;}
});
await test('加载等待期间清空或新消息优先，不被旧快照复活',async()=>{
 for(const mutation of ['clear','message']){const f=await fixture('init-'+mutation);await populated(f);f.host.readGate=gate();const g=f.host.readGate,next=await f.cold(),init=next.useAgent.getState().initPrefs();await g.entered;if(mutation==='clear')next.useAgent.getState().clear();else next.useAgent.getState().pushUser('加载时新发送',[]);const newId=next.useAgent.getState().conversationId;g.release();await init;await flush(next);assert.equal(next.useAgent.getState().conversationId,newId);assert.deepEqual(next.useAgent.getState().messages.map(m=>m.text),mutation==='clear'?[]:['加载时新发送']);assert.equal((await f.disk()).v1.conversationId,newId);}
});
await test('旧写入等待期间clear串行收尾，最终JSON为新空会话',async()=>{
 const f=await fixture('clear-write'),api=await populated(f);f.host.saveGate=gate();const g=f.host.saveGate;api.useAgent.getState().pushUser('晚到旧稿',[]);const old=flush(api);await g.entered;api.useAgent.getState().clear();const newId=api.useAgent.getState().conversationId,pending=flush(api);g.release();await Promise.all([old,pending]);const record=(await f.disk()).v1;assert.equal(record.conversationId,newId);assert.deepEqual(record.messages,[]);const next=await f.cold();await next.useAgent.getState().initPrefs();assert.equal(next.useAgent.getState().conversationId,newId);assert.deepEqual(next.useAgent.getState().messages,[]);
});
await test('反复初始化不把加载后的新正文回滚到初始快照',async()=>{
 const f=await fixture('init-once');await populated(f);const api=await f.cold();await api.useAgent.getState().initPrefs();api.useAgent.getState().pushUser('载入之后的新正文',[]);await flush(api);await api.useAgent.getState().initPrefs();assert.deepEqual(api.useAgent.getState().messages.map(m=>m.text),['原有效检查点','载入之后的新正文']);
});
await test('HMR新实例继承未落盘有效内容，旧实例晚写不能覆盖新会话',async()=>{
 const f=await fixture('hmr'),api=await populated(f);api.useAgent.getState().pushUser('尚未debounce的内容',[]);const next=await f.load();await next.useAgent.getState().initPrefs();assert.equal(next.useAgent.getState().messages[1].text,'尚未debounce的内容');await flush(next);f.host.saveGate=gate();const g=f.host.saveGate;next.useAgent.getState().pushUser('旧实例写到一半',[]);const stale=flush(next);stale.catch(()=>{});await g.entered;const newest=await f.load();newest.useAgent.getState().clear();const newId=newest.useAgent.getState().conversationId,pending=newest.useAgent.getState().initPrefs();g.release();await pending;await assert.rejects(stale,/检查点/);await flush(newest);next.useAgent.getState().pushUser('过期实例又修改',[]);await assert.rejects(flush(next),/检查点/);assert.equal((await f.disk()).v1.conversationId,newId);assert.deepEqual((await f.disk()).v1.messages,[]);
});
await test('流式一百次更新合并，最终flush持久完整最后正文',async()=>{
 const f=await fixture('stream'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();s.pushUser('生成正文',[]);const id=s.beginAssistant();for(let i=1;i<=100;i++)s.updateMsg(id,{text:'完整内容'.repeat(i)});await flush(api);assert.equal((await f.disk()).v1.messages[1].text,'完整内容'.repeat(100));assert.ok(f.host.writes.filter(x=>x==='agent-conversation.json').length<=2);assert.deepEqual([...new Set(f.host.writes)].sort(),['agent-conversation.json','agent-prefs.json']);
});
await test('暂态blob或明显凭据不伪装可恢复，失败保留上一完整检查点',async()=>{
 for(const media of ['blob:http://localhost/transient','https://user:secret@example.test/image.png','https://example.test/image.png?api_key=privateKeyValue123456']){const f=await fixture('unsafe-media'),api=await populated(f),before=await readFile(join(f.host.dir,'agent-conversation.json'));api.useAgent.getState().pushUser('新增图片',[media]);await assert.rejects(flush(api),/检查点/);assert.ok(api.useAgent.getState().conversationError);assert.deepEqual(await readFile(join(f.host.dir,'agent-conversation.json')),before);}
});
await test('持续流式未结束也定期保存真实中间检查点，最终flush完整',async()=>{
 const f=await fixture('periodic'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();s.pushUser('长正文',[]);const id=s.beginAssistant();api.useAgent.setState({running:true});let midway;
 for(let i=1;i<=35;i++){s.updateMsg(id,{text:'流式正文'+i});await new Promise(r=>setTimeout(r,40));if(i===30){try{midway=await f.disk();}catch{}}}
 assert.ok(midway?.v1.messages[1].text.startsWith('流式正文'),'持续更新超过1秒却没有任何真实中间检查点');assert.ok(f.host.writes.filter(x=>x==='agent-conversation.json').length<=10,'不能每token落盘');api.useAgent.setState({running:false});await flush(api);assert.equal((await f.disk()).v1.messages[1].text,'流式正文35');assert.ok(!(await f.disk()).v1.messages[1].interrupted);
});
await test('保存失败在真实引擎模型前阻断；成功本轮结束等待JSON持久化',async()=>{
 const f=await fixture('engine');globalThis.__qa={requests:[],chats:0,errors:[],card:{id:'test',model:'test-chat',name:'隔离模型',protocol:'openai'},board:{getState:()=>({activeId:'board',nodes:[],boards:{}})}};const api=await f.load(true);globalThis.__qa.agent=api.useAgent;await api.useAgent.getState().initPrefs();api.useAgent.setState({webSearch:false,draft:'确认风格'});f.host.failSave=true;await api.sendAgentMessage();assert.equal(globalThis.__qa.chats,0,'保存失败不能请求模型');assert.ok(globalThis.__qa.errors.length);assert.equal(api.useAgent.getState().running,false);f.host.failSave=false;globalThis.__qa.partial='普通对话回复';api.useAgent.getState().setDraft('继续讨论蓝色');await api.sendSideChat();assert.equal(globalThis.__qa.chats,1);const record=(await f.disk()).v1;assert.equal(record.messages.at(-1).text,'普通对话回复');assert.ok(!record.messages.at(-1).interrupted);assert.equal(api.useAgent.getState().conversationError,undefined);
});
await test('真实引擎前置保存等待时clear，不发送旧目标模型调用或复活旧消息',async()=>{
 const f=await fixture('engine-clear');globalThis.__qa={requests:[],chats:0,errors:[],card:{id:'test',model:'test-chat',name:'隔离模型',protocol:'openai'},board:{getState:()=>({activeId:'board',nodes:[],boards:{}})}};const api=await f.load(true);globalThis.__qa.agent=api.useAgent;await api.useAgent.getState().initPrefs();api.useAgent.setState({webSearch:false,draft:'旧会话目标'});f.host.saveGate=gate();const g=f.host.saveGate,p=api.sendSideChat();await g.entered;api.useAgent.getState().clear();const id=api.useAgent.getState().conversationId;g.release();await p;await flush(api);assert.equal(globalThis.__qa.chats,0);assert.equal((await f.disk()).v1.conversationId,id);assert.deepEqual((await f.disk()).v1.messages,[]);assert.equal(api.useAgent.getState().running,false);
});
await test('视频附件正文冷恢复保留地址名称时长，草稿视频不落盘',async()=>{
 const f=await fixture('video-journal'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState(),clip={kind:'video',src:'http://asset.localhost/G%3A%5Cassets%5Cclip.mp4',name:'海浪.mp4',dur:5.5};s.addMediaAttachments([clip,clip]);assert.deepEqual(api.useAgent.getState().mediaAttachments,[clip]);s.pushUser('按这个动作制作视频',[],api.useAgent.getState().mediaAttachments);s.addMediaAttachments([{kind:'video',src:'https://example.test/private-draft.mp4',name:'未发送视频'}]);await flush(api);const raw=await readFile(join(f.host.dir,'agent-conversation.json'),'utf8');assert.ok(!raw.includes('private-draft'));const next=await f.cold();await next.useAgent.getState().initPrefs();assert.deepEqual(next.useAgent.getState().messages[0].media,[clip]);assert.deepEqual(next.useAgent.getState().mediaAttachments,[]);assert.deepEqual(next.useAgent.getState().messages[0].images,undefined);
});
await test('视频附件上限、去重、删除与清空不改变图片附件语义',async()=>{
 const f=await fixture('video-draft'),api=await f.load();await api.useAgent.getState().initPrefs();const s=api.useAgent.getState();s.addMediaAttachments(Array.from({length:4},(_,i)=>({kind:'video',src:'https://example.test/'+i+'.mp4',name:'视频'+i})));assert.equal(api.useAgent.getState().mediaAttachments.length,3);s.removeMediaAttachment(1);assert.deepEqual(api.useAgent.getState().mediaAttachments.map(m=>m.name),['视频0','视频2']);s.addAttachments(['image-1','image-1']);assert.deepEqual(api.useAgent.getState().attachments,['image-1']);s.clear();assert.deepEqual(api.useAgent.getState().mediaAttachments,[]);assert.deepEqual(api.useAgent.getState().attachments,[]);
});
await test('视频附件拒绝临时地址和错误类型，失败保留上一完整对话',async()=>{
 for(const item of [{kind:'video',src:'blob:temporary',name:'临时视频'},{kind:'video',src:'data:video/mp4;base64,AAAA',name:'编码视频'},{kind:'audio',src:'https://example.test/a.mp3',name:'音频'},{kind:'video',src:'https://example.test/a.mp4',name:'坏时长',dur:-1}]){const f=await fixture('bad-video'),api=await populated(f),before=await readFile(join(f.host.dir,'agent-conversation.json'));assert.throws(()=>api.useAgent.getState().addMediaAttachments([item]),/视频/);api.useAgent.getState().pushUser('错误媒体',[],[item]);await assert.rejects(flush(api),/检查点/);assert.deepEqual(await readFile(join(f.host.dir,'agent-conversation.json')),before);}
});
await test('助手宽度旧偏好默认400，范围规范且冷恢复和提前调整不被覆盖',async()=>{
 const legacy=await fixture('width-legacy');await legacy.seed({modelId:'test::chat'},'agent-prefs.json');const old=await legacy.load();await old.useAgent.getState().initPrefs();assert.equal(old.useAgent.getState().panelWidth,400);
 for(const [input,expected] of [[320,320],[720,720],[1,320],[900,720],[NaN,400]]){const f=await fixture('width-'+String(input)),api=await f.load();await api.useAgent.getState().initPrefs();api.useAgent.getState().setPanelWidth(input);await flush(api);const next=await f.cold();await next.useAgent.getState().initPrefs();assert.equal(next.useAgent.getState().panelWidth,expected);}
 const early=await fixture('width-early');await early.seed({panelWidth:720},'agent-prefs.json');const api=await early.load();api.useAgent.getState().setPanelWidth(360);await api.useAgent.getState().initPrefs();assert.equal(api.useAgent.getState().panelWidth,360);await flush(api);
});
if (!baseline) await test('两个画布各自保存多条对话，重开恢复原选项并保留旧对话', async () => {
 const f = await fixture('canvas-history'), api = await populated(f);
 const scope = boardId => ({ workspace: 'local', boardId, check() {}, showLegacy: true });
 const current = store => store.useAgent.getState();
 await api.openAgentCanvasConversation(scope('boardA'));
 assert.deepEqual(current(api).messages, []);
 assert.equal(current(api).legacyMessages[0].text, '原有效检查点');
 current(api).pushUser('画布 A 的第一条对话', []);
 const first = current(api).conversationId;
 await flush(api);
 await api.startNewAgentConversation();
 const second = current(api).conversationId;
 current(api).pushUser('画布 A 的第二条对话', []);
 const answer = current(api).beginAssistant();
 api.useAgent.setState({ running: true });
 await api.openAgentCanvasConversation(scope('boardB'));
 current(api).updateMsg(answer, { text: '迟到的旧回复' });
 assert.deepEqual(current(api).messages, []);
 current(api).pushUser('画布 B 的私有内容', []);
 await flush(api);
 await api.openAgentCanvasConversation(scope('boardA'));
 assert.equal(current(api).conversationId, second);
 assert.match(current(api).messages.at(-1).text, /中断/);
 assert.doesNotMatch(current(api).messages.at(-1).text, /迟到的旧回复/);
 await api.selectAgentConversation(first);
 const cold = await f.cold();
 await cold.openAgentCanvasConversation(scope('boardA'));
 assert.equal(current(cold).conversationId, first);
 assert.equal(current(cold).messages[0].text, '画布 A 的第一条对话');
 assert.equal(current(cold).conversations.length, 2);
 await cold.openAgentCanvasConversation(scope('boardB'));
 assert.equal(current(cold).messages[0].text, '画布 B 的私有内容');
 assert.equal(current(cold).conversations.length, 1);
 assert.equal((await f.disk()).v1.messages[0].text, '原有效检查点');
});
await writeFile(join(output,'result.json'),JSON.stringify({passed:rows.filter(x=>x.pass).length,failed:rows.filter(x=>!x.pass).length,rows,newModelCalls:0,realFilesystem:true},null,2));
if(rows.some(x=>!x.pass))process.exitCode=1;

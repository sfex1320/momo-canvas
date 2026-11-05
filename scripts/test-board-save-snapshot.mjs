// 捕获异步深走读到新状态、strict 被新请求丢弃、非活动画布重复遍历等回归。
import assert from 'node:assert/strict';
import {blobHost,saveHost,fixture,dataURL,deferred,report,digest} from './p10d1-save-harness.mjs';
const checks=[];
async function check(name,fn){try{await fn();checks.push({name,ok:true});}catch(e){checks.push({name,ok:false,error:e.stack?.slice(0,1400)});process.exitCode=1;}}
await check('多画布与归档输出逐字节等于保留的旧算法，hydrate/map 不变',async()=>{
 const shape=fixture(),old=await saveHost(await blobHost({phase:'before'}),{initial:structuredClone(shape),phase:'before'}),blob=await blobHost(),next=await saveHost(blob,{initial:structuredClone(shape)});
 await old.flush();await next.flush();assert.deepEqual(next.writes,old.writes);
 const saved=JSON.parse(next.writes[0].bytes).v1;assert(saved.boards.a.nodes[0].data.src.startsWith('momoblob:'));
 const hydrated=await blob.hydrateBoards(saved);assert.equal(hydrated.boards.a.nodes[0].data.src,shape.nodes[0].data.src);assert.equal(hydrated.archived.old.nodes[0].data.src,shape.archived.old.nodes[0].data.src);
 const assets=new Map(),packed=await blob.externalizeToMap(shape,assets),unpacked=await blob.hydrateFromMap(packed,Object.fromEntries(assets));assert.deepEqual(unpacked,shape);
 assert.equal((await blob.hydrateFromMap({src:'momoblob:missing'},{})).src,'momoblob:missing');assert.equal((await blob.hydrateBoards({src:'momoblob:missing'})).src,undefined);
});
await check('externalize 调用时同步隔离全部容器，异步处理中原地变化也不串入',async()=>{
 const b=await blobHost(),input={first:'等第一处 await',nested:{name:'原文',src:dataURL(250000,8)},list:[{name:'原数组'}]},expected=structuredClone(input),pending=b.externalizeBoards(input);
 input.nested.name='晚到修改';input.nested.src=dataURL(250000,9);input.list[0].name='晚到数组';input.list.push({name:'新增'});
 const out=await pending;assert.deepEqual(await b.hydrateBoards(out),expected);
});
await check('对象未变的非活动与归档画布复用结果，不再读取节点或元数据',async()=>{
 const b=await blobHost();let reads=0;const board={get meta(){reads++;return {id:'b'};},nodes:[{data:{src:dataURL(250000,18)}}],edges:[]},shape={boards:{b:board},archived:{b:board}};
 const first=await b.externalizeBoards(shape);reads=0;const second=await b.externalizeBoards({...shape,boards:{...shape.boards}});assert.equal(reads,0);assert.equal(second.boards.b,first.boards.b);assert.equal(second.archived.b,first.archived.b);
 const third=await b.externalizeBoards({boards:{b:{...board,nodes:[]}}});assert.deepEqual(third.boards.b.nodes,[]);
});
await check('strict 与非 strict 交错、队列等待期间变化，写入序列逐字节等于旧算法',async()=>{
 async function scenario(phase){const gate=deferred(),b=await blobHost({phase});b.setGate(gate.promise);const h=await saveHost(b,{phase,initial:fixture()}),p1=h.flush();await new Promise(setImmediate);
  h.set({nodes:[{id:'second',data:{text:'严格快照'}}]});const p2=h.flush();h.set({nodes:[{id:'stale',data:{text:'可丢弃旧稿'}}]});const p3=h.save(false);h.set({nodes:[{id:'last',data:{text:'最新快照'}}]});const p4=h.save(false);
  gate.resolve();await Promise.all([p1,p2,p3,p4]);return h.writes;}
 const old=await scenario('before'),next=await scenario('after');assert.deepEqual(next,old);assert.deepEqual(next.filter(w=>w.name==='boards.json').map(w=>JSON.parse(w.bytes).v1.boards.a.nodes[0].id),['a','second','last']);
});
await check('保存中途替换状态，setState 时机与 10 分钟备份节流保持原样',async()=>{
 const gate=deferred(),b=await blobHost();b.setGate(gate.promise);const h=await saveHost(b,{initial:fixture()}),p=h.flush();assert.equal(h.get().boards.a.nodes,h.get().nodes);assert.equal(h.get().boards.a.meta.updatedAt,h.ports.now);
 h.set({nodes:[{id:'later',data:{text:'稍后'}}]});gate.resolve();await p;assert.equal(JSON.parse(h.writes[0].bytes).v1.boards.a.nodes[0].id,'a');
 await h.flush();assert.equal(h.writes.filter(w=>w.name.includes('rolling')).length,1);h.ports.now+=600001;await h.flush();assert.equal(h.writes.filter(w=>w.name.includes('rolling')).length,2);
});
await check('保护模式、未载入、缺活动画布拒绝 strict；写盘失败可重试',async()=>{
 for(const patch of [{loaded:false},{activeId:'missing'}]){const h=await saveHost(await blobHost(),{initial:{...fixture(),...patch}});await assert.rejects(h.flush());await h.save(false);assert.equal(h.writes.length,0);}
 const h=await saveHost(await blobHost(),{initial:fixture()});h.protect(true);await assert.rejects(h.flush());await h.save(false);assert.equal(h.writes.length,0);
 const b=await blobHost(),retry=await saveHost(b,{initial:fixture()});b.setFailure(true);await assert.rejects(retry.flush());b.setFailure(false);await retry.flush();assert(retry.writes.some(w=>w.name==='boards.json'));
});
await check('浏览器保存也隔离快照，保留 dataURL 与 JSON 字节',async()=>{
 const state=fixture(),b=await blobHost({tauri:false}),h=await saveHost(b,{initial:state}),p=h.flush();state.nodes[0].data.unknown.text='晚到';await p;assert.equal(JSON.parse(h.writes[0].bytes).v1.boards.a.nodes[0].data.unknown.text,'原中文');assert.equal(b.writes.length,0);
});
await check('保存路径不调用 structuredClone；跳过的后台外置拒绝不会成为未处理异常',async()=>{
 const h=await saveHost(await blobHost(),{initial:fixture()}),clone=global.structuredClone;
 global.structuredClone=()=>{throw Error('不得全量克隆');};try{await h.flush();}finally{global.structuredClone=clone;}
 const failures=[],listen=e=>failures.push(e);process.on('unhandledRejection',listen);
 try{const b=await blobHost();b.setFailure(true);const s=await saveHost(b,{initial:fixture()}),first=s.save(false),second=s.save(false);const done=await Promise.allSettled([first,second]);await new Promise(setImmediate);assert.equal(done[0].status,'fulfilled');assert.equal(done[1].status,'rejected');assert.deepEqual(failures,[]);}finally{process.off('unhandledRejection',listen);}
});
await check('排队快照只同步捕获，旧保存完成前不启动新媒体；过期后台稿不写 blob',async()=>{
 const gate=deferred(),entered=deferred(),b=await blobHost();let once=true;
 const h=await saveHost(b,{initial:fixture(),saveGate:async name=>{if(name==='boards.json'&&once){once=false;entered.resolve();await gate.promise;}}}),first=h.flush();await entered.promise;
 const count=b.hashes.length,stale=dataURL(250000,31),current=dataURL(250000,32);
 h.set({nodes:[{id:'stale',data:{src:stale}}]});const skipped=h.save(false);h.set({nodes:[{id:'current',data:{src:current}}]});const strict=h.flush();await new Promise(setImmediate);assert.equal(b.hashes.length,count);
 gate.resolve();await Promise.all([first,skipped,strict]);assert(!b.files.has('G:/isolated/blobs/'+digest(stale).slice(0,40)+'.txt'));assert(b.files.has('G:/isolated/blobs/'+digest(current).slice(0,40)+'.txt'));
});
await check('非活动画布外置失败时，已经排队的下一笔 strict 仍能重试自己的快照',async()=>{
 const gate=deferred(),entered=deferred(),b=await blobHost(),initial=fixture(),target=digest(initial.boards.b.nodes[0].data.src).slice(0,40);let failed=false;
 b.setWriteHook(async path=>{if(path.endsWith(target+'.txt')&&!failed){failed=true;entered.resolve();await gate.promise;throw Error('单次非活动画布写盘失败');}});
 const h=await saveHost(b,{initial}),first=h.flush();const rejected=assert.rejects(first,/单次/);await entered.promise;const second=h.flush();gate.resolve();await rejected;await second;
 assert(h.writes.some(w=>w.name==='boards.json'));assert.equal(JSON.parse(h.writes[0].bytes).v1.boards.b.nodes[0].data.src,'momoblob:'+target);
});
await check('状态订阅者同步触发 strict 时，队列顺序仍逐字节等于旧实现',async()=>{
 async function scenario(phase){let h,nested,entered=false;const initial={loaded:true,activeId:'a',order:['a'],nodes:[{id:'outer',data:{text:'外层调用快照'}}],edges:[],boards:{a:{meta:{id:'a'},nodes:[],edges:[]}},archived:{}};
  h=await saveHost(await blobHost({phase}),{phase,initial,onSet:p=>{if(p.boards&&!entered){entered=true;h.set({nodes:[{id:'inner',data:{text:'同步订阅者的快照'}}]});nested=h.flush();}}});
  const outer=h.flush();await Promise.all([outer,nested]);return h.writes;}
 const old=await scenario('before'),next=await scenario('after');assert.deepEqual(next,old);assert.deepEqual(next.filter(w=>w.name==='boards.json').map(w=>JSON.parse(w.bytes).v1.boards.a.nodes[0].id),['inner','outer']);
});
await report('snapshot',{pass:checks.filter(v=>v.ok).length,fail:checks.filter(v=>!v.ok).length,checks});

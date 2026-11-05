/** R2 终态、取消、批量与任务代际；不调用模型。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({stdin:{contents:'export * from "./src/core/runControl";',resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs'});
const m={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,require);const r=m.exports,notices=[];
assert.equal(typeof r.configureRunTaskNotifications,'function','必须保留终态并配置统一通知');
let viewing=false;
r.configureRunTaskContext((id,kind,d)=>({nodeId:d.nodeId??id,boardId:d.boardId??'A',title:'任务',boardName:'原画布'}));
r.configureRunTaskNotifications({isViewing:()=>viewing,onComplete:rows=>notices.push(rows)});
let s=r.beginTask('planar:n','平面稿',{nodeId:'n',editor:'planar'});r.endTask('planar:n',s);r.flushRunNotifications();
assert.equal(r.useRunTasks.getState().recent.length,1);assert.equal(notices.length,1);assert.equal(notices[0][0].status,'succeeded');assert.equal(notices[0][0].viewed,false);
const done=r.useRunTasks.getState().recent[0];r.markRunViewed(done.id);assert.equal(r.useRunTasks.getState().recent[0].viewed,true);
s=r.beginTask('cancel','取消');r.abortNode('cancel');r.endTask('cancel',s);r.flushRunNotifications();assert.equal(notices.length,1);assert.equal(r.useRunTasks.getState().recent.length,1);
const old=r.beginTask('same','旧任务'),fresh=r.beginTask('same','新任务');r.endTask('same',old,{error:'旧失败'});assert.ok(r.taskSignal('same'));r.endTask('same',fresh,{error:'网络失败'});r.flushRunNotifications();assert.equal(notices.at(-1)[0].status,'failed');assert.equal(notices.at(-1)[0].error,'网络失败');
viewing=true;s=r.beginTask('visible','可见任务');r.endTask('visible',s);r.flushRunNotifications();assert.equal(notices.length,2);assert.equal(r.useRunTasks.getState().recent[0].viewed,true);viewing=false;
// 同节点的面板、引擎与 Worker 只形成一条记录；任何子步骤失败不得被父 finally 覆盖。
const p=r.beginTask('parent','父任务',{nodeId:'nested'}),c=r.beginTask('child','子任务',{nodeId:'nested'});r.endTask('child',c,{error:'子步骤失败'});r.flushRunNotifications();assert.equal(notices.length,2);r.endTask('parent',p);r.flushRunNotifications();assert.equal(notices.length,3);assert.equal(notices.at(-1).length,1);assert.equal(notices.at(-1)[0].status,'failed');
// 显式批次在全部成员结束前不弹；即使各项完成相隔很久也只合并一次。
const batch=r.beginTask('batch:A','批量运行',{scope:'global',boardId:'A',batchNodes:['b1','b2'],cancellable:false});
for(const id of ['b1','b2']){s=r.beginTask(id,'imageGen');r.endTask(id,s);r.flushRunNotifications();assert.equal(notices.length,3);}
r.endTask('batch:A',batch);r.flushRunNotifications();assert.equal(notices.length,4);assert.equal(notices.at(-1).length,2);
// 无显式批次的同一轮完成也合并；历史限制和旧 finally 不污染当前代际。
for(let i=0;i<45;i++){s=r.beginTask('n'+i,'任务');r.endTask('n'+i,s);}r.flushRunNotifications();assert.equal(notices.length,5);assert.equal(r.useRunTasks.getState().recent.length,30);
console.log('PASS 终态/查看、静默取消、旧代际隔离、失败摘要、可见面板抑制、嵌套合并、批量合并、30条历史上限');
r.configureRunTaskContext((id,kind,d)=>({nodeId:id,boardId:'A'}),()=>({error:'权威失败'}));s=r.beginTask('authority','任务');r.endTask('authority',s,{error:undefined});assert.equal(r.useRunTasks.getState().recent[0].status,'failed');r.flushRunNotifications();

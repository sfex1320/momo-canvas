import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import ts from 'typescript';
const dir=(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-canvas-job-recovery');await fs.mkdir(dir,{recursive:true});const text=await fs.readFile('src/core/canvasTask/execution.ts','utf8'),source=ts.createSourceFile('execution.ts',text,ts.ScriptTarget.Latest,true),names=['syncCanvasPlanJobs','restoreCanvasPlanJobs'],nodes=names.map(name=>source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name));assert(nodes.every(Boolean),'缺原账本主动恢复投影入口，侧栏关闭时不会加载');const declarations=nodes.map(n=>n.getText(source).replace(/^export\s+/,'')),subscribe=source.statements.find(n=>ts.isExpressionStatement(n)&&n.getText(source).startsWith('useCanvasPlans.subscribe('));assert(subscribe);
const file=path.resolve(dir+'/canvas-task-plans.json'),jobsFile=path.resolve(dir+'/jobs.json');const records=[{taskId:'original-review',createdAt:10,plan:{summary:'原手工QA记录'},execution:{status:'review',attempts:[{id:'original',status:'done'}]}},{taskId:'original-running',createdAt:11,plan:{summary:'原中断记录'},execution:{status:'running',attempts:[{id:'pending',status:'submitted'}]}}];await fs.writeFile(file,JSON.stringify(records));let state={records:[],loaded:false},jobs={jobs:[{id:'unrelated',status:'reviewing',createdAt:1}]},listener,loads=0,paused=[];const useCanvasPlans={getState:()=>state,subscribe:fn=>{listener=fn;return()=>{}}},useJobCenter={setState:fn=>{jobs={...jobs,...fn(jobs)}}},load=async()=>{loads++;if(state.loaded)return;const data=JSON.parse(await fs.readFile(file,'utf8'));data[1].execution.status='paused';data[1].execution.attempts[0].status='unknown';state={records:data,loaded:true};listener(state)};
const api=new Function('useCanvasPlans','useJobCenter','pauseCanvasRun','loadCanvasPlans',ts.transpile(declarations.join('\n')+'\n'+subscribe.getText(source)+'\nreturn {restoreCanvasPlanJobs};',{target:ts.ScriptTarget.ES2022})) (useCanvasPlans,useJobCenter,id=>paused.push(id),load);
await api.restoreCanvasPlanJobs();assert.equal(jobs.jobs.find(j=>j.id==='original-review').status,'reviewing');assert.equal(jobs.jobs.find(j=>j.id==='original-running').status,'blocked');assert.equal(jobs.jobs.find(j=>j.id==='unrelated').status,'reviewing');assert.equal(jobs.jobs.length,3);assert.equal(paused.length,0);await api.restoreCanvasPlanJobs();assert.equal(jobs.jobs.length,3);await fs.writeFile(jobsFile,JSON.stringify(jobs));assert.deepEqual(JSON.parse(await fs.readFile(jobsFile,'utf8')).jobs.map(j=>j.id).sort(),['original-review','original-running','unrelated']);
// 只投影状态；已知结果的手动暂停仍沿用取消展示，未知提交必须保持待处理。
const matrix=[
 {id:'paused-unknown',status:'paused',attempts:[{id:'unknown',status:'unknown'}],expected:'blocked'},
 {id:'paused-submitted',status:'paused',attempts:[{id:'submitted',status:'submitted'}],expected:'blocked'},
 {id:'paused-done',status:'paused',attempts:[{id:'done',status:'done'}],expected:'cancelled'},
 {id:'paused-empty',status:'paused',attempts:[],expected:'cancelled'},
 {id:'paused-failed',status:'paused',attempts:[{id:'failed',status:'failed'}],expected:'cancelled'},
 {id:'paused-blocked',status:'paused',attempts:[{id:'blocked',status:'blocked'}],expected:'cancelled'},
 {id:'paused-historical-unknown',status:'paused',attempts:[{id:'old',status:'unknown'},{id:'later',status:'done'}],expected:'blocked'},
 {id:'running',status:'running',attempts:[],expected:'running'},
 {id:'failed',status:'failed',attempts:[{id:'failed',status:'failed',error:'原失败'}],expected:'failed'},
 {id:'unknown',status:'unknown',attempts:[{id:'unknown',status:'unknown'}],expected:'failed'},
];
state={...state,records:matrix.map(row=>({taskId:row.id,createdAt:12,plan:{summary:row.id},execution:{status:row.status,attempts:row.attempts}}))};
const beforeProjection=JSON.stringify(state.records);listener(state);listener(state);
for(const row of matrix){const job=jobs.jobs.find(job=>job.id===row.id);assert.equal(job.status,row.expected,row.id);if(row.expected==='blocked')assert.match(job.stage,/待核对/);assert.equal(job.cancellable,row.status==='running');}
assert.equal(new Set(jobs.jobs.map(job=>job.id)).size,jobs.jobs.length,'重复订阅不能增加同ID任务');
assert.equal(JSON.stringify(state.records),beforeProjection,'任务中心投影不能改写执行账本');
assert.equal(await fs.readFile(file,'utf8'),JSON.stringify(records),'恢复不能改写原文件或重新提交');
assert.equal(paused.length,0);assert.equal(jobs.jobs.find(job=>job.id==='unrelated').status,'reviewing');
// 实际取消入口只请求停止；它不把可能提交成功的任务直接标成已取消。
const pauseNode=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='pauseCanvasRun');assert(pauseNode);
const stopped=new Set(),actualPause=new Function('stopped',ts.transpile(pauseNode.getText(source).replace(/^export\s+/,'')+'\nreturn pauseCanvasRun;',{target:ts.ScriptTarget.ES2022}))(stopped);
const actualProjection=new Function('useJobCenter','pauseCanvasRun',ts.transpile(declarations[0]+'\nreturn syncCanvasPlanJobs;',{target:ts.ScriptTarget.ES2022}))(useJobCenter,actualPause);actualProjection(state.records);
jobs.jobs.find(job=>job.id==='running').cancelRun();assert.deepEqual([...stopped],['running']);assert.equal(jobs.jobs.find(job=>job.id==='running').status,'running');assert.equal(JSON.stringify(state.records),beforeProjection);
const app=await fs.readFile('src/App.tsx','utf8');assert(app.includes('restoreCanvasPlanJobs()'),'App启动应恢复原账本投影，不依赖打开侧栏');console.log(JSON.stringify({status:'PASS',scope:'原execution AST函数/订阅与真实JSON；受控原store端口，不调用模型或写原业务账本',tests:3+matrix.length,loads,paused,modelsAdded:0}));

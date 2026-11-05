/** 真实 StageEngine 生命周期方法 + 隔离媒体宿主；不声称 WebGL/原生录制验收。 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript');
const source=await readFile('src/modules/director/threed/stageEngine.ts','utf8'),ast=ts.createSourceFile('stageEngine.ts',source,99,true);
const cls=ast.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='StageEngine');
const methods=['dispose','recordMotion'].map(name=>cls.members.find(n=>n.name?.getText(ast)===name).getText(ast)).join('\n');
const code=ts.transpileModule('class Subject {'+methods+'}',{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
for(const cancel of [false,true]){
 let clock=0,released=0,stopped=0,subject,signal=new AbortController();
 class Recorder {state='inactive';start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['frame'])});this.onstop?.();}static isTypeSupported(){return true;}}
 const document={createElement:()=>({width:0,height:0,getContext:()=>({drawImage(){}}),captureStream:()=>({getTracks:()=>[{stop(){stopped++;}}]})})};
 const Subject=new Function('document','MediaRecorder','requestAnimationFrame','cancelAnimationFrame','performance','stageFrame','sampleMotion',code+';return Subject;')(document,Recorder,fn=>{queueMicrotask(fn);return 1;},()=>{},{now:()=>clock+=500},()=>({x:0,y:0,w:100,h:100}),entities=>entities);
 subject=new Subject();Object.assign(subject,{canvas:{width:100,height:100,removeEventListener(){}},resizeObs:{disconnect(){}},gizmo:{detach(){},dispose(){}},controls:{dispose(){}},renderer:{dispose(){released++;}},entities:new Map(),glbCache:new Map(),loading:new Map(),latestEntities:new Map(),scene:{traverse(){}},clearMotionTrails(){},syncEntities(){},renderClean(){},viewMode:'director'});
 const promise=subject.recordMotion([],1,'1:1',signal.signal,()=>{subject.dispose();assert.equal(released,0,'录制持有资源时不能卸载渲染器');if(cancel)signal.abort();});
 if(cancel)await assert.rejects(promise,/取消|abort/i);else assert.ok((await promise).size>0);
 assert.equal(released,1,'完成或显式取消后恰好释放一次渲染器');assert.equal(stopped,1);assert.equal(subject.disposed,true);
}
console.log('PASS 关闭 3D 视图保留在途录制资源；完成/取消回收媒体流与渲染器（隔离媒体宿主）');

// 真实第二视觉模型验收：复用留存 M3 首轮与同一背景，只存最终 JSON，不存推理/凭据。
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import {parseSceneJson,parseSceneAnalysis} from '../../src/core/sceneComposite/analysis.ts';
import {mergeSceneCalibration,SCENE_CALIBRATION_SYSTEM} from '../../src/core/sceneComposite/calibration.ts';
const out=path.resolve('docs/qa/scene-composite/calibration-20260928');fs.mkdirSync(out,{recursive:true});
const primary=parseSceneAnalysis(parseSceneJson(JSON.parse(fs.readFileSync('docs/qa/scene-composite/viewport-20260927/scene.json','utf8')).text));
const selected={...primary,regions:primary.regions.filter(r=>/墙|沙发/.test(r.name)).slice(0,4)};
fs.writeFileSync(path.join(out,'primary.json'),JSON.stringify(selected,null,2));
const executable=execFileSync('powershell.exe',['-NoProfile','-Command','(Get-Command codex).Source'],{encoding:'utf8',windowsHide:true}).trim();
const child=spawn(executable,['app-server'],{windowsHide:true,stdio:['pipe','pipe','ignore']});let seq=0;const pending=new Map();
const send=(method,params)=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});child.stdin.write(JSON.stringify({id,method,params})+'\n');});
let done,failed;const finished=new Promise((r,j)=>{done=r;failed=j;});let final='';
createInterface({input:child.stdout}).on('line',line=>{let m;try{m=JSON.parse(line);}catch{return;}
 if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}
 else if(m.method==='item/completed'&&m.params.item.type==='agentMessage')final=m.params.item.text;
 else if(m.method==='turn/completed')done(m.params.turn);
 else if(m.method&&m.id)child.stdin.write(JSON.stringify({id:m.id,error:{code:-32601,message:'只允许视觉分析'}})+'\n');
});
const timer=setTimeout(()=>failed(Error('第二模型校准超时')),360000),start=Date.now();
try{
 await send('initialize',{clientInfo:{name:'momo_scene_qa',version:'1.0.0'},capabilities:{experimentalApi:true}});child.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');
 const thread=await send('thread/start',{ephemeral:true,cwd:out,modelProvider:'openai',sandbox:'read-only',approvalPolicy:'never',config:{'features.shell_tool':false,'features.unified_exec':false,'features.image_generation':false},baseInstructions:SCENE_CALIBRATION_SYSTEM});
 await send('turn/start',{threadId:thread.thread.id,input:[{type:'text',text:'校准这些区域，保持 id，不新增。'+JSON.stringify(selected.regions)},{type:'localImage',path:path.resolve('测试素材/智能合成-20260927/01-室内场景.png')}]});
 const turn=await finished;if(turn.status!=='completed')throw Error(turn.error?.message??turn.status);
 const raw=parseSceneJson(final),merged=mergeSceneCalibration(selected,raw);
 fs.writeFileSync(path.join(out,'review.json'),JSON.stringify({model:thread.model,seconds:(Date.now()-start)/1000,raw,merged},null,2));
 console.log(JSON.stringify({model:thread.model,seconds:(Date.now()-start)/1000,regions:merged.regions.map(r=>({id:r.id,name:r.name,quad:r.quad})),warnings:merged.warnings}));
}finally{clearTimeout(timer);child.kill();}

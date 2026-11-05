/** 检查点必须可结构化克隆；恢复后不重新跑分块和初拟合，结果与热会话一致。 */
import assert from 'node:assert/strict';
import {build,backend} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structuredCandidate';",resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const w=48,rgba=new Uint8ClampedArray(w*w*4).fill(255);
for(let y=8;y<40;y++)for(let x=12;x<36;x++){const i=(y*w+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=0;}
const sessions=new api.StructuredRefitSessions(),result=await sessions.run('test',{width:w,height:w,rgba},backend);
const candidate=api.compactStructuredResult(result,1);candidate.replay=await api.createReplay(result);
const saved=structuredClone(sessions.checkpoint('test'));
const restored=new api.StructuredRefitSessions();restored.restore('test',saved);
const patch={[candidate.parts[0].id]:{tolerance:2,smoothing:70}},events=[];
const actual=await restored.refit('test',candidate,patch,backend,p=>events.push(p));
const expected=await sessions.refit('test',candidate,patch,backend);
assert.equal(actual.svg,expected.svg);assert.deepEqual(actual.candidate,expected.candidate);
const geometry=events.filter(p=>p.stage==='几何');assert.ok(geometry[0].total>0);assert.deepEqual(geometry.map(p=>p.completed),Array.from({length:geometry[0].total+1},(_,i)=>i),'串行每条轮廓完成上报');
assert.ok(!events.some(p=>['主色','部件','笔触','层序'].includes(p.stage)),'恢复不允许重跑前置阶段');
const applied=structuredClone(restored.checkpoint('test')),again=new api.StructuredRefitSessions();again.restore('test',applied);
assert.equal((await again.refit('test',actual.candidate,patch,backend)).svg,actual.svg,'应用后检查点也能恢复');
console.log('PASS：可克隆检查点恢复，原图前置阶段零重跑，拟合进度逐轮廓上报，热/恢复路径逐字节一致');

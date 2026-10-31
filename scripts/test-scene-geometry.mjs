import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
assert.ok(existsSync('src/core/sceneComposite/geometry.ts'),'几何核心尚未实现');
const {mapQuad,samplePath,layerMesh,validateMesh,quadInverse}=await import('../src/core/sceneComposite/geometry.ts');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const q=[[0,0],[1,0],[.75,1],[.25,1]];
assert.deepEqual(mapQuad(q,0,0),q[0]); assert.deepEqual(mapQuad(q,1,1),q[2]);
near(mapQuad(q,.5,.5)[0],.5); near(mapQuad(q,.5,.5)[1],2/3);
assert.equal(typeof quadInverse,'function','透视像素反查必须存在');
const inverse=quadInverse(q);for(const uv of [[.1,.2],[.7,.8],[.5,.5]]){const p=mapQuad(q,...uv),back=inverse(p);near(back[0],uv[0]);near(back[1],uv[1]);}
for(const path of [
 [{p:[.1,.5],left:.02,right:.03},{p:[.9,.5],left:.04,right:.06}],
 [{p:[.5,.1],out:[.8,.3],left:.02,right:.02},{p:[.5,.9],in:[.2,.7],left:.02,right:.02}],
 [{p:[.9,.5],out:[.7,.8],left:.02,right:.02},{p:[.1,.5],in:[.3,.2],left:.02,right:.02}],
]) { const mesh=layerMesh({mode:'path',path},2); validateMesh(mesh); const s=samplePath(path,0,2); near(Math.hypot(s.left[0]-s.point[0],(s.left[1]-s.point[1])/2),path[0].left); }
assert.throws(()=>validateMesh({cols:2,rows:2,points:[[0,0],[1,1],[0,1],[1,0]]}),/折叠|退化/);
assert.throws(()=>validateMesh({cols:2,rows:2,points:[[0,0],[1,0],[0,0],[1,0]]}),/折叠|退化/);
console.log('几何行为测试通过');

/** T7：数值合同逐字节锁定，并计数长轮廓的实际三次拟合调用，避免依赖机器计时。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {build,out} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/geometry';export * from './src/core/vectorRebuild/structured/candidateBounds';export {cubicAt} from './src/core/vectorRebuild/structured/baseGeometry';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'仅测试计数',setup(b){b.onLoad({filter:/[/\\]geometry\.ts$/},async a=>({contents:(await fs.readFile(a.path,'utf8')).replace(/(function fitCubic\([^\n]+\{)\r?\n/,"$1\n globalThis.__t7Fits=(globalThis.__t7Fits||0)+1;\n"),loader:'ts'}));}}]});
const file=path.join(out,'t7-perf.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?'+Date.now());
// 已知合法三次曲线加误差门内扰动，所有控制射线方向/镜像/大坐标都必须保留。
let seed=20261102;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
for(let i=0;i<400;i++){
 const offset=i%3===0?1e6:0,p0=[offset+random()*100,offset+random()*100],p1=[offset+random()*100,offset+random()*100],angle0=random()*Math.PI*2,angle1=i%5===0?angle0+1e-12:random()*Math.PI*2,t0=[Math.cos(angle0),Math.sin(angle0)],t1=[Math.cos(angle1),Math.sin(angle1)],a=random()*250,b=random()*250;
 const curve={p0,p1,c1:p0.map((x,k)=>x+t0[k]*a),c2:p1.map((x,k)=>x-t1[k]*b)},points=Array.from({length:65},(_,j)=>{const p=api.cubicAt(curve,j/64),angle=random()*Math.PI*2;return j===0||j===64?p:p.map((x,k)=>x+.79*[Math.cos(angle),Math.sin(angle)][k]);});
 assert.equal(api.cubicCandidateBounds(points,[0,64],[t0,t1],.8)(0,1),true,`不得剪除误差门内合法三次曲线 ${i}`);
}
const fixtures=[
 {name:'多拐弯长轮廓',closed:true,points:Array.from({length:720},(_,i)=>{const t=i*Math.PI/360,r=120+25*Math.sin(6*t)+6*Math.cos(11*t);return [200+r*Math.cos(t),200+r*Math.sin(t)];})},
 {name:'开放波形',closed:false,points:Array.from({length:280},(_,i)=>[i,30*Math.sin(i/19)+9*Math.cos(i/11)])},
 {name:'硬角',closed:true,points:[[0,0],[110,0],[110,45],[55,45],[55,100],[0,100]]},
 {name:'旋转椭圆',closed:true,points:Array.from({length:180},(_,i)=>{const t=i*Math.PI/90;return [70+40*Math.cos(t)+10*Math.sin(t),60+10*Math.cos(t)+25*Math.sin(t)];})},
];
const rows=[];for(const fixture of fixtures)for(const sidePolicy of ['face','silhouette'])for(const smoothing of [0,50,73,100]){
 globalThis.__t7Fits=0;const t=performance.now(),fit=api.fitPath(fixture.points,fixture.closed,{tolerance:smoothing===73?2.19:1,smoothing,sidePolicy,materialSide:1,bias:.08});
 rows.push({name:fixture.name,sidePolicy,smoothing,sha256:createHash('sha256').update(JSON.stringify(fit)).digest('hex'),calls:globalThis.__t7Fits,ms:performance.now()-t});
 assert.ok(fit.sidedDeviation[sidePolicy==='face'?'outward':'inward']<=.3+1e-9);
}
const golden='scripts/fixtures/vector-structured-perf.json';
if(process.argv.includes('--record')){await fs.writeFile(golden,JSON.stringify(rows,null,2));console.log('已记录优化前数值与调用计数',rows);}
else{
 const expected=JSON.parse(await fs.readFile(golden,'utf8'));let reduced=0;
 for(let i=0;i<rows.length;i++){assert.equal(rows[i].sha256,expected[i].sha256,JSON.stringify(rows[i]));if(rows[i].name==='多拐弯长轮廓')reduced+=expected[i].calls-rows[i].calls;}
 assert.ok(reduced>1000,`长轮廓应减少至少 1000 次完整拟合，实际 ${reduced}`);
 console.log(`PASS：400 组合成合法曲线不误剪；${rows.length} 组完整 FitPath JSON 逐字节摘要、单侧 0.3px 限制；长轮廓少算 ${reduced} 次三次拟合`);
}

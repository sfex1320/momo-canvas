/** T7：线宽校准空间剪枝必须保持所有样本/局部宽度/候选损失逐字节一致。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build,out} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export {calibrateWidth} from './src/core/vectorRebuild/structured/strokes';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'t7-width.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const {calibrateWidth}=await import(pathToFileURL(file).href+'?'+Date.now());
const reference=await build({stdin:{contents:"export {calibrateWidth} from './src/core/vectorRebuild/structured/strokes';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'穷举距离对照',setup(b){b.onLoad({filter:/[/\\]strokes\.ts$/},async a=>{const source=await fs.readFile(a.path,'utf8');assert.ok(source.includes('grid=segments.length>=16?'));return {contents:source.replace('grid=segments.length>=16?','grid=false?'),loader:'ts'};});}}]});
const referenceFile=path.join(out,'t7-width-exhaustive.mjs');await fs.writeFile(referenceFile,reference.outputFiles[0].text);const exhaustive=(await import(pathToFileURL(referenceFile).href+'?'+Date.now())).calibrateWidth;
const fixtures=[
 {name:'长波形',w:180,h:130,points:Array.from({length:151},(_,i)=>[15+i,65+35*Math.sin(i/24)]),maxWidth:12},
 {name:'同距折返',w:64,h:64,points:[[10,10],[50,10],[50,14],[10,14],[10,40],[50,40]],maxWidth:10},
 {name:'端点外侧',w:64,h:64,points:[[10.5,30.5],[45.5,30.5]],maxWidth:8},
 {name:'负坐标和对角',w:64,h:64,points:[[-8,-8],[16,16],[54,16],[65,60]],maxWidth:8},
 {name:'极短和重合',w:24,h:24,points:[[8,8],[8,8],[8.00001,8]],maxWidth:4},
];
const rows=[];
// 同距折返、闭合路径和端点附近也必须进入索引分支，与原穷举扫描逐字段对照。
for(let i=0;i<12;i++){
 const raw=i%2?[[10.5,10.5],[50.5,10.5],[50.5,14.5],[10.5,14.5],[10.5,40.5],[50.5,40.5]]:[[8,8],[52,8],[52,52],[8,52],[8,8]],points=raw.flatMap((p,j)=>j===raw.length-1?[p]:Array.from({length:8},(_,k)=>p.map((v,a)=>v+(raw[j+1][a]-v)*k/8))),ink=Uint8Array.from({length:64*64},(_,j)=>Number((j*17+i*11)%23<12));
 assert.deepEqual(calibrateWidth(points,ink,64,64,{maxWidth:4+i}),exhaustive(points,ink,64,64,{maxWidth:4+i}),`索引/穷举 ${i}`);
}
for(const fixture of fixtures)for(const inverted of [false,true]){
 const {w,h,points,maxWidth}=fixture,ink=new Uint8Array(w*h);
 // 构造输入不属于计数范围；使用与产品独立的距离公式造带宽变化的像素管线。
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let nearest=Infinity;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x+.5-a[0])*dx+(y+.5-a[1])*dy)/(dx*dx+dy*dy||1)));nearest=Math.min(nearest,Math.hypot(x+.5-a[0]-t*dx,y+.5-a[1]-t*dy));}
  ink[y*w+x]=Number((nearest<(x<w/2?1.6:2.9))!==inverted);
 }
 const hypot=Math.hypot;let calls=0;Math.hypot=(...args)=>{calls++;return hypot(...args);};let result;
 try{result=calibrateWidth(points,ink,w,h,{maxWidth});}finally{Math.hypot=hypot;}
 rows.push({name:fixture.name,inverted,calls,sha256:createHash('sha256').update(JSON.stringify(result)).digest('hex')});
}
const golden='scripts/fixtures/vector-structured-width-perf.json';
if(process.argv.includes('--record')){await fs.writeFile(golden,JSON.stringify(rows,null,2));console.log('已记录优化前线宽合同',rows);}
else{
 const expected=JSON.parse(await fs.readFile(golden,'utf8'));for(let i=0;i<rows.length;i++)assert.equal(rows[i].sha256,expected[i].sha256,JSON.stringify(rows[i]));
 const longest=rows[0];assert.ok(longest.calls<expected[0].calls/4,`长笔触至少减少 75% 距离计算：${longest.calls}/${expected[0].calls}`);
 console.log(`PASS：12 组索引/穷举逐字段一致；${rows.length} 组完整线宽校准 JSON 摘要不变；长笔触距离计算 ${expected[0].calls} → ${longest.calls}`);
}

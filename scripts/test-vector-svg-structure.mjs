/** SVG 对象边界回归：拓扑孔洞、绝对坐标、旧稿、真实像素无描边色块。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {build,loadCore,backend} from './vector-structured-test-utils.mjs';
const b=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/svgObjects';export * from './src/core/vectorRebuild/structured/interiorPaint';export * from './src/core/vectorRebuild/structuredCandidate';export {StructuredRefitSessions} from './src/core/vectorRebuild/structured/refit';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const cache=process.env.MOMO_QA_CACHE??'work/build-cache/svg-structure';const file=cache+'/objects-test.mjs';await fs.mkdir(cache,{recursive:true});await fs.writeFile(file,b.outputFiles[0].text);
const {splitPaint,absolutePath,paintGroups,partGroupId,fitInteriorPaint,StructuredRefitSessions,compactStructuredResult,validateStructured,structuredSvg}=await import(pathToFileURL(file).href),api=await loadCore();
const rect=(x,y,w,h)=>`M${x},${y}L${x+w},${y}L${x+w},${y+h}L${x},${y+h}Z`;
const paint=d=>({d,fill:'#181818',stroke:'none',width:0});
test('外轮廓、眼睛、第二只眼和嵌套岛独立；孔洞只归自身外环',async()=>{
 const outer=rect(0,0,80,80),hole=rect(5,5,70,70),eye1=rect(20,20,10,15),light=rect(22,22,2,2),eye2=rect(50,20,10,15),d=[outer,hole,eye1,light,eye2].join(' ');
 const objects=splitPaint(paint(d));assert.equal(objects.length,3);assert.deepEqual(objects.map(p=>(p.d.match(/M/g)||[]).length),[2,2,1]);
 const svg=paths=>`<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90">${paths.map(p=>`<path fill="${p.fill}" fill-rule="evenodd" d="${p.d}"/>`).join('')}</svg>`;
 assert.deepEqual((await backend.renderToPixels(svg(objects),90,90)).rgba,(await backend.renderToPixels(svg([paint(d)]),90,90)).rgba,'拆对象不改变真实渲染');
 const shifted=[{...objects[0],d:absolutePath(objects[0].d,[5,5])},...objects.slice(1)],pixels=await backend.renderToPixels(svg(shifted),90,90);
 assert.equal(pixels.rgba[(25*90+25)*4+3],255,'移动外轮廓，眼睛保留原位');
 assert.equal(pixels.rgba[(22*90+22)*4+3],0,'眼高光孔保留');
});
test('同色断开元素不相消，孔洞顺序与环方向都不决定归属',()=>{
 const a=rect(0,0,20,20),hole=rect(4,4,4,4),b=rect(40,0,20,20);
 const objects=splitPaint(paint([hole,b,a].join(' ')));assert.equal(objects.length,2);assert.ok(objects.some(p=>p.d.includes(a)&&p.d.includes(hole)));assert.ok(objects.some(p=>p.d===b));
});
test('旧稿复合路径按同一合同导出，重名和 XML 字符安全',()=>{
 const xml=paintGroups([paint(rect(1,1,4,4)+' '+rect(20,20,4,4))],'名字<&"');
 assert.equal((xml.match(/<path /g)||[]).length,2);assert.equal((xml.match(/data-element=/g)||[]).length,2);assert.ok(!/mask|clipPath|<use|transform=/.test(xml));
 const ids=[...xml.matchAll(/id="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 assert.notEqual(partGroupId('x_a','b'),partGroupId('x','a_b'),'部件名和稳定ID不能因拼接产生重名');
});
test('所有偏移展开为绝对值，旧稿的相对/隐式/简写/圆弧坐标仍正确',()=>{
 assert.equal(absolutePath('m1,2 3,4h5v6a2,3,0,0,1,7,8z',[10,20]),'M11,22L14,26L19,26L19,32A2,3,0,0,1,26,40Z');
 assert.equal(absolutePath('M1,2C3,4 5,6 7,8Z',[.5,-.25]),'M1.5,1.75C3.5,3.75,5.5,5.75,7.5,7.75Z');
});
test('内区底色使用共享切线曲线，默认双向与单侧误差仍在0.27px内',()=>{
 const square=Array.from({length:80},(_,i)=>{const edge=Math.floor(i/20),t=i%20/2;return edge===0?[t,0]:edge===1?[10,t]:edge===2?[10-t,10]:[0,10-t];});
 const fit=fitInteriorPaint(square);assert.equal(fit.anchors.length,4);assert.ok(fit.segments.every(s=>s.type==='curve'));assert.ok(fit.anchors.every(a=>a.type==='smooth'&&a.handleIn&&a.handleOut));assert.ok(fit.g1.maxSin<1e-8);
 const wave=Array.from({length:400},(_,i)=>{const a=i*Math.PI/200,r=20+4*Math.sin(a*5);return [30+r*Math.cos(a),30+r*Math.sin(a)];}),fitted=fitInteriorPaint(wave);
 assert.ok(fitted.anchors.length<wave.length);assert.ok(fitted.deviation.max<=.27);assert.ok(Math.max(fitted.sidedDeviation.inward,fitted.sidedDeviation.outward)<=.27);assert.ok(fitted.anchors.every(a=>a.angle===null||a.angle>=0&&a.angle<=360));
});
test('透明白底形、无描边腮红、独立眼睛，CPU 与隔离掩码都不铺黑底',async()=>{
 const w=80,h=80,rgba=new Uint8ClampedArray(w*h*4),mask=new Uint8Array(w*h);
 const block=(x,y,bw,bh,c)=>{for(let yy=y;yy<y+bh;yy++)for(let xx=x;xx<x+bw;xx++){const i=yy*w+xx;rgba.set([...c,255],i*4);mask[i]=1;}};
 block(5,5,70,70,[255,255,255]);block(10,10,60,60,[255,220,25]);block(25,25,5,8,[20,20,20]);block(50,25,5,8,[20,20,20]);block(20,40,8,6,[250,125,30]);
 for(const masks of [[],[{label:'body',score:1,bbox:[5,5,75,75],mask}]]){
  const r=await api.structuredRedraw({width:w,height:h,rgba,masks,options:{tolerance:1}},backend),out=await backend.renderToPixels(r.svg,w,h);
  assert.equal(out.rgba[(2*w+2)*4+3],0,'透明背景合同');
  for(const [x,y] of [[5,30],[20,39],[28,42]]){const k=(y*w+x)*4;assert.ok(Math.max(...out.rgba.subarray(k,k+3))>150,'没有原图墨迹的位置不能出现黑边');}
  assert.ok((r.svg.match(/data-element="线条_黑色/g)||[]).length>=2,'两眼必须为独立对象');
 }
});
test('真实小黄鸭的未描边腮红不能在深色衬底上透出新黑线',async()=>{
 const image=await backend.decode(await fs.readFile('work/build-cache/vector-samples/duck-192.png'));
 const r=await api.structuredRedraw({...image,options:{tolerance:1}},backend),rendered=await backend.renderToPixels(r.svg,192,192);
 let weak=0,n=0;
 for(let y=64;y<77;y++)for(let x=38;x<53;x++){
  const i=(y*192+x)*4;if(image.rgba[i]>200&&image.rgba[i+1]>100&&image.rgba[i+1]<210&&image.rgba[i+2]<110&&image.rgba[i+3]>=250){n++;if(Math.max(...rendered.rgba.subarray(i,i+3))*rendered.rgba[i+3]/255<180)weak++;}
 }
 assert.ok(n>50);assert.equal(weak,0,'不透明色面交界不得透底形成黑圈');
 const purified=api.purify(image.rgba,192,192),regions=api.components(purified.labels,192,192).regions.filter(p=>p.color===r.plan.black);
 const eyes=regions.filter(p=>p.area>100&&p.bbox[2]-p.bbox[0]<20),outer=regions.reduce((a,b)=>a.area>b.area?a:b);assert.equal(eyes.length,2);
 const targets=[outer,...eyes].map(p=>p.pixels.find(i=>[-193,-192,-191,-1,1,191,192,193].every(d=>purified.labels[i+d]===r.plan.black))??p.pixels[Math.floor(p.pixels.length/2)]);
 const paints=api.drawingPaints(r.plan.parts[0]).filter(p=>p.fill===r.plan.palette[r.plan.black].hex),owners=targets.map(()=>[]);
 for(let pi=0;pi<paints.length;pi++){
  const pixels=await backend.renderToPixels(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192"><path fill="${paints[pi].fill}" fill-rule="evenodd" d="${paints[pi].d}"/></svg>`,192,192);
  targets.forEach((i,ti)=>{if(pixels.rgba[i*4+3]>=128)owners[ti].push(pi);});
 }
 assert.ok(owners.every(ids=>ids.length===1));assert.equal(new Set(owners.flat()).size,3,'真实外轮廓和两眼必须归属3个独立对象');
 const before=await backend.decode(await fs.readFile('docs/qa/svg-structure-20261103/duck-192-cpu-before.png'));
 const alphaError=p=>image.rgba.reduce((sum,v,i)=>sum+(i%4===3?Math.abs(v-p.rgba[i]):0),0);
 assert.ok(alphaError(rendered)<=alphaError(before),'拆开对象后，Alpha总误差也不得高于修复前');
});
test('透明内区底色可持久化并参与实际部件重拟合，PNG与导出仍同源',async()=>{
 const image=await backend.decode(await fs.readFile('work/build-cache/vector-samples/duck-192.png')),sessions=new StructuredRefitSessions();
 const result=await sessions.run('alpha-interior',{...image,options:{tolerance:1}},backend),candidate=compactStructuredResult(result,1);
 assert.ok(candidate.parts.some(p=>p.paths.some(p=>p.role==='base-face')));
 const changed=await sessions.refit('alpha-interior',candidate,{[candidate.parts[0].id]:{tolerance:1.25,smoothing:50}},backend);
 const restored=validateStructured(JSON.parse(JSON.stringify(changed.candidate)));
 assert.deepEqual((await backend.renderToPixels(changed.svg,192,192)).rgba,(await backend.renderToPixels(structuredSvg(restored,192,192),192,192)).rgba);
});

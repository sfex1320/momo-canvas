/** 二十组固定基线/当前 SVG、原图同屏；只从实际结果生成汇总，不改旧断言。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadApi,backend,cache,out,createCanvas} from './vector-continuous-gradient-utils.mjs';
import {narrowBands,NARROW_BAND_LIMITS} from './vector-gradient-band-utils.mjs';
const api=await loadApi(),before=JSON.parse(await fs.readFile(path.join(out,'before-real-results.json'),'utf8')),after=JSON.parse(await fs.readFile(path.join(out,(process.env.P13_CONTINUOUS_PREFIX??'after')+'-real-results.json'),'utf8'));
assert.equal(before.rows.length,20);assert.equal(after.rows.length,20);const rows=[];
for(const current of after.rows){
 const old=before.rows.find(r=>r.name===current.name&&r.colorCount===current.colorCount);assert.ok(old);const input=await backend.decode(await fs.readFile(path.join('work/build-cache/parts-fixtures/real-20261106/assets',current.file))),images=[input.rgba];
 for(const [prefix,row]of [['before',old],[process.env.P13_CONTINUOUS_PREFIX??'after',current]]){const svg=await fs.readFile(path.join(cache,`${prefix}-${current.name}-${current.colorCount}.svg`),'utf8'),pixels=(await backend.renderToPixels(svg,input.width,input.height)).rgba;images.push(pixels);
  if(!row.narrowBands)row.narrowBands=narrowBands(input.rgba,pixels,input.width,input.height,[...api.svgGradients(svg).values()].slice(0,3));row.gates.narrowBands=row.narrowBands.count===0;
 }
 const w=Math.min(600,input.width),h=Math.round(input.height*w/input.width),canvas=createCanvas(w*3,h+30),ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px sans-serif';
 const labels=['source',`b5afa667: ${old.objects} / ${old.anchors} / ${old.mae.toFixed(3)}`,`W18: ${current.objects} / ${current.anchors} / ${current.mae.toFixed(3)}`];
 for(let i=0;i<images.length;i++){const layer=createCanvas(input.width,input.height),lc=layer.getContext('2d'),data=lc.createImageData(input.width,input.height);data.data.set(images[i]);lc.putImageData(data,0,0);ctx.fillStyle='#333333';ctx.fillText(labels[i],i*w+6,21);ctx.drawImage(layer,i*w,30,w,h);}
 const screenshot=`compare-${current.name}-${current.colorCount}.png`;await fs.writeFile(path.join(out,screenshot),canvas.toBuffer('image/png'));
 // 仅用于人工QA的已知关注区，不参与生产拟合或任何断言。
 if(current.colorCount==='auto'&&['arch','newyear'].includes(current.name)){
  const box=current.name==='arch'?[700,720,1700,430]:[1450,2400,350,360],detail=createCanvas(box[2]*3,box[3]+30),dc=detail.getContext('2d');dc.fillStyle='#ffffff';dc.fillRect(0,0,detail.width,detail.height);dc.font='18px sans-serif';
  for(let i=0;i<images.length;i++){const layer=createCanvas(input.width,input.height),lc=layer.getContext('2d'),data=lc.createImageData(input.width,input.height);data.data.set(images[i]);lc.putImageData(data,0,0);dc.fillStyle='#333333';dc.fillText(['source','b5afa667','W18'][i],i*box[2]+6,21);dc.drawImage(layer,...box,i*box[2],30,box[2],box[3]);}
  await fs.writeFile(path.join(out,'compare-'+current.name+'-detail.png'),detail.toBuffer('image/png'));
 }
 const measure=r=>({objects:r.objects,anchors:r.anchors,mae:r.mae,falseEdges:r.falseEdges.count,narrowBands:r.narrowBands.count,mainMs:r.timings['主色'],totalMs:r.elapsedMs,gates:r.gates,optimization:r.optimization,...(r.buildingEdges?{buildingEdges:r.buildingEdges}:{})});
 const gates={maeBudget:current.name!=='arch'||current.mae<=old.mae+.3,cloud:current.name!=='qihang'||current.falseEdges.count===0&&current.narrowBands.count===0&&current.gradientObjects>=1&&current.gradientObjects<=3&&current.objects<=8&&current.anchors<=800&&current.gates.mae,frameVertical:!['frame','vertical'].includes(current.name)||current.objects<=old.objects&&current.anchors<=old.anchors&&current.mae<=old.mae+1e-9};
 rows.push({name:current.name,color:current.colorCount,before:measure(old),after:measure(current),gates,screenshot});
}
const summary={baseline:before.baseline,limits:NARROW_BAND_LIMITS,rows,beforePassed:rows.filter(r=>Object.values(r.before.gates).every(Boolean)).length,afterPassed:rows.filter(r=>Object.values(r.after.gates).every(Boolean)).length,failures:rows.flatMap(r=>Object.entries(r.after.gates).filter(([,v])=>!v).map(([gate])=>`${r.name}/${r.color}: ${gate}`)),regressions:rows.flatMap(r=>Object.entries(r.gates).filter(([,v])=>!v).map(([gate])=>`${r.name}/${r.color}: ${gate}`))};
await fs.writeFile(path.join(out,'comparison-results.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify({beforePassed:summary.beforePassed,afterPassed:summary.afterPassed,failures:summary.failures,regressions:summary.regressions}));
const names={qihang:'云形/启航',frame:'相框',vertical:'竖牌',newyear:'新春',arch:'拱形'},header='\n## 逐组真实矩阵（固定树 → W18）\n\n';
const table='| 夹具/颜色 | 对象 | 锚点 | MAE | W18 假边 / 窄带 | 结果 |\n|---|---:|---:|---:|---:|---|\n'+rows.map(r=>`| [${names[r.name]}/${r.color}](${r.screenshot}) | ${r.before.objects} → ${r.after.objects} | ${r.before.anchors} → ${r.after.anchors} | ${r.before.mae.toFixed(4)} → ${r.after.mae.toFixed(4)} | ${r.after.falseEdges} / ${r.after.narrowBands} | ${Object.values(r.after.gates).every(Boolean)?'通过':Object.entries(r.after.gates).filter(([,v])=>!v).map(([k])=>k).join('、')} |`).join('\n');
const readmeFile=path.join(out,'README.md'),readme=await fs.readFile(readmeFile,'utf8'),at=readme.indexOf(header);await fs.writeFile(readmeFile,(at<0?readme:readme.slice(0,at))+header+`保持全部旧门，新增窄带门。基线 ${summary.beforePassed}/20，W18 ${summary.afterPassed}/20；剩余失败见表及 comparison-results.json。\n\n`+table+'\n');
assert.deepEqual(summary.regressions,[],'本轮云形/相框/竖牌与拱形MAE预算不可退步');

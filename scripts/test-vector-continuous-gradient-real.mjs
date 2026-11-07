/** 五个真实全幅渐变件；固定颜色数不约束连续色场，先落证据再断言硬目标。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {loadApi,backend,build,cache,out,metrics,FALSE_EDGE_LIMITS,comparison,BASELINE} from './vector-continuous-gradient-utils.mjs';
const baseline=process.env.P13_CONTINUOUS_BASELINE==='1',api=await loadApi(baseline),rows=[],failures=[],audits=[],prefix=process.env.P13_CONTINUOUS_PREFIX??(baseline?'before':'after');
const colors=process.env.P13_CONTINUOUS_COLORS?process.env.P13_CONTINUOUS_COLORS.split(',').map(c=>{if(c==='auto')return undefined;const k=Number(c);assert.ok([2,4,8].includes(k),'诊断颜色数无效');return k;}):[undefined,2,4,8];
const paintSignature=svg=>{const gradients=api.svgGradients(svg);return [...svg.matchAll(/<path\b[^>]*>/g)].map(([tag])=>{const attr=k=>tag.match(new RegExp('\\b'+k+'="([^"]*)"'))?.[1],fill=attr('fill'),id=fill?.match(/^url\(#([^)]*)\)$/)?.[1];return {d:attr('d'),fill:id?gradients.get(id):fill,rule:attr('fill-rule'),stroke:attr('stroke'),width:attr('stroke-width')};});};
const fixtures=[['qihang','1793975966184_gPwZZ1.png'],['frame','1793975416714_N-UCLW.png'],['vertical','1793975695672_WNkHEG.png'],['newyear','1793975819938_oRx6gO.png'],['arch','1793975561865_P3IlTR.png']];
const resultsFile=path.join(out,`${prefix}${process.env.P13_CONTINUOUS_CHILD?'-'+process.env.P13_CONTINUOUS_FIXTURE:''}${process.env.P13_CONTINUOUS_CASE?'-'+(colors[0]??'auto'):''}-real-results.json`);
if(process.env.P13_CONTINUOUS_FIXTURE==='arch'&&!process.env.P13_CONTINUOUS_COLORS&&!process.env.P13_CONTINUOUS_CASE){
 // 最慢的独立四档最多两路并行，避免其余夹具结束后只剩单路长尾。
 let next=0;const exits=[];await Promise.all(Array.from({length:Number(process.env.P13_CONTINUOUS_ARCH_WORKERS??2)},(_,i)=>i).map(async()=>{while(next<colors.length){const color=colors[next++]??'auto',exitCode=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[process.argv[1]],{cwd:process.cwd(),env:{...process.env,P13_CONTINUOUS_CHILD:'1',P13_CONTINUOUS_CASE:'1',P13_CONTINUOUS_COLORS:String(color)},stdio:'inherit',windowsHide:true});child.on('error',reject);child.on('exit',(code,signal)=>resolve(code??signal));});exits.push({color,exitCode});}}));
 const input=await backend.decode(await fs.readFile(path.join('work/build-cache/parts-fixtures/real-20261106/assets',fixtures.find(([name])=>name==='arch')[1]))),images=[input.rgba],labels=['source'];
 for(const color of colors){const name=color??'auto',result=JSON.parse(await fs.readFile(path.join(out,`${prefix}-arch-${name}-real-results.json`),'utf8'));rows.push(...result.rows);failures.push(...result.failures);images.push((await backend.renderToPixels(await fs.readFile(path.join(cache,`${prefix}-arch-${name}.svg`),'utf8'),input.width,input.height)).rgba);labels.push(`${name} / MAE ${result.rows[0].mae.toFixed(2)}`);}
 await comparison(path.join(out,`${prefix}-arch.png`),input,images,labels);await fs.writeFile(resultsFile,JSON.stringify({baseline:BASELINE,rows,FALSE_EDGE_LIMITS,failures,exits},null,2));assert.equal(rows.length,4);assert.deepEqual(failures,[],'拱形真实检查未达到硬目标');assert.ok(exits.every(r=>r.exitCode===0));process.exit(0);
}
if(!process.env.P13_CONTINUOUS_FIXTURE&&!process.env.P13_CONTINUOUS_CHILD){
 // 两个本地测试进程分担独立夹具；每个仍完整运行四档生产管线和SVG审计。
 let next=0;const exits=[];await Promise.all(Array.from({length:Number(process.env.P13_CONTINUOUS_WORKERS??2)},(_,i)=>i).map(async()=>{while(next<fixtures.length){const [name]=fixtures[next++];const exitCode=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[process.argv[1]],{cwd:process.cwd(),env:{...process.env,P13_CONTINUOUS_CHILD:'1',P13_CONTINUOUS_FIXTURE:name},stdio:'inherit',windowsHide:true});child.on('error',reject);child.on('exit',(code,signal)=>resolve(code??signal));});exits.push({name,exitCode});}}));
 for(const [name] of fixtures){const result=JSON.parse(await fs.readFile(path.join(out,`${prefix}-${name}-real-results.json`),'utf8'));rows.push(...result.rows);failures.push(...result.failures);}
 await fs.writeFile(resultsFile,JSON.stringify({baseline:BASELINE,rows,FALSE_EDGE_LIMITS,failures,exits},null,2));assert.equal(rows.length,fixtures.length*colors.length,'真实矩阵不能漏项');assert.equal(new Set(rows.map(r=>r.name+'/'+r.colorCount)).size,rows.length,'真实矩阵不能重复');assert.deepEqual(failures,[],'真实连续渐变未达到硬目标；详见 '+prefix+'-real-results.json');assert.ok(exits.every(r=>r.exitCode===0),'真实夹具子进程失败');process.exit(0);
}
for(const [name,file] of fixtures){
 if(process.env.P13_CONTINUOUS_FIXTURE&&process.env.P13_CONTINUOUS_FIXTURE!==name)continue;
 const input=await backend.decode(await fs.readFile(path.join('work/build-cache/parts-fixtures/real-20261106/assets',file))),images=[input.rgba],labels=['source'];
 for(const colorCount of colors){
  let originalSvg;const raster={...backend,async renderToPixels(svg,w,h){if(!originalSvg&&w===input.width&&h===input.height)originalSvg=svg;return backend.renderToPixels(svg,w,h);}};
  const start=performance.now(),r=await api.structuredRedraw({...input,options:{colorCount,gradient:'auto',layering:'stacked',structureOptimize:'auto',tolerance:1}},raster),pixels=(await backend.renderToPixels(r.svg,input.width,input.height)).rgba;
  const compact=api.compactStructuredResult(r,1),restored=await api.switchStructureOptimization(compact,'before'),restoredSvg=api.structuredSvg(restored,input.width,input.height);
  const row={name,file,colorCount:colorCount??'auto',...metrics(r,input,pixels),optimization:r.optimization?{before:r.optimization.before,after:r.optimization.after,revertedObjects:r.optimization.revertedObjects,attempts:r.optimization.attempts,elapsedMs:r.optimization.elapsedMs}:null,wallMs:performance.now()-start,timings:r.timings,candidateBytes:Buffer.byteLength(JSON.stringify(compact)),solids:r.plan.palette.filter(c=>!c.gradient).length};images.push(pixels);labels.push(`${colorCount??'auto'} / MAE ${row.mae.toFixed(2)}`);
  row.gates={gradient:row.gradientObjects>=1,stops:row.gradients.every(g=>g.stops<=17),falseEdges:row.falseEdges.count<=FALSE_EDGE_LIMITS.maxFalseEdges,scanned:row.falseEdges.scanned>=FALSE_EDGE_LIMITS.minScanned,narrowBands:row.narrowBands.count===0,mae:row.mae<=12};
  row.gates.snapshot=JSON.stringify(paintSignature(originalSvg))===JSON.stringify(paintSignature(restoredSvg));row.gates.candidate=row.candidateBytes<=api.STRUCTURED_CANDIDATE_LIMIT;row.gates.pureBudget=row.solids<=(colorCount??12);
  if(name==='qihang')Object.assign(row.gates,{gradientObjects:row.gradientObjects<=3,objects:row.objects<=8,anchors:row.anchors<=800,...(colorCount===4?{}:{mae:row.mae<=(colorCount===2?6:5)})});
  // 建筑保留独立硬边：真实图中底部楼群的源暗线至少95%仍有局部反差，不能并入色场。
  if(name==='arch'){
   let edges=0,kept=0;const w=input.width,h=input.height;
   for(let y=Math.floor(h*.6);y<h-8;y+=2)for(let x=8;x<w-8;x+=2){const i=y*w+x;let d=0,actual=0;
    for(const q of [i-3,i+3,i-w*3,i+w*3]){d=Math.max(d,...[0,1,2].map(c=>Math.abs(input.rgba[i*4+c]-input.rgba[q*4+c])));actual=Math.max(actual,...[0,1,2].map(c=>Math.abs(pixels[i*4+c]-pixels[q*4+c])));}
    if(input.rgba[i*4+3]>=250&&Math.max(...input.rgba.slice(i*4,i*4+3))<190&&d>=40){edges++;if(actual>=20)kept++;}
   }
   row.buildingEdges={source:edges,retained:kept,retention:kept/Math.max(1,edges)};row.gates.buildings=edges>0&&row.buildingEdges.retention>=.95;
  }
  for(const [gate,pass] of Object.entries(row.gates))if(!pass)failures.push(`${name}/${colorCount??'auto'}: ${gate}`);
  rows.push(row);audits.push(r.svg);await fs.writeFile(path.join(cache,`${prefix}-${name}-${colorCount??'auto'}.svg`),r.svg);if(originalSvg)await fs.writeFile(path.join(cache,`${prefix}-${name}-${colorCount??'auto'}-unoptimized.svg`),originalSvg);console.log(JSON.stringify(row));
  await fs.writeFile(resultsFile,JSON.stringify({baseline:BASELINE,rows,FALSE_EDGE_LIMITS,failures},null,2));
 }
 if(!process.env.P13_CONTINUOUS_CASE)await comparison(path.join(out,`${prefix}-${name}.png`),input,images,labels);
}
const bundled=await build({stdin:{contents:`export {auditSvg} from './src/core/vectorRebuild/svgAudit';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'iife',platform:'browser',globalName:'ContinuousAudit'});
const {chromium}=createRequire(path.resolve(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','placeholder.js'))('playwright');
const browser=await chromium.launch({headless:true,env:process.env,args:['--disk-cache-dir='+path.join(cache,'svg-audit-cache')]});
try{const page=await browser.newPage();await page.addScriptTag({content:bundled.outputFiles[0].text});for(let i=0;i<rows.length;i++){const audit=await page.evaluate(svg=>ContinuousAudit.auditSvg(svg),audits[i]);rows[i].audit={ok:audit.ok,...(audit.reason?{reason:audit.reason}:{})};rows[i].gates.svg=audit.ok;if(!audit.ok)failures.push(`${rows[i].name}/${rows[i].colorCount}: SVG`);}}finally{await browser.close();}
await fs.writeFile(resultsFile,JSON.stringify({baseline:BASELINE,rows,FALSE_EDGE_LIMITS,failures},null,2));
assert.deepEqual(failures,[],'真实连续渐变未达到硬目标；详见 '+prefix+'-real-results.json');

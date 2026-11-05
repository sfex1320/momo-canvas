/** V3b：全部部件逐档独立拟合、独立栅格和质量测量；绝不复制初次metrics。 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {api,dir,names,prepare,measure,png,comparison,codeHash} from './structured-simplify-utils.mjs';
const selected=(process.env.SIMPLIFY_SAMPLES??names.join(',')).split(','),summary=[],failures=[];
const check=(condition,message)=>{if(!condition){failures.push(message);console.error('FAIL',message);}};
for(const name of selected){
 const sample=await prepare(name),rows=[],tiers=name==='duck-192'?Array.from({length:101},(_,i)=>i):[0,10,25,50,75,90,100];
 const base=await measure(sample,1,'default');await fs.writeFile(`${dir}/${name}-default.svg`,base.svg);await png(`${dir}/${name}-default.png`,base.rendered);await fs.writeFile(`${dir}/${name}-default.json`,JSON.stringify(base.row,null,2));
 let minimum,maximum;
 for(const slider of tiers){
  const r=await measure(sample,api.pointSliderTolerance(slider),slider);rows.push(r.row);
  const svgFile=`${dir}/${name}-${slider}.svg`;await fs.writeFile(svgFile,r.svg);
  const auditStart=performance.now(),xml=spawnSync('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',['scripts/qa/svg-structure-xml.py',path.resolve(svgFile)],{encoding:'utf8',env:process.env});
  r.row.xmlExit=xml.status;r.row.auditMs=performance.now()-auditStart;r.row.xml=xml.status===0?JSON.parse(xml.stdout):xml.stdout+xml.stderr;
  check(xml.status===0&&r.row.xml.topology.crossElementCompoundPaths===0,`${name} ${slider} XML/跨元素路径合同`);
  if([0,50,100].includes(slider))await png(`${dir}/${name}-${slider}.png`,r.rendered);
  if(slider===0)minimum=r;if(slider===100)maximum=r;
  check(!/<(?:mask|clipPath|use|image)\b|\btransform\s*=/i.test(r.svg),`${name} ${slider} SVG禁止对象`);
  check(r.row.ringBlack===0,`${name} ${slider} 白贴纸环带黑像素 ${r.row.ringBlack}`);
  if(rows.length>1)check(r.row.anchors>=rows.at(-2).anchors,`${name} ${slider} 锚点单调 ${rows.at(-2).anchors}→${r.row.anchors}`);
  await fs.writeFile(`${dir}/${name}-curve.json`,JSON.stringify(rows,null,2));if(slider%10===0||tiers.length<10)console.log(name,slider,r.row.anchors,'核心',r.row.coreMissing,r.row.coreExtra,'MAE',r.row.maeWhite,'ms',Math.round(r.row.elapsedMs));
 }
 const min=minimum.row,mid=rows.find(r=>r.slider===50),ratio=min.anchors/base.row.anchors;
 check(ratio<=(name==='duck-192'?.35:name==='duck-2880'?.4:.5),`${name} 最简/默认比 ${ratio}`);
 if(name==='duck-192'){check(base.row.anchors<=1515,`${name} 默认锚点 ${base.row.anchors}`);check(min.anchors<=600,`${name} 最简锚点 ${min.anchors}`);}
 check(min.anchors<=mid.anchors*.7,`${name} 左半段下降不足30% ${min.anchors}/${mid.anchors}`);
 check(min.maeWhite<=base.row.maeWhite*2.5,`${name} 最简MAE退化超限`);
 check(min.coreMissing<=min.coreBlackPixels*.005,`${name} 最简核心漏黑超限 ${min.coreMissing}/${min.coreBlackPixels}`);
 check(min.coreExtra<=min.coreBlackPixels*.005,`${name} 最简核心多黑超限 ${min.coreExtra}/${min.coreBlackPixels}`);
 assert.equal(new Set(rows.map(r=>r.runId)).size,rows.length,'每档必须是独立运行ID');
 await comparison(name,sample.image,[{title:'最简 0',pixels:minimum.rendered,row:min},{title:'默认',pixels:base.rendered,row:base.row},{title:'最细 100',pixels:maximum.rendered,row:maximum.row}]);
 summary.push({name,codeHash,tiers:rows.length,default:base.row,minimum:min,maximum:maximum.row,minimumDefaultRatio:ratio,minimumMidRatio:min.anchors/mid.anchors});await fs.writeFile(`${dir}/slider-summary-${selected.join('-')}.json`,JSON.stringify({scope:'CPU，无部件识别；只读分割轮廓复用，各档全量独立拟合/栅格/质量测量。elapsedMs不包含只读分割准备，首次Worker另测。',summary,failures},null,2));
}
if(failures.length)process.exitCode=1;else console.log('PASS：逐档真实拟合、独立质量、硬性点数目标及单调性');

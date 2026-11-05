/** 默认档10组质量门，读取V3只读基线；每组重新拟合和独立栅格。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {dir,names,prepare,measure,png} from './structured-simplify-utils.mjs';
const baselines=JSON.parse(await fs.readFile('docs/qa/structured-speed-20261103/summary.json','utf8')),rows=[],failures=[];
for(const name of (process.env.SIMPLIFY_SAMPLES??names.join(',')).split(','))for(const route of ['cpu','mask']){
 const sample=await prepare(name,route),r=await measure(sample,1,'default'),id=`${name}-${route}`,previous=baselines.find(r=>r.id===id).after;
 const svgFile=`${dir}/${id}-default.svg`;await fs.writeFile(svgFile,r.svg);await png(`${dir}/${id}-default.png`,r.rendered);
 const xml=spawnSync('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',['scripts/qa/svg-structure-xml.py',path.resolve(svgFile)],{encoding:'utf8',env:process.env});
 const row={...r.row,id,previous,xmlExit:xml.status,xml:xml.status===0?JSON.parse(xml.stdout):xml.stdout+xml.stderr};
 for(const k of ['coreMissing','coreExtra','ringBlack'])if(row[k]!==0)failures.push(`${id} ${k}=${row[k]}`);
 for(const k of ['maeWhite','maeBlack','maeAlpha'])if(row[k]>previous[k]+1e-9)failures.push(`${id} ${k} ${previous[k]} → ${row[k]}`);
 if(xml.status!==0||row.xml.topology.crossElementCompoundPaths!==0)failures.push(`${id} XML/复合路径合同失败`);
 rows.push(row);await fs.writeFile(`${dir}/quality-summary-${(process.env.SIMPLIFY_SAMPLES??'all').replaceAll(',','-')}.json`,JSON.stringify({rows,failures},null,2));console.log(id,'anchors',row.anchors,'核心',row.coreMissing,row.coreExtra,'RGB/Alpha',row.maeWhite,row.maeBlack,row.maeAlpha);
}
for(const failure of failures)console.error('FAIL',failure);
if(failures.length)process.exitCode=1;else console.log('PASS：默认10组核心/白贴纸/XML与V3黑白衬RGB/Alpha门');

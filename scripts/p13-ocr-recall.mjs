#!/usr/bin/env node
/** 真实召回门禁：模型原图及合成残字逐个比较旧默认 OCR 与 2048 复检；不调用绘画模型。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,basename} from 'node:path';
import {runtimeQA,evidence} from './p13-speed-harness.mjs';
import {cliOptions,localRunner,posterBridge} from './p13-local-runner.mjs';
const options=cliOptions(),out=resolve(options.out??join(evidence,options.dryRun?'ocr-recall-dry-run.json':'ocr-recall-real.json'));
const fixture=resolve('work/build-cache/parts-fixtures/real-20261106'),job=JSON.parse(await readFile(join(fixture,'job.fixture.json'),'utf8'));
async function asset(ref){if(!ref?.startsWith('fixture-asset:'))throw Error('夹具引用未本地化');const name=ref.slice(14);if(name!==basename(name))throw Error('夹具路径越界');return 'data:image/png;base64,'+(await readFile(join(fixture,'assets',name))).toString('base64');}
const items=await Promise.all(job.items.map(async item=>({id:item.id,name:item.name,box:item.box,textMode:'editable',textConversion:{...item.textConversion,rendered:undefined,candidate:undefined},result:{...item.result,textCheckError:undefined,textResiduals:undefined,src:await asset(item.result.rawSrc),rawSrc:undefined}})));
const runner=await localRunner(options,'recall');const report={mode:options.dryRun?'simulated':'real',policy:{longEdge:2048,tiles:'auto',baseline:'原始大小全图加切块',unknownConfidence:.8},cases:[],records:runner.records,realRecallVerified:false};let failure;
try{
 report.cases=await runtimeQA(async page=>{
  const cases=await page.evaluate(async items=>{const q=window.qa,out=[];for(const item of items){out.push({name:item.name,kind:'model-original',item});const image=new Image();image.src=item.result.src;await image.decode();const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const x=c.getContext('2d');x.drawImage(image,0,0);const size=Math.max(36,Math.round(Math.max(c.width,c.height)/90)),copy='P13 RESIDUAL 2027',left=Math.round(c.width*.08),top=Math.round(c.height*.35),width=Math.min(c.width-left-8,size*12);x.fillStyle='#fff';x.fillRect(left-6,top-6,width+12,size*1.6);x.fillStyle='#111';x.font=size+'px Arial';x.textBaseline='top';x.fillText(copy,left,top,width);out.push({name:item.name,kind:'synthetic-residual',expected:copy,item:{...item,result:{...item.result,src:c.toDataURL()}}});}return out;},items);
  const results=[];for(const c of cases){console.log('[召回] '+c.kind+' '+c.name);results.push(await page.evaluate(async c=>{const q=window.qa,r=c.item.result,known=c.item.textConversion.texts,copy=c.expected??known[0]?.confirmedText??'2027';q.dryRows=[{text:copy,confidence:.99,polygon:[[r.width*.1,r.height*.35],[r.width*.6,r.height*.35],[r.width*.6,r.height*.4],[r.width*.1,r.height*.4]]}];
   const old=await q.posterRecognize(r.src,new AbortController().signal);let optimized;const checked=await q.text.checkPartResultText(c.item,r,new AbortController().signal,scan=>optimized=scan);if(checked.textCheckError)throw Error(checked.textCheckError);
   const normal=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase(),box=row=>{const xs=row.polygon.map(p=>p[0]),ys=row.polygon.map(p=>p[1]);return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];};
   const matches=(a,b)=>{const x=normal(a.text),y=normal(b.text);if(!(x===y||Math.min(x.length,y.length)>=2&&(x.includes(y)||y.includes(x))))return false;const aa=box(a),bb=box(b),area=(v)=>Math.max(0,v[2]-v[0])*Math.max(0,v[3]-v[1]),inter=area([Math.max(aa[0],bb[0]),Math.max(aa[1],bb[1]),Math.min(aa[2],bb[2]),Math.min(aa[3],bb[3])]);return inter/Math.max(1,Math.min(area(aa),area(bb)))>=.2;};
   const expected=rows=>!c.expected||rows.some(row=>normal(row.text).includes(normal(c.expected)))||normal(rows.map(r=>r.text).join('')).includes(normal(c.expected));
   const baseline=old.filter(row=>q.text.partResidualHit(row,known)),current=optimized.rows.filter(row=>q.text.partResidualHit(row,known)),lost=baseline.filter(row=>!current.some(hit=>matches(row,hit)));
   const coordinatesValid=current.every(row=>row.polygon.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&x>=-1&&y>=-1&&x<=r.width+1&&y<=r.height+1));
   return {name:c.name,kind:c.kind,size:[r.width,r.height],options:optimized.options,baseline,current,lost,syntheticBaselineFound:expected(old),syntheticOptimizedFound:expected(optimized.rows),coordinatesValid};},c));}return results;
 },{extraSource:"import {recognizePoster as p13Recognize} from './src/core/services/posterLocal';window.qa.posterRecognize=p13Recognize;",bridge:{source:posterBridge,handler:(op,args)=>runner.run(op,args)}});
 report.realRecallVerified=!options.dryRun&&report.cases.every(c=>!c.lost.length&&c.syntheticBaselineFound&&c.syntheticOptimizedFound&&c.coordinatesValid);
 for(const c of report.cases){assert.equal(c.lost.length,0,c.name+' '+c.kind+' 召回下降');assert.equal(c.syntheticBaselineFound,true,c.name+' 旧 OCR 必须先识别合成残字');assert.equal(c.syntheticOptimizedFound,true,c.name+' 新 OCR 必须识别合成残字');assert.equal(c.coordinatesValid,true,'多边形必须映回原图坐标');}
}catch(error){failure=error;report.error=error.message;}finally{await runner.close();report.pythonStarts=runner.starts;await mkdir(resolve(out,'..'),{recursive:true});await writeFile(out,JSON.stringify(report,null,2));}
if(failure)throw failure;console.log(options.dryRun?'召回 dry-run 通过（桩；真实召回待沙箱外验证）':'真实召回比较通过，所有基线命中与合成残字均保留');

import {readFile,writeFile} from 'node:fs/promises';
import {mergeOcrCandidates} from '../../src/core/poster/ocr.ts';
const samples=JSON.parse(await readFile('.codex/poster-ocr/report.json','utf8'));
function distance(a,b){a=Array.from(a);b=Array.from(b);let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+Number(a[i-1]!==b[j-1]));row=next;}return row[b.length];}
let edits=0,chars=0;
for(const s of samples){const raw=JSON.parse(await readFile(`.codex/poster-ocr/sample-${String(s.id).padStart(2,'0')}/result.json`,'utf8'));const merged=mergeOcrCandidates(raw.texts,{width:s.size,height:s.size});const truth=s.expected.join('\n'),recognized=merged.map(t=>t.text).join('\n');s.rawRecognized=recognized;s.unicodeChars=Array.from(truth).length;s.editDistance=distance(truth,recognized);s.cer=s.editDistance/s.unicodeChars;s.ocrBoxCount=merged.length;s.license='自行生成文案/排版，仅使用本机已安装字体渲染；不分发字体';s.manualCorrections=null;s.holdout=false;s.scope='普通横排中文/价格/日期；简单背景、小字、浅字、描边、切片边界';edits+=s.editDistance;chars+=s.unicodeChars;}
const result={kind:'合成开发回归集，不替代20张真实海报盲测',count:samples.length,cer:edits/chars,editDistance:edits,unicodeChars:chars,rules:'按原图y/x排序；实际mergeOcrCandidates空间去重；保留空格/换行/全半角标点；不人工修正',samples};
await writeFile('docs/qa/poster-rebuild/ocr-synthetic-20.json',JSON.stringify(result,null,2));console.log({count:samples.length,cer:result.cer,seconds:[Math.min(...samples.map(s=>s.seconds)),Math.max(...samples.map(s=>s.seconds))]});

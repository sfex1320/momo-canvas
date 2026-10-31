import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {mergeOcrCandidates,textsFromOcr} from '../../src/core/poster/ocr.ts';
import {foreignPosterTextIssues} from '../../src/core/poster/isolation.ts';
const root='.codex/poster-five-products-20260926',out='docs/qa/poster-rebuild/five-products-20260926';
const read=async p=>JSON.parse(await readFile(p,'utf8')),cases=await read(join(root,'cases.json')),rows=[];
const clean=s=>s.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
const present=(actual,expected)=>actual.includes(clean(expected))||expected.split(/\s+/).map(clean).filter(Boolean).every(t=>actual.includes(t));
for(const c of cases){
 const dir=join(root,c.id),size={width:c.width,height:c.height},original=mergeOcrCandidates((await read(join(dir,'ocr-source/result.json'))).texts,size);
 // 本批海报文字均在上方，手工排除腕表刻度等产品表面符号。
 const job={sourceSize:size,texts:textsFromOcr(original.filter(t=>Math.max(...t.polygon.map(p=>p[1]))<c.height*.4),size,size)};
 const source=clean(original.map(t=>t.text).join('')),plan=await read(join(dir,'plan.json')),receipt=await read(join(dir,'ming-receipt.json'));
 const row={id:c.id,sourceMatched:c.copy.filter(t=>present(source,t)),sourceMissing:c.copy.filter(t=>!present(source,t)),textLayerMatched:[],textLayerMissing:[],foreign:[],completionForeign:[]};
 for(const [i,l]of plan.entries()){
  const items=(await read(join(dir,`ocr-ming-${i}/result.json`))).texts;
  if(l.role==='text'){
   const recognized=mergeOcrCandidates(items,receipt.files[i]).map(t=>t.text),all=clean(recognized.join(''));row.textLayerRecognized=recognized;row.textLayerMatched=c.copy.filter(t=>present(all,t));row.textLayerMissing=c.copy.filter(t=>!present(all,t));
  }else{
   row.foreign.push(...foreignPosterTextIssues(job,l,items,receipt.files[i]));
   try{const completed=(await read(join(dir,`complete-${l.id}/ocr-source/result.json`))).texts;row.completionForeign.push(...foreignPosterTextIssues(job,l,completed,size));}catch(e){if(e.code!=='ENOENT')throw e;row.completionOcrIncomplete=true;}
  }
 }
 rows.push(row);console.log(c.id,`原图 ${row.sourceMatched.length}/3；文字层 ${row.textLayerMatched.length}/3；拆层文字串层 ${row.foreign.length}；补齐文字串层 ${row.completionForeign.length}`);
}
await writeFile(join(out,'text-check.json'),JSON.stringify({note:'本批指定文案检出统计，不代表字符准确率。物体跑入文字层、影子夹带背景等错误需另行目视审阅。',rows},null,2));

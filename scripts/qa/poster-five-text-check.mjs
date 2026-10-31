import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {mergeOcrCandidates,textsFromOcr} from '../../src/core/poster/ocr.ts';
import {foreignPosterTextIssues} from '../../src/core/poster/isolation.ts';
const root='.codex/poster-five-local-20260926',out='docs/qa/poster-rebuild/five-local-20260926';
const read=async p=>JSON.parse(await readFile(p,'utf8'));const cases=await read(join(root,'cases.json')),rows=[];
const normalize=s=>s.normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
// 价格前缀与大号数字可能分成两个框；只统计文案片段是否出现，不称字符准确率。
const present=(recognized,expected)=>recognized.includes(normalize(expected))||expected.split(/\s+/).map(normalize).filter(Boolean).every(t=>recognized.includes(t));
for(const c of cases){
 const dir=join(root,c.id),source=(await read(join(dir,'ocr-source/result.json'))).texts,size={width:c.width,height:c.height};
 const sourceMerged=mergeOcrCandidates(source,size);
 // 五张的海报文案均在上部；人工区分瓶身印刷与海报文案，避免将包装字误算串层。
 const poster=sourceMerged.filter(t=>Math.max(...t.polygon.map(p=>p[1]))<c.height*.35);
 const job={sourceSize:size,texts:textsFromOcr(poster,size,size)};
 const receipt=await read(join(dir,'ming-receipt.json')),plan=await read(join(dir,'plan.json'));
 const sourceText=normalize(sourceMerged.map(t=>t.text).join('')),row={id:c.id,sourceMatched:c.copy.filter(t=>present(sourceText,t)),sourceMissing:c.copy.filter(t=>!present(sourceText,t)),textLayerMatched:[],textLayerMissing:[],foreign:[]};
 for(const [i,l]of plan.entries()){
  const items=(await read(join(dir,'ocr-ming-'+i+'/result.json'))).texts,dimensions=receipt.files[i];
  if(l.role==='text'){
   const recognized=normalize(mergeOcrCandidates(items,dimensions).map(t=>t.text).join(''));row.textLayerMatched=c.copy.filter(t=>present(recognized,t));row.textLayerMissing=c.copy.filter(t=>!present(recognized,t));
  }else row.foreign.push(...foreignPosterTextIssues(job,l,items,dimensions));
 }
 rows.push(row);console.log(c.id,`原图 ${row.sourceMatched.length}/3；文字层 ${row.textLayerMatched.length}/3；串层 OCR ${row.foreign.length} 条`);
}
await writeFile(join(out,'text-check.json'),JSON.stringify({note:'只统计本批15条指定文案，不代表广泛OCR准确率；包装字经人工区分；符号和物体粘连另作目视检查',rows},null,2));

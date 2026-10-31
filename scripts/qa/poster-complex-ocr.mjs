// 仅准备独立测试副本；原始 OCR 记录不覆盖，人工复核另存。
import {createRequire} from 'node:module';
import {readFile,writeFile,access} from 'node:fs/promises';
import {join} from 'node:path';
const require=createRequire(import.meta.url),{mergeOcrCandidates}=require('../../node_modules/.cache/poster-complete/ocr.cjs');
const out='.codex/poster-complex-five-20260927';
for(const c of JSON.parse(await readFile(join(out,'cases.json'),'utf8'))){
 const dir=join(out,c.id);try{await access(join(dir,'ocr-source/result.json'));}catch{continue;}
 const raw=JSON.parse(await readFile(join(dir,'ocr-source/result.json'),'utf8'));
 const texts=mergeOcrCandidates(raw.texts,{width:c.width,height:c.height});
 await writeFile(join(dir,'ocr-merged.json'),JSON.stringify({texts},null,2));
 console.log(c.id,JSON.stringify(texts.map((t,i)=>[i,t.text,t.polygon[0]])));
}

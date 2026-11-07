/** 证据目录只留逐组对比与关键图；中间大图移入本工作区缓存，不删除。 */
import fs from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd(),out=path.resolve('docs/qa/p13/p13-vguard'),cache=path.resolve('work/build-cache/p13-vguard/draft-evidence');
for(const dir of [out,cache])if(path.relative(root,dir).startsWith('..')||path.isAbsolute(path.relative(root,dir)))throw Error('证据落点越出本工作区');
await fs.mkdir(cache,{recursive:true});let moved=0,total=0;
const keepJson=new Set(['comparison-results.json','regression-results.json','validation.json','source-evidence.json','before-real-results.json','verified-real-results.json','balloons-gold-current-guard.json','balloons-current-guard.json','snapshot-real-results.json','autumn-baseline.json','palette-bench-w9.json','palette-bench-w14.json','palette-bench-current.json','quiet-pipeline.json']);
for(const name of await fs.readdir(out)){
 const source=path.join(out,name),stat=await fs.stat(source);if(!stat.isFile())continue;
 if(name.endsWith('.png')&&!/^(compare-.+|balloons-gold-current|balloons-current|autumn-comparison)\.png$/.test(name)||process.env.P13_QA_FINAL==='1'&&name.endsWith('.json')&&!keepJson.has(name)){await fs.rename(source,path.join(cache,Date.now()+'-'+name));moved++;}else total+=stat.size;
}
console.log(JSON.stringify({moved,evidenceMB:total/1024/1024}));

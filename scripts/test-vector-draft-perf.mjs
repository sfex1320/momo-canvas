/** P13-W5：完整合同仍拒绝坏稿；同引用读复用，候选去重/限额不动历史。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const cache=resolve('work/build-cache/p13-perf');await mkdir(cache,{recursive:true});
const output=await build({entryPoints:['src/core/vectorRebuild/draft.ts'],bundle:true,format:'esm',platform:'node',write:false});
const file=join(cache,'draft-perf.mjs');await writeFile(file,output.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?'+Date.now());
const b=JSON.parse(await readFile('work/build-cache/parts-fixtures/real-20261106/board.fixture.json','utf8')),d=b.nodes.find(n=>n.id==='n_Fs2Tt8VO').data.quickElementJob.items.find(i=>i.vectorRebuild).vectorRebuild;
const source=d.source,raw=d.candidates[0],candidate=api.normalizeVectorCandidate(raw,source);
assert.ok(api.normalizeVectorCandidate(raw,source)===candidate,'同一原候选只校验一次');
assert.ok(api.normalizeVectorCandidate(candidate,source)===candidate,'归一化后的值也是已校验身份');
assert.throws(()=>api.normalizeVectorCandidate(raw,{...source,width:source.width+1}),/尺寸|SVG/,'缓存必须绑定完整源上下文');
for(const edit of [c=>c.svg+=' ',c=>c.structured.parts[0].paths[0].anchors[0][0]=NaN,c=>c.structured.unknown=true,c=>c.quality.status='PASS',c=>c.padding='x'.repeat(6*1024*1024)]){
 const bad=structuredClone(raw);edit(bad);assert.throws(()=>api.normalizeVectorCandidate(bad,source),'新对象仍做完整校验');
}
const normalized=api.asVectorRebuildDraft(d);assert.strictEqual(api.asVectorRebuildDraft(d),normalized,'草稿按身份复用');
assert.strictEqual(api.asVectorRebuildDraft(normalized),normalized,'规范化草稿重复读不建新树');
assert.equal(normalized.candidates.length,2,'旧稿的完全重复结果在读口合并');
const candidates=Array.from({length:8},(_,n)=>({...candidate,id:'c'+n,svg:candidate.svg+' '.repeat(n),createdAt:n}));
const kept=api.compactVectorCandidates(candidates,'c0');assert.deepEqual(kept.candidates.map(c=>c.id),['c0','c5','c6','c7']);
assert.equal(kept.selectedCandidateId,'c0');assert.equal(candidates.length,8,'不改原数组/撤销快照');
const duplicate=api.compactVectorCandidates([candidate,{...candidate,id:'new-id',parameters:{...candidate.parameters}}],'new-id');
assert.equal(duplicate.candidates.length,1);assert.equal(duplicate.selectedCandidateId,candidate.id,'重复结果选中原候选');
const other=api.compactVectorCandidates([candidate,{...candidate,id:'different',parameters:{...candidate.parameters,tolerance:1.5}}],'different');assert.equal(other.candidates.length,2,'参数不同仍保留');
const corrected={...candidate,id:'different-corrections',structured:{...candidate.structured,corrections:[{kind:'paletteMerge',source:'面板相近色合并 ΔE≤40',from:['#111111'],into:'#ffffff'}]}};
assert.equal(api.compactVectorCandidates([candidate,corrected],corrected.id).candidates.length,2,'SVG 相同而校对不同必须保留，不能造成校对永远待生成');
console.log('PASS：真实候选身份缓存、源守卫、完整坏稿校验、旧稿去重、最近3个加选中、参数区分、原数组保全');

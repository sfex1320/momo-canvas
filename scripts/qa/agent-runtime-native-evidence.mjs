// 从真实落盘证据核对原工程、历史资产与局部返工，不访问或解密设置凭据。
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const out='work/agent-runs/20261016-agent-p0-native';
const read=async path=>JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)])):value;
const current=`${process.env.APPDATA}/site.jinpengi.momo`;
const before=(await read(`${out}/native-backup/boards.json`)).v1,after=(await read(`${current}/boards.json`)).v1;
const boards=[];
for(const [id,board] of Object.entries(before.boards)) {
 const restored=after.boards[id];assert.ok(restored,`原画布${id}保留`);assert.equal(restored.meta.name,board.meta.name);
 const core=n=>({id:n.id,type:n.type,parentId:n.parentId,position:n.position,data:n.data});
 assert.deepEqual(stable(restored.nodes.map(core)),stable(board.nodes.map(core)),'原节点数据、位置和产物未被改写');
 assert.deepEqual(stable(restored.edges),stable(board.edges),'原连线保留');boards.push({id,count:board.nodes.length});
}
const originalAssets=(await read(`${out}/native-backup/assets.json`)).v1.items??[];
const assets=(await read(`${current}/assets.json`)).v1.items;
for(const asset of originalAssets){const now=assets.find(a=>a.id===asset.id);assert.ok(now);assert.equal(now.path,asset.path);assert.equal(now.deletedAt,asset.deletedAt);}
const originalTemplates=(await read(`${out}/native-backup/comfy-templates.json`)).v1,templates=(await read(`${current}/comfy-templates.json`)).v1;
for(const template of originalTemplates){const now=templates.find(t=>t.id===template.id);assert.ok(now);assert.deepEqual(stable(now.workflow),stable(template.workflow));assert.deepEqual(stable(now.params),stable(template.params));}
const first=await read(`${out}/native-first-media-verified.json`),last=await read(`${out}/agent_dMprHqFkzXhuuZ-verified.json`);
for(const task of first.run.tasks.filter(t=>t.kind!=='comfy')){
 const now=last.run.tasks.find(t=>t.id===task.id);assert.deepEqual(stable(now.attempts),stable(task.attempts));assert.deepEqual(stable(now.data),stable(task.data));
}
const middle=await read(`${out}/native-middle-media-verified.json`);
const oldFiles=[];for(const f of [...first.files,...middle.files]){const bytes=await readFile(f.path);assert.equal(createHash('sha256').update(bytes).digest('hex'),f.sha256);assert.ok(assets.some(a=>a.id===f.id));oldFiles.push({id:f.id,sha256:f.sha256});}
const latest=assets.find(a=>a.id===last.files[0].id);assert.equal(latest.lineage.rootAssetId,first.files[0].id);assert.equal(latest.lineage.parentAssetId,middle.files[0].id);assert.equal(latest.agentRun.version,4);
const crossClose=await read(`${out}/native-running-across-close.json`),finished=crossClose.history.status.messages.find(m=>m[0]==='execution_success')[1].timestamp;
assert.ok(crossClose.running.includes(crossClose.job.id));assert.ok(finished>crossClose.closedAt,'必须在原生退出后后台才完成');
const result={classification:'Passed (Real) / 原工程保留、原资产保留与仅Comfy局部返工',boards,originalAssetCount:originalAssets.length,originalTemplateCount:originalTemplates.length,oldFiles,latest:{id:latest.id,lineage:latest.lineage,agentRun:latest.agentRun},backendCompletedAfterCloseMs:finished-crossClose.closedAt,unaffectedTaskAttempts:last.run.tasks.filter(t=>t.kind!=='comfy').map(t=>({id:t.id,attempts:t.attempts.length}))};
await writeFile(`${out}/native-preservation.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));

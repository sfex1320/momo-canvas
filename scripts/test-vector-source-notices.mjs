// 真实 Cargo 元数据及隔离源码副本；负例不得写回产品资源。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const root=process.cwd();
const evidence=path.resolve('work/agent-runs/20261021-vector-timeout');
const stage=await fs.mkdtemp(path.join(evidence,'notices-proof-test-'));
const tool=path.join(stage,'tools/vector'),worker=path.join(tool,'worker');
await fs.mkdir(path.join(worker,'src'),{recursive:true});
for(const name of ['Cargo.toml','Cargo.lock'])await fs.copyFile(path.join(root,'tools/vector/worker',name),path.join(worker,name));
await fs.writeFile(path.join(worker,'src/lib.rs'),'// 仅供cargo metadata定位target，不编译。\n');
await fs.cp(path.join(root,'tools/vector/worker/vendor'),path.join(worker,'vendor'),{recursive:true});
await fs.cp(path.join(root,'tools/vector/worker/licenses'),path.join(worker,'licenses'),{recursive:true});
await fs.copyFile(path.join(root,'tools/vector/dependency-notices.mjs'),path.join(tool,'dependency-notices.mjs'));
const manifest=path.join(worker,'vendor/kurbo/MOMO_SOURCE.json');
const original=JSON.parse(await fs.readFile(manifest,'utf8'));
const cases=[
 ['完整清单',p=>p,true],
 ['空哈希清单',p=>({...p,filesSha256:{}}),false],
 ['遗漏实际源码',p=>{delete p.filesSha256['src/cubicbez.rs'];return p;},false],
 ['越界路径',p=>{p.filesSha256['../outside']='0'.repeat(64);return p;},false],
 ['非法哈希',p=>{p.filesSha256['Cargo.toml']='not-a-hash';return p;},false],
 ['清单版本错误',p=>({...p,schemaVersion:999}),false],
];
const rows=[];
for(const[name,mutate,shouldPass]of cases){
 await fs.writeFile(manifest,JSON.stringify(mutate(structuredClone(original)),null,2));
 const r=spawnSync(process.execPath,[path.join(tool,'dependency-notices.mjs')],{cwd:stage,encoding:'utf8',windowsHide:true,timeout:60000});
 const passed=shouldPass?r.status===0:r.status!==0&&r.status!==null;
 rows.push({name,passed,exitCode:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message});
 console.log(`${passed?'PASS':'FAIL'} ${name} exit=${r.status}`);
}
await fs.writeFile(path.join(stage,'results.json'),JSON.stringify(rows,null,2));
console.log(`证据：${stage}`);
assert.ok(rows.every(r=>r.passed),'来源清单必须完整且拒绝非法路径/版本/哈希');

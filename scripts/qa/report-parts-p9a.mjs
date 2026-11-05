/** 汇总 P9a 同轮基线、复跑日志及实际文件差异；不改业务源码。 */
import {readFile,writeFile,readdir,mkdir} from 'node:fs/promises';
import {join,relative,dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=resolve('docs/qa/parts-workflow-20261104/p9a');
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const walk=async dir=>{const all=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isDirectory())all.push(...await walk(p));else all.push(p);}return all;};
const reports=async dir=>{
 let total=0,found=false;for(const p of await walk(dir)){if(!/(?:^|[\\/])(?:runtime-)?results\.json$/.test(p))continue;const j=await read(p),n=j.passed??j.count??(typeof j.checks==='number'?j.checks:Array.isArray(j.checks)?j.checks.filter(c=>typeof c==='string'||c.pass===true).length:undefined);if(typeof n==='number'){total+=n;found=true;}}
 return found?total:undefined;
};
const baseline=await read(join(root,'before/commands.json')),latest=new Map();
for(const phase of ['after','after-r2','after-r3']){try{for(const c of await read(join(root,phase,'commands.json')))latest.set(c.command,c);}catch{}}
const rows=[];
for(const b of baseline){const a=latest.get(b.command);rows.push({command:b.command,before:{exitCode:b.exitCode,passed:await reports(dirname(b.log))??b.passed,log:relative(root,b.log)},after:a?{exitCode:a.exitCode,passed:await reports(dirname(a.log))??a.passed,log:relative(root,a.log)}:undefined});}
await writeFile(join(root,'command-comparison.json'),JSON.stringify(rows,null,2));
const testName=c=>c.replace(/^node /,'').replace(/^scripts\//,'');
const table=['| 命令（node 前缀省略） | 改动前：退出码 / 通过数 | 改动后：退出码 / 通过数 |','|---|---:|---:|',...rows.map(r=>`| \`${testName(r.command)}\` | ${r.before.exitCode} / ${r.before.passed||'—'} | ${r.after?.exitCode??'未执行'} / ${r.after?.passed||'—'} |`)];
await writeFile(join(root,'commands.md'),table.join('\n')+'\n\n通过数按真实结果 JSON 汇总，包含脚本串行调用的子套件；类型检查和构建不虚构用例数。完整日志链接见 command-comparison.json。\n');
const review=join(root,'review');await mkdir(review,{recursive:true});let patch='';const changed=[];
for(const base of await walk(join(root,'before/source'))){const file=relative(join(root,'before/source'),base).replaceAll('\\','/');let after;try{after=await readFile(file);}catch{continue;}const before=await readFile(base);if(before.equals(after))continue;
 const diff=spawnSync('git',['--no-pager','diff','--no-index','--ignore-space-at-eol','--',base,resolve(file)],{encoding:'utf8',windowsHide:true});if(!diff.stdout)continue;patch+=diff.stdout;changed.push({file,beforeSha256:createHash('sha256').update(before).digest('hex'),afterSha256:createHash('sha256').update(after).digest('hex')});
}
for(const file of ['scripts/test-parts-assemble.mjs','scripts/test-photoshop-tiff-runtime.mjs','scripts/test-parts-p9a-runtime.mjs','scripts/qa/parts-p9a.html','scripts/qa/parts-p9a.tsx','scripts/qa/run-parts-p9a.mjs','scripts/qa/report-parts-p9a.mjs'])changed.push({file,afterSha256:createHash('sha256').update(await readFile(file)).digest('hex'),note:'新增文件或未纳入首轮源码快照的限定测试修改，详见 README'});
await writeFile(join(review,'source.patch'),patch);await writeFile(join(review,'changed-files.json'),JSON.stringify(changed,null,2));
console.log(JSON.stringify({commands:rows.length,allPassed:rows.every(r=>r.after?.exitCode===0),changedFiles:changed.length}));

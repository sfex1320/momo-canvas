// 检查真实附件经过前端压缩与原生桥接后的识别结构；数量不代表边缘精度验收。
import {createRequire} from 'node:module';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir='docs/qa/scene-composite/codex-vision-20260927';
const response=JSON.parse(await readFile(join(dir,'vision-response.json'),'utf8'));
const built=await build({entryPoints:['src/core/sceneComposite/analysis.ts'],bundle:true,format:'cjs',platform:'node',write:false});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);
const analysis=mod.exports.parseSceneAnalysis(mod.exports.parseSceneJson(response.text));
assert.ok(analysis.regions.length>0);
await writeFile(join(dir,'plan.json'),JSON.stringify(analysis,null,2));
// 临时会话不应产生新的会话文件，仅检查本日文件名，不读取其它会话内容。
const names=await readdir(join(homedir(),'.codex/sessions/2026/09/27'));
const persisted=names.some(name=>name.includes(response.threadId));
assert.equal(persisted,false,'后台识图不应写出可见持久会话');
const receipt={channel:response.channel,threadId:response.threadId,ephemeral:response.ephemeral,persistedSessionFile:persisted,regions:analysis.regions.map(r=>r.name),warnings:analysis.warnings,desktopUiTested:false};
await writeFile(join(dir,'vision-receipt.json'),JSON.stringify(receipt,null,2));
console.log(JSON.stringify(receipt,null,2));

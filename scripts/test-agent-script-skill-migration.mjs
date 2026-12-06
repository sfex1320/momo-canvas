// 真实种子、原文加载与目录合并；纯离线，不调用模型、不读取用户状态。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync,statSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
const root=resolve('.'),checkout=resolve(process.env.MOMO_SKILL_CHECKOUT||root);
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve(join(root,'node_modules/vite/package.json')))('esbuild');
const source=file=>existsSync(join(checkout,file))?join(checkout,file):join(root,file);
const legacy=`---
name: script-writing
description: 目标需要生成剧本、角色设定、场景或镜头文本时使用。
---
# 剧本与素材定义

保留用户指定题材、时长、对白和视觉约束。输出故事目标、冲突、因果动作、场景和人物表，再写可执行镜头段落；每镜包含稳定 shot_id、开始/结束毫秒、剧情目的、对白、动作、机位和所需参考素材。总时长要可求和，不以“约两分钟”掩盖不完整段落。

角色设定记录年龄、外观、服装、关键道具、不可变特征；场景记录入口、光源、空间尺度和固定物。分镜引用这些定义，不在不同镜头悄悄变装或改变持物手。素材尚未生成时明确写“待生成”，不能伪造已存在的资产 ID。

修改第三镜时仅重写该镜及确有连续性影响的后续镜头，列明影响理由；保留其余镜头内容。输出作品正文和必要结构数据，不输出私有思维过程。
`;
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`export * from ${JSON.stringify(source('src/core/skillCatalog.ts'))};export * from ${JSON.stringify(source('src/core/agentRuntime/skillSeeds.ts'))};`,resolveDir:root},bundle:true,write:false,platform:'node',format:'cjs',logLevel:'error',plugins:[{name:'真实Skill原文与镜像依赖',setup(b){
 b.onResolve({filter:/\?raw$/},a=>{const file=resolve(a.resolveDir,a.path.slice(0,-4));return {path:existsSync(file)?file:join(root,relative(checkout,file)),namespace:'raw'};});
 b.onLoad({filter:/.*/,namespace:'raw'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));
 b.onResolve({filter:/.*/},a=>{
  if(!a.path.startsWith('.')&&!/^[a-z]:[\\/]/i.test(a.path))return;
  const file=resolve(a.resolveDir,a.path),names=[file,file+'.ts',file+'.tsx'],isFile=p=>existsSync(p)&&statSync(p).isFile();
  const found=names.find(isFile)||names.map(p=>join(root,relative(checkout,p))).find(isFile);if(found)return {path:found};
 });
}}]});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);
const {agentRuntimeSkillSeeds,mergeSkillCatalog}=m.exports,seeds=agentRuntimeSkillSeeds(),id='builtin-agent-script-writing',actual=seeds.find(s=>s.id===id);
const next={...actual,version:'1.1.0',instructions:'当前节点的唯一输出合同'};
const old={...actual,name:'我的写作规则',description:'用户说明',version:'1.0.0',instructions:legacy,enabled:false,starred:true,createdAt:7,updatedAt:9};
const rawSkill=await readFile(source('skills/script-writing/SKILL.md'),'utf8');
let passed=0,failed=0;
const test=(name,fn)=>{try{fn();passed++;console.log('通过：'+name);}catch(error){failed++;console.error('失败：'+name+'\n'+(error.stack||error));}};
const merge=(installed,deleted=[],builtins=[next])=>mergeSkillCatalog(builtins,installed,deleted);
test('真实script-writing种子保持1.1.0，正文读取实际SKILL文件；规划种子版本同步核对',()=>{
 assert.equal(actual.version,'1.1.0');assert.notEqual(actual.instructions.replace(/\r\n/g,'\n'),legacy);
 assert.equal(actual.instructions,rawSkill);
 for(const seed of seeds.filter(s=>s.id!==id))assert.equal(seed.version,seed.id==='builtin-agent-autonomous-task-planning'?'1.1.0':'1.0.0');
});
test('未修改的旧原文升级，只替换指令与版本并保留改名启停收藏及全部字段',()=>{
 assert.deepEqual(merge([old])[0],{...old,version:'1.1.0',instructions:next.instructions});
});
test('CRLF差异允许升级',()=>{
 const item={...old,instructions:legacy.replace(/\n/g,'\r\n')};assert.deepEqual(merge([item])[0],{...item,version:'1.1.0',instructions:next.instructions});
});
for(const instructions of [legacy+'用户补充',legacy+'\n',' '+legacy,legacy.replace('冲突','转折'),legacy.slice(0,-1),'自写短规则'])test('修改旧指令不升级：'+JSON.stringify(instructions.slice(-12)),()=>{
 const item={...old,instructions};assert.deepEqual(merge([item])[0],item);
});
test('用户导入来源即使id/版本/原文相同也不升级',()=>{
 const item={...old,source:'import'};assert.deepEqual(merge([item])[0],item);
});
for(const version of ['0.9.0','1.0.1','1.1.0','2.0.0'])test('其它版本不升级：'+version,()=>{
 const item={...old,version};assert.deepEqual(merge([item])[0],item);
});
test('删除标记同时过滤新种子和旧保存项，且不修改删除记录',()=>{
 const deleted=[id,'builtin-removed'],before=[...deleted];assert.deepEqual(merge([old],deleted),[]);assert.deepEqual(deleted,before);
});
test('真实种子合并旧保存项升级且二次加载幂等',()=>{
 const merged=mergeSkillCatalog(seeds,[old],[]),upgraded=merged.find(s=>s.id===id);assert.equal(upgraded.version,'1.1.0');assert.equal(upgraded.instructions,actual.instructions);assert.deepEqual(mergeSkillCatalog(seeds,merged,[]),merged);
});
test('其它builtin保留其用户偏好与原指令，不套用脚本迁移',()=>{
 const other={...old,id:'builtin-agent-quality-review',name:'用户质量规则'};const otherSeed={...next,id:other.id};assert.deepEqual(merge([other],[],[next,otherSeed]).find(s=>s.id===other.id),other);
});
test('非目标id即使携带旧脚本原文也不升级',()=>{
 const other={...old,id:'builtin-other'};assert.deepEqual(merge([other]).find(s=>s.id===other.id),other);
});
test('缺失对应内置种子时不擅自重写已保存项',()=>{
 assert.deepEqual(merge([old],[],[]),[old]);
});
test('内置目标尚未升级时不执行跨版本迁移',()=>{
 assert.deepEqual(merge([old],[],[{...next,version:'1.0.0'}])[0],old);
});
test('合并不原位修改种子和已保存对象',()=>{
 const builtins=[structuredClone(next)],installed=[structuredClone(old)],before={builtins:structuredClone(builtins),installed:structuredClone(installed)};mergeSkillCatalog(builtins,installed,[]);assert.deepEqual({builtins,installed},before);
});
console.log(`${passed} 项通过，${failed} 项失败；真实种子/Skill文件/merge模块，未调用模型或持久化用户状态。`);process.exitCode=failed?1:0;

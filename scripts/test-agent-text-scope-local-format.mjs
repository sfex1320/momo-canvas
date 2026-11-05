import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=fs.readFileSync('src/core/agentRuntime/content.ts','utf8');
const file=ts.createSourceFile('content.ts',source,ts.ScriptTarget.Latest,true);
const fn=file.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='assertAgentContentTaskScope');
assert.ok(fn,'未找到范围守卫');
const js=ts.transpileModule(fn.getText(file).replace(/^export\s+/,''),{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
const guard=new Function(js+';return assertAgentContentTaskScope;')();
const tasks=[{kind:'llmText'},{kind:'imageGen'}], tests=[
 ['真实复现：局部正文与插画', '请建立一个持续自主创作任务，由你调度合适的子代理实际完成，并在当前画布上实时呈现以下成果：1）根据故事梗概写一段约150字的短剧本正文，包含场景、动作和一句对白，只输出剧本正文；2）为剧本中最关键的一幕生成1张不含任何文字的插画；3）全部完成后用真实排版工具把整个画布整理清楚。故事梗概：雨夜，旧书店的老店主发现一本会自己翻页的旧日记，日记里写着明天才会发生的事。',false],
 ['句首正文', '只输出剧本正文。',true],
 ['请字句首且否定图片', '请只交付文字稿，不生成图片。',true],
 ['逗号后显式本轮', '先整理思路，本轮只交付文字稿。',true],
 ['列表局部正文', '1）写剧本，只输出正文；2）不生成任何媒体',false],
 ['媒体要求与句首正文冲突', '只输出剧本正文。然后生成一张插画。',false],
 ['显式范围与媒体冲突', '本轮只交付文字稿。然后生成一张插画。',true],
 ['列表项句首', '1）只输出正文；2）整理画布。',false],
 ['白名单仍生效', '只允许 prompt 和 llmText。',true],
];
let pass=0;for(const [name,text,blocked] of tests){try{if(blocked)assert.throws(()=>guard(text,tasks),/文字阶段/);else assert.doesNotThrow(()=>guard(text,tasks));console.log('PASS '+name);pass++;}catch(e){console.error('FAIL '+name+': '+e.message);}}
console.log(`${pass}/${tests.length} 通过`);if(pass!==tests.length)process.exitCode=1;

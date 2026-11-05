import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { SKILL_CONTEXTS } from '../src/core/skillTypes.ts';

// 从组件提取实际纯函数；不运行组件，也不加载 store、AI 分析或导入服务。
const ts = createRequire(import.meta.url)('typescript');
const source = ts.createSourceFile('SkillManager.tsx', readFileSync(new URL('../src/modules/skills/SkillManager.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['SKILL_FILTER_CONTEXTS', 'skillMatchesFilter', 'countSkillFilters'];
const code = source.statements.filter(s => ts.isFunctionDeclaration(s) ? names.includes(s.name?.text) : ts.isVariableStatement(s) && s.declarationList.declarations.some(d => names.includes(d.name.getText(source)))).map(s => s.getText(source)).join('\n');
const { skillMatchesFilter, countSkillFilters } = await import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText).toString('base64')}`);
assert.equal(typeof skillMatchesFilter, 'function', '组件必须提供分类纯函数');
const text = { contexts: ['prompt.text'] };
const image = { contexts: ['prompt.image', 'studio.image'] };
const video = { contexts: ['director.project', 'studio.mv'] };
const multi = { contexts: ['prompt.text', 'agent.image', 'agent.video'] };
const empty = { contexts: [] };
assert.ok(skillMatchesFilter(text, 'text'));
assert.ok(!skillMatchesFilter(text, 'image'));
for (const category of ['text', 'image', 'video']) assert.ok(skillMatchesFilter(multi, category));
assert.ok(skillMatchesFilter(empty, 'uncategorized'));
assert.ok(!skillMatchesFilter(image, 'uncategorized'));
assert.ok(!skillMatchesFilter(empty, 'video'));
const expected = { 'prompt.text': 'text', 'prompt.image': 'image', 'agent.image': 'image', 'studio.image': 'image', 'poster.layout': 'image', 'ecom.layout': 'image', 'prompt.video': 'video', 'agent.video': 'video', 'director.project': 'video', 'director.segment': 'video', 'studio.director': 'video', 'studio.mv': 'video' };
for (const context of SKILL_CONTEXTS) {
  for (const category of ['text', 'image', 'video']) assert.equal(skillMatchesFilter({ contexts: [context] }, category), expected[context] === category, context);
}
const skills = [text, image, video, multi, empty];
assert.ok(skills.every(s => skillMatchesFilter(s, 'all')));
assert.deepEqual(countSkillFilters(skills), { all: 5, text: 2, image: 2, video: 2, uncategorized: 1 });
assert.deepEqual(countSkillFilters([]), { all: 0, text: 0, image: 0, video: 0, uncategorized: 0 });
console.log('通过：全部 12 个上下文映射、单分类、多分类、未分类与去重计数。');

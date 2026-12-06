import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const req = createRequire(import.meta.url), esbuild = createRequire(req.resolve('vite'))('esbuild');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-f/recipes-test');
await fs.mkdir(out, { recursive: true });
const file = 'src/core/directorRecipes.ts';
assert.ok(await fs.access(file).then(() => true, () => false), '缺少可在预检前调用的核心配方清理');
const built = await esbuild.build({ entryPoints: [file], bundle: true, write: false, platform: 'node', format: 'esm' });
const modulePath = path.join(out, 'recipes.mjs');
await fs.writeFile(modulePath, built.outputFiles[0].text);
const { pruneDeadRecipeProject } = await import(pathToFileURL(modulePath).href);
const ts = req('typescript');
async function originalFunctions(file, names, ports, extra = '') {
  const source = await fs.readFile(file, 'utf8'), ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const parts = ast.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text)).map(n => n.getText(ast).replace(/^export\s+/, ''));
  assert.equal(parts.length, names.length);
  const code = ts.transpileModule(parts.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return Function('ports', `const {${Object.keys(ports)}} = ports; ${extra}\n${code}\nreturn {${names}};`)(ports);
}
const tests = [];
function test(name, fn) { try { fn(); tests.push({ name, status: 'PASS' }); } catch (e) { tests.push({ name, status: 'FAIL', error: String(e) }); } }
const valid = { id: 'valid', engine: 'comfy', templateId: 'live', name: '在用' };
const remote = { id: 'remote', engine: 'provider', name: '手选远程' };
const dead = { id: 'dead', engine: 'comfy', templateId: 'gone', name: '旧模板' };
const fixture = () => ({ id: 'p', recipes: [valid, dead, remote], defaultRecipeId: 'valid', scenes: [{ id: 'scene', segments: [{ id: 's1', recipeId: 'dead' }, { id: 's2', recipeId: 'orphan' }, { id: 's3', recipeId: 'remote' }] }] });
test('删除死配方和孤儿片段引用，回落仍可用的项目默认；远程和有效配方保留', () => {
  const p = fixture(), before = structuredClone(p), result = pruneDeadRecipeProject(p, [{ id: 'live' }]);
  assert.equal(result.removedCount, 1);
  assert.deepEqual(result.project.recipes, [valid, remote]);
  assert.equal(result.project.defaultRecipeId, 'valid');
  assert.equal(result.project.scenes[0].segments[0].recipeId, undefined);
  assert.equal(result.project.scenes[0].segments[1].recipeId, undefined);
  assert.equal(result.project.scenes[0].segments[2].recipeId, 'remote');
  assert.deepEqual(p, before, '不能修改输入项目');
});
test('默认死配方清空，保留片段和Take历史；重复清理返回同一引用', () => {
  const p = fixture(); p.defaultRecipeId = 'dead'; p.scenes[0].segments[0].takes = [{ id: 'old', recipeSnapshot: dead }];
  const clean = pruneDeadRecipeProject(p, [{ id: 'live' }]).project;
  assert.equal(clean.defaultRecipeId, undefined);
  assert.deepEqual(clean.scenes[0].segments[0].takes, p.scenes[0].segments[0].takes);
  assert.equal(pruneDeadRecipeProject(clean, [{ id: 'live' }]).project, clean);
});
test('只有孤儿引用也能清理，尚未选择模板的新配方不误删', () => {
  const p = fixture(); p.recipes = [{ id: 'draft', engine: 'comfy' }]; p.defaultRecipeId = 'orphan';
  const clean = pruneDeadRecipeProject(p, []).project;
  assert.equal(clean.defaultRecipeId, undefined);
  assert.equal(clean.recipes.length, 1);
  assert.ok(clean.scenes[0].segments.every(s => s.recipeId === undefined));
});
async function atest(name, fn) { try { await fn(); tests.push({ name, status: 'PASS' }); } catch (e) { tests.push({ name, status: 'FAIL', error: String(e) }); } }
await atest('模板加载完成前不清理；准备项目先加载模板、写回一次并使用最新默认', async () => {
  let current = fixture(), writes = 0, loaded = false, notices = 0;
  const comfy = { getState: () => ({ loaded, templates: loaded ? [{ id: 'live' }] : [], init: async () => { loaded = true; } }) };
  const director = { getState: () => ({ getById: () => current, updateProject: (_id, patch) => { writes++; current = { ...current, ...patch }; } }) };
  const api = await originalFunctions('src/core/directorRecipeState.ts', ['pruneDeadRecipes', 'prepareDirectorProjectRecipes'], { useComfy: comfy, useDirector: director, toast: () => notices++, pruneDeadRecipeProject });
  assert.equal(api.pruneDeadRecipes('p'), current); assert.equal(writes, 0);
  const cleaned = await api.prepareDirectorProjectRecipes(current);
  assert.equal(writes, 1); assert.equal(notices, 1); assert.equal(cleaned, current);
  assert.equal(cleaned.scenes[0].segments[0].recipeId, undefined);
  await api.prepareDirectorProjectRecipes(cleaned); assert.equal(writes, 1);
});
await atest('预检先清配方再收集范围；无入口在提交之前阻止并给出中文配置位置', async () => {
  const calls = [], p = fixture(); p.recipes = [dead]; p.defaultRecipeId = 'dead';
  const ports = {
    prepareDirectorProjectRecipes: async project => { calls.push('prepare'); return pruneDeadRecipeProject(project, []).project; },
    collectBatchTasks: project => { calls.push('collect'); assert.equal(project.recipes.length, 0); return project.scenes[0].segments.map(segment => ({ segment, kind: 'video' })); },
    useComfy: { getState: () => ({ templates: [] }) }, storySegments: project => project.scenes[0].segments,
    useSettings: { getState: () => ({ settings: { comfy: { host: '' } } }) },
    resolveModelCard: () => { throw Error('没有默认模型'); }, unrefinedSegments: () => [],
    DIRECTOR_RECIPE_GUIDANCE: '请在顶部「生成配方」选择模板，或到「设置 → ComfyUI 模板」导入 H3 多参考视频工作流',
  };
  const api = await originalFunctions('src/core/directorPrecheck.ts', ['precheckBatch', 'segRecipe', 'comfyOnline', 'slotCounts'], ports);
  const result = await api.precheckBatch(p, 'missing');
  assert.deepEqual(calls, ['prepare', 'collect']);
  assert.equal(result.blockedSegIds.size, 3);
  assert.ok(result.issues.some(i => i.level === 'blocker' && /设置 → ComfyUI 模板/.test(i.message)));
});
await atest('三/四/五个图片入口的H3 Ref2VA都识别为多参考视频，来源名称不影响入口容量', async () => {
  const ports = { isImageLoaderClass: ct => /loadimage/i.test(ct), isVideoLoaderClass: ct => /loadvideo|videoload/i.test(ct), isAudioLoaderClass: ct => /loadaudio|audioload/i.test(ct) };
  const { directorRecipeForTemplate } = await originalFunctions('src/core/directorRecipeSupport.ts', ['directorRecipeForTemplate'], ports);
  for (const count of [3, 4, 5]) {
    const tpl = { id: `tpl-${count}`, name: 'YZ金鱼_作者原始工作流', workflow: { 20: { class_type: 'MiniMaxH3ReferenceToVideo', inputs: {} } } };
    for (let n = 1; n <= count; n++) tpl.workflow[n] = { class_type: 'LoadImage', inputs: { image: `${n}.png` } };
    const recipe = directorRecipeForTemplate(tpl, 'recipe');
    assert.equal(recipe.output, 'video'); assert.equal(recipe.mode, 'r2v');
    assert.equal(recipe.capabilitySnapshot.referenceImages, count);
    assert.equal(recipe.capabilitySnapshot.referenceVideos, 0); assert.equal(recipe.capabilitySnapshot.referenceAudio, 0);
    assert.equal(recipe.capabilitySnapshot.firstFrame, false); assert.equal(recipe.capabilitySnapshot.lastFrame, false);
  }
});
await atest('H3首尾帧模板和文生图保持各自输出和模式', async () => {
  const ports = { isImageLoaderClass: ct => /loadimage/i.test(ct), isVideoLoaderClass: ct => /loadvideo|videoload/i.test(ct), isAudioLoaderClass: ct => /loadaudio|audioload/i.test(ct) };
  const { directorRecipeForTemplate } = await originalFunctions('src/core/directorRecipeSupport.ts', ['directorRecipeForTemplate'], ports);
  const base = { id: 'base', name: 'FL2VA 验收', workflow: { 1: { class_type: 'LoadImage', _meta: { title: '首帧' }, inputs: {} }, 2: { class_type: 'LoadImage', _meta: { title: '尾帧' }, inputs: {} }, 9: { class_type: 'MiniMaxH3ImageToVideo', inputs: {} } } };
  const recipe = directorRecipeForTemplate(base, 'r');
  assert.equal(recipe.output, 'video'); assert.equal(recipe.mode, 'fl2v');
  assert.equal(recipe.capabilitySnapshot.firstFrame, true); assert.equal(recipe.capabilitySnapshot.lastFrame, true);
  const img = directorRecipeForTemplate({ id: 'img', name: 'MiniMax H3文生图', workflow: { 1: { class_type: 'SaveImage', inputs: {} } } }, 'image');
  assert.equal(img.output, 'image'); assert.equal(img.mode, 't2i');
});
await fs.writeFile(path.join(out, 'result.json'), JSON.stringify({ tests }, null, 2));
console.log(JSON.stringify({ tests }));
if (tests.some(t => t.status === 'FAIL')) process.exitCode = 1;

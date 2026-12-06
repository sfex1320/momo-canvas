import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { pathToFileURL } from 'node:url';
register(pathToFileURL(process.cwd() + '/scripts/ts-resolve-hook.mjs'));
const require = createRequire(import.meta.url);
const { transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const ts = require('typescript');

// 执行真实导入函数，隔离持久化和 UI；不把文件选择、取消等无关行为伪装成导入。
const source = readFileSync('src/modules/studio/scripts/ScriptLibraryStation.tsx', 'utf8');
const tree = ts.createSourceFile('station.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let arrow;
const visit = n => {
  if (ts.isVariableDeclaration(n) && n.name.getText(tree) === 'ingestIntoNewProject') arrow = n.initializer.getText(tree);
  ts.forEachChild(n, visit);
};
visit(tree);
assert.ok(arrow, '须测试真实新项目导入入口');
const plain = (await transform(`const run = ${arrow.replace('(await import("../../../core/directorContext")).useDirectorCtx', 'useDirectorCtx')};`, { loader: 'ts', target: 'es2022' })).code;
const makeProject = (patch = {}) => ({
  id: 'empty', nodeId: 'director-node', boardId: 'board', name: '未命名项目',
  createdAt: 1, updatedAt: 1, script: '', characters: [], scenes: [], recipes: [], globalSlots: [], timeline: [],
  scripts: [], mvProjects: [], imageStudio: {}, postTimeline: { titleCards: [], subtitles: [], clipOverrides: {} }, ...patch,
});
let api;
try { api = await import('../src/core/studio/projectEmpty.ts'); } catch { /* 先验证旧入口的失败，再新增纯判定。 */ }
const testImport = async (initial, expectedCreates, assetOverrides = {}, jobs = []) => {
  const projects = [structuredClone(initial)];
  const state = {
    getById: id => projects.find(p => p.id === id),
    updateProject: (id, patch) => Object.assign(projects.find(p => p.id === id), patch),
    addImportedProject: p => projects.unshift(p),
  };
  const messages = [];
  const deps = {
    project: initial, useDirector: { getState: () => state }, updateProject: state.updateProject,
    useAssets: { getState: () => ({ loaded: true, items: [], trash: [], ...assetOverrides }) },
    useJobCenter: { getState: () => ({ jobs }) },
    isPristineEmptyProject: api?.isPristineEmptyProject,
    createScriptDoc: (id, _file, body) => {
      state.updateProject(id, { scripts: [{ id: 'doc', title: '测试剧本', versions: [{ body }] }] });
      return { docId: 'doc', insp: { kind: 'full', title: '测试剧本', segments: [] } };
    },
    uid: () => 'new-project', DIRECTOR_SCHEMA_VERSION: 6,
    useDirectorCtx: { getState: () => ({ setSeg() {}, setCompare() {} }) },
    useUi: { setState() {}, getState: () => ({ toast: m => messages.push(m) }) },
    matchZhCounterpartDoc: () => null,
  };
  const run = new Function('deps', `const { ${Object.keys(deps).join(',')} } = deps; ${plain}; return run;`)(deps);
  await run('故事.txt', '一个完整故事');
  assert.equal(projects.length - 1, expectedCreates, '严格空白项目应复用；已有内容须另建独立项目');
  if (!expectedCreates) {
    assert.equal(projects[0].id, initial.id);
    assert.equal(projects[0].nodeId, initial.nodeId);
    assert.equal(projects[0].boardId, initial.boardId);
    assert.equal(projects[0].name, '测试剧本');
    assert.equal(projects[0].scripts[0].versions[0].body, '一个完整故事');
    assert.match(messages[0], /复用/);
  }
};
await testImport(makeProject(), 0);
await testImport(makeProject({ script: '已有故事' }), 1);
await testImport(makeProject({ name: '我命名的空项目' }), 1);
await testImport(makeProject(), 1, { loaded: false });
await testImport(makeProject(), 1, { trash: [{ director: { projectId: 'empty' } }] });
await testImport(makeProject(), 1, {}, [{ projectId: 'empty', status: 'running' }]);

assert.ok(api, '空项目判定须为可独立测试的纯函数');
const p = makeProject();
assert.equal(api.isPristineEmptyProject(p), true);
for (const patch of [
  { name: '已命名' }, { script: '正文' }, { scenes: [{ segments: [] }] },
  { scripts: [{ versions: [{ body: '' }] }] }, { characters: [{}] }, { globalSlots: [{}] },
  { workspace: { rootPath: 'G:/project' } }, { recipes: [{}] }, { timeline: [{}] },
  { imageStudio: { history: [{}] } }, { audioTracks: [{}] }, { directorProposals: [{}] },
  { directorSession: { messages: [{}] } }, { visualReviews: [{}] }, { deliveries: [{}] },
  { packageArchive: {} }, { agentStoryboard: {} }, { agentStyleBible: {} },
  { ruleSet: { positive: { style: '手写风格' } } },
]) assert.equal(api.isPristineEmptyProject({ ...p, ...patch }), false, JSON.stringify(patch));
assert.equal(api.isPristineEmptyProject(p, [{ director: { projectId: p.id } }]), false);
assert.equal(api.isPristineEmptyProject(p, [{ projectMirrors: { [p.id]: 'path' } }]), false);
assert.equal(api.isPristineEmptyProject(p, [], [p.id]), false, '在途任务不能清理或复用');
assert.deepEqual(api.emptyProjectIds([p, { ...p, id: 'other' }], [], [p.id]), ['other']);

// 执行切换器真实确认回调：只清理确认过且此刻仍为空的项目，继续保留正在运行与新变化的项目。
const shellSource = readFileSync('src/modules/studio/StudioShell.tsx', 'utf8');
const shellTree = ts.createSourceFile('shell.tsx', shellSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let cleanupArrow;
const findCleanup = n => {
  if (ts.isVariableDeclaration(n) && n.name.getText(shellTree) === 'cleanEmptyProjects') cleanupArrow = n.initializer.getText(shellTree);
  ts.forEachChild(n, findCleanup);
};
findCleanup(shellTree);
assert.ok(cleanupArrow, '须有确认后执行的清理回调');
const cleanupPlain = (await transform(`const clean = ${cleanupArrow};`, { loader: 'ts', target: 'es2022' })).code;
const runCleanup = assetsLoaded => {
  const current = makeProject({ id: 'current' });
  const state = {
    projects: [current, makeProject({ id: 'a' }), makeProject({ id: 'b', script: '确认时已经写入' }), makeProject({ id: 'busy' }), makeProject({ id: 'new' })],
    archived: [],
    archiveProject: id => { const p = state.projects.find(p => p.id === id); state.projects = state.projects.filter(p => p.id !== id); state.archived.unshift(p); },
    addImportedProject: p => state.projects.unshift(p),
    purgeArchived: id => { state.archived = state.archived.filter(p => p.id !== id); },
  };
  const messages = [], previews = [];
  const deps = {
    current, cleanupPreview: ['a', 'b', 'busy'], emptyProjectIds: api.emptyProjectIds,
    useDirector: { getState: () => state },
    useAssets: { getState: () => ({ loaded: assetsLoaded, items: [], trash: [] }) },
    useJobCenter: { getState: () => ({ jobs: [{ projectId: 'busy', status: 'running' }] }) },
    setCleanupPreview: p => previews.push(p),
    useUi: { getState: () => ({ toast: (...args) => messages.push(args) }) },
  };
  const clean = new Function('deps', `const { ${Object.keys(deps).join(',')} } = deps; ${cleanupPlain}; return clean;`)(deps);
  clean();
  assert.deepEqual(previews, [null]);
  if (!assetsLoaded) {
    assert.equal(state.archived.length, 0, '素材未加载时不能清理');
    return;
  }
  assert.deepEqual(state.archived.map(p => p.id), ['a']);
  assert.deepEqual(state.projects.map(p => p.id), ['current', 'b', 'busy', 'new']);
  assert.match(messages[0][0], /1 个空项目.*已变化的项目已保留/);
  assert.equal(messages[0][2].label, '撤销清理');
  messages[0][2].run();
  assert.equal(state.archived.length, 0);
  assert.equal(state.projects.filter(p => p.id === 'a').length, 1, '撤销恢复一次');
  messages[0][2].run();
  assert.equal(state.projects.filter(p => p.id === 'a').length, 1, '重复撤销不产生重复项目');
};
runCleanup(true);
runCleanup(false);
console.log('通过：严格空项目判定、素材/任务保护、真实导入复用与故事隔离、清理确认时复核、归档撤销。');

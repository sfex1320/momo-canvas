import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const { build, transformSync } = createRequire(require.resolve('vite/package.json'))('esbuild');
const ts = require('typescript');
const serviceSource = await readFile(new URL('../src/core/services/comfy.ts', import.meta.url), 'utf8');
const serviceAst = ts.createSourceFile('comfy.ts', serviceSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const variantDeclarations = serviceAst.statements.filter(statement => ts.isFunctionDeclaration(statement) && ['activeVariant', 'findVariant'].includes(statement.name?.text));
assert.equal(variantDeclarations.length, 2, '测试隔离加载真实分支解析函数');
const variantCode = transformSync(variantDeclarations.map(statement => statement.getText(serviceAst)).join('\n'), {loader: 'ts'}).code;
const stubs = {
  '/NodeShell': `import React from 'react'; export { mediaNodeWidth } from ${JSON.stringify(fileURLToPath(new URL('../src/core/imageInfo.ts', import.meta.url)))};
    export const NodeShell = p => React.createElement('section', {'data-media': !!p.media, 'data-width': p.width, 'data-selected': !!p.selected}, React.createElement('nav', null, p.headExtra), p.children);
    export const PortIn = () => null; export const PortOut = p => React.createElement('i', {'data-output': p.kind});`,
  '/EditSurface': `import React from 'react'; export const EditSurface = p => React.createElement('div', {'data-edit-src': p.src}, p.children);`,
  '/stores/boardStore': `export const useBoard = s => s(globalThis.__comfyNodeQA.board); useBoard.getState = () => globalThis.__comfyNodeQA.board;`,
  '/stores/comfyStore': `export const useComfyTemplates = () => globalThis.__comfyNodeQA.templates;`,
  '/stores/settingsStore': `export const useSettings = s => s(globalThis.__comfyNodeQA.settings); useSettings.getState = () => globalThis.__comfyNodeQA.settings;`,
  '/stores/uiStore': `export const toast = () => {}; export const useUi = () => null; useUi.getState = () => ({setLightboxList: () => {}});`,
  '/services/imageSaver': `export const saveImageAs = () => {throw Error('展示测试不得保存文件');}; export const saveVideoAs = saveImageAs;`,
  '/services/comfy': `${variantCode} export const COMFY_SLOT_NONE = '__none__'; export const effectiveParams = () => Array(5).fill({}); export const buildImageEntries = () => [{key: 'input', label: '参考图片'}]; export const recoverComfyImageUrl = () => {throw Error('展示测试不得读取 Comfy 服务');};`,
  '/comfyRuntime': `export const loadComfyRuntime = () => {}; export const useComfyRuntime = {getState: () => ({})};`,
  '/comfyOutput': `export const comfyFileFromView = () => undefined; export const comfyOutputRoots = () => [];`,
  '/utils': `export const isTauri = false; export const errMsg = e => String(e);`,
  '/runner': `export const runFlow = () => {throw Error('展示测试不得执行工作流');}; export const runCurrentNode = runFlow;`,
  '/icons': `import React from 'react'; export const IcPlay = () => React.createElement('svg'); export const IcCopy = IcPlay, IcDownload = IcPlay, IcFlow = IcPlay, IcLoading = IcPlay, IcRows = IcPlay, IcCheck = IcPlay, IcChevronD = IcPlay;`,
  '/Thumb': `import React from 'react'; export const Thumb = p => React.createElement('img', {className: p.className, src: p.src, alt: p.alt});`,
  '/VideoThumb': `import React from 'react'; export const VideoThumb = p => React.createElement('div', {className: 'vthumb '+p.className, 'data-video-src': p.src}); export const useVideoDims = src => src ? {w: 1920, h: 1080} : null;`,
  '/ComfyParamField': `export const ParamField = () => null;`,
};
const compiled = await build({
  entryPoints: ['src/modules/canvas/nodes/ComfyNode.tsx'], bundle: true, platform: 'node', format: 'cjs', write: false,
  external: ['react', 'react/jsx-runtime'], logLevel: 'silent',
  plugins: [{ name: '离线节点展示', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      const key = Object.keys(stubs).find(key => args.path.endsWith(key));
      if(key)return {path: key, namespace: '节点替身'};
      if(args.namespace === '节点替身' && isAbsolute(args.path))return {path: args.path, namespace: 'file'};
      return undefined;
    });
    builder.onLoad({ filter: /.*/, namespace: '节点替身' }, args => ({contents: stubs[args.path]}));
  }}],
});
const loaded = {exports: {}};
new Function('module', 'exports', 'require', compiled.outputFiles[0].text)(loaded, loaded.exports, require);
const template = {id: 'qa-template', name: '不应混在结果里的工作流名称'};
const base = {status: 'done', templateId: template.id, params: {}, results: [], textOut: '这是一段真实文字结果或运行诊断', imageSlotMap: {input: 'reference'}};
const render = (patch = {}, selected = false, templates = [template]) => {
  const data = {...base, ...patch}, before = structuredClone(data);
  globalThis.__comfyNodeQA = {templates, settings: {settings: {comfy: {host: 'http://localhost:8188'}, save: {}}}, board: {nodes: [{id: 'qa-node', data}], updateData() {throw Error('展示测试不得写用户数据');}}};
  const html = renderToStaticMarkup(React.createElement(loaded.exports.ComfyNode, {id: 'qa-node', data, selected}));
  assert.deepEqual(data, before, '简化展示不得删改节点运行数据');
  return html;
};

const images = ['data:image/png;base64,QA_FIRST', 'data:image/png;base64,QA_PICKED'];
const before = render({results: [images[0]]});
console.log('当前 DOM：', JSON.stringify({media: /data-media="true"/.test(before), templateSummary: before.includes(template.name), parameterSummary: before.includes('0/5 参数已调'), runInstructions: before.includes('运行说明')}));
assert.ok(!before.includes('运行说明'), '图片结果必须移除运行说明 DOM');
assert.ok(!before.includes(base.textOut), '图片结果不常驻运行诊断');
assert.ok(!before.includes(template.name) && !before.includes('参数已调') && !before.includes('comfy-slot-badges'), '图片结果不常驻模板与输入参数元信息');
assert.match(before, /data-media="true"/, '图片必须复用普通生图的无边框媒体外壳');
assert.match(before, /class="media-main"/, '主图使用现有媒体结构');
assert.match(before, /data-edit-src="data:image\/png;base64,QA_FIRST"/, '图片编辑仍接入当前结果');
assert.match(before, />运行<\/button>/, '结果节点仍可从工具栏运行');
assert.match(before, /aria-label="保存到本地"/, '结果节点保留保存入口');

const selected = render({results: images, picked: 1}, true);
assert.match(selected, /data-media="true"[^>]*data-selected="true"/, '选择态使用同一个媒体外壳');
assert.match(selected, /data-edit-src="data:image\/png;base64,QA_PICKED"/, '多图保留当前选择');
assert.match(selected, /class="media-thumbs nodrag"/, '多图缩略图浮在主图内，不另占卡片空间');
const recovered = render({results: ['', images[0]], picked: 99});
assert.match(recovered, /data-edit-src="data:image\/png;base64,QA_FIRST"/, '旧选择越界或首项损坏时显示保留的真实图片');
assert.ok(!recovered.includes('src=""') && !recovered.includes('media-thumbs'), '损坏空项不生成空缩略图或多结果条');
assert.ok(!render({results: [images[0]]}, true, []).includes('选择工作流模板'), '已有结果即使模板缺失也保持纯图');

const text = render();
assert.match(text, /文字输出/);
assert.ok(text.includes(base.textOut), '纯文字工作流仍展示真实文字结果');
assert.match(text, /复制文本输出/);
assert.match(text, /编辑文字/);
assert.match(text, /仅本节点/);
assert.match(text, /data-media="false"/, '纯文字保留文本卡片');
const defaultBranch = render({paramsByVariant: {default: {one: 1, two: 2}}}, false, [{...template, variants: [{id: 'default', name: '默认'}]}]);
assert.match(defaultBranch, /2\/5 参数已调/, '无显式分支时摘要读取有效默认分支的参数记忆');
const singleBranch = render({paramsByVariant: {sole: {one: 1}}}, false, [{...template, variants: [{id: 'sole', name: '独立分支'}]}]);
assert.match(singleBranch, /独立分支 · 1\/5 参数已调/, '无显式分支时摘要也支持唯一非 default 分支');
const missingBranch = render({variantId: 'removed', paramsByVariant: {removed: {one: 1}}}, false, [{...template, variants: [{id: 'default', name: '默认'}, {id: 'second', name: '另一分支'}]}]);
assert.ok(!missingBranch.includes('参数已调') && !missingBranch.includes('comfy-slot-badges'), '失效分支不展示其它分支的参数摘要或映射');

const video = render({videoResults: ['qa-first.mp4', 'qa-picked.mp4'], picked: 1});
assert.match(video, /data-media="true"/, '视频复用生成视频的媒体外壳');
assert.match(video, /data-video-src="qa-picked.mp4"/, '视频展示当前选中的结果');
assert.match(video, /class="media-thumbs nodrag"/, '多视频保留选片缩略图');
assert.ok(!video.includes('运行说明') && !video.includes(base.textOut) && !video.includes(template.name), '视频不混入运行说明和参数元信息');

const running = render({status: 'running', results: [images[0]], progress: '正在采样', progressPct: 42});
assert.ok(running.includes('正在采样') && running.includes('42%'), '精简后仍显示真实运行进度');
assert.ok(!running.includes('参数已调') && !running.includes('运行说明'), '已有图重新运行时也不恢复旧说明');
console.log('通过：Comfy 图片/视频复用媒体展示，运行说明及元信息移除，纯文字、编辑、选图和进度保留。');

import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// 独立组件桩验收：不启动 MOMO，不加载真实 store，不允许外部请求。
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.resolve(import.meta.dirname, '..');
const outDir = path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/b3-ui');
await mkdir(outDir, { recursive: true });
process.env.TEMP = process.env.TMP = process.env.TMPDIR = outDir;
const stubs = {
  settingsStore: `import { create } from 'zustand'; export const useSettings = create(set => ({settings:{save:{dir:'',pattern:'{date}_{time}_{model}',format:'png',embedMeta:true,autoSave:false}},update:(key,value)=>set(s=>({settings:{...s.settings,[key]:value}}))}));`,
  uiStore: `import { create } from 'zustand'; export const useUi=create(set=>({skillMgrOpen:false,setSkillMgrOpen:skillMgrOpen=>set({skillMgrOpen})})); export const toast=(text,type)=>window.b3Toasts.push({text,type});`,
  skillStore: `import { create } from 'zustand'; const base={version:'1.0',source:'builtin',phase:'authoring',instructions:'示例指令',variables:[],enabled:true,createdAt:1,updatedAt:1}; const skill=(id,name,contexts)=>({...base,id,name,contexts,description:'简介用于验证两行省略。'.repeat(12)}); export const useSkills=create(set=>({skills:[skill('text','文本规则',['prompt.text']),skill('image','图片规则',['prompt.image','studio.image']),skill('video','视频规则',['director.project','studio.mv']),skill('multi','多类规则',['prompt.text','agent.image','agent.video']),skill('empty','待分类规则',[])],loaded:true,deletedBuiltinIds:['deleted'],toggleEnabled:id=>set(s=>({skills:s.skills.map(x=>x.id===id?{...x,enabled:!x.enabled}:x)})),toggleStarred:id=>set(s=>({skills:s.skills.map(x=>x.id===id?{...x,starred:!x.starred}:x)})),remove:id=>set(s=>({skills:s.skills.filter(x=>x.id!==id)})),install:skill=>set(s=>({skills:[...s.skills.filter(x=>x.id!==skill.id),skill]})),restoreDeletedBuiltins:()=>set({deletedBuiltinIds:[]}),init:async()=>{}}));`,
  skillAnalyzer: `export const analyzeSkillMeta=async()=>({kind:'rule',triggers:[],note:'组件测试桩'});`,
  skillImport: `export const importSkillMd=()=>{throw Error('测试中不导入真实文件')}; export const importSkillPackage=importSkillMd; export const importClaudeSkillZip=importSkillMd;`,
  external: `export const openFolder=async path=>{window.b3Opened.push(path); if(path==='missing') throw Error('测试桩：不存在');};`,
  fs: `export const exists=async path=>{if(path==='scope-denied') throw Error('测试桩：权限不足'); return path!=='not-exists';};`,
  utils: `export const isTauri=!!window.b3Desktop; export const uid=()=> 'qa'; export const errMsg=e=>String(e);`,
};
const bundle = await build({
  stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {SaveTab} from './src/modules/settings/tabs/SaveTab'; import {SkillManager} from './src/modules/skills/SkillManager'; import {useSettings} from './src/core/stores/settingsStore'; import {useUi} from './src/core/stores/uiStore'; import {useSkills} from './src/core/stores/skillStore'; import './src/styles/theme.css'; import './src/styles/base.css'; import './src/modules/settings/settings.css'; import './src/modules/shell/shell.css'; window.b3QA={useSettings,useUi,useSkills}; createRoot(document.getElementById('root')).render(<><div className="qa-save"><SaveTab/></div><SkillManager/></>);`, resolveDir: root, loader: 'tsx' },
  bundle: true, write: false, outdir: outDir, format: 'iife', jsx: 'automatic', logLevel: 'silent',
  plugins: [{ name: 'b3-stubs', setup(plugin) {
    plugin.onResolve({ filter: /^@tauri-apps\/plugin-fs$/ }, () => ({ path: 'fs', namespace: 'b3-stub' }));
    plugin.onResolve({ filter: /\/(settingsStore|skillStore|uiStore|skillAnalyzer|skillImport|external|utils)$/ }, args => ({ path: args.path.split('/').pop(), namespace: 'b3-stub' }));
    plugin.onLoad({ filter: /.*/, namespace: 'b3-stub' }, args => ({ contents: stubs[args.path], loader: 'tsx', resolveDir: root }));
  } }],
});
const js = bundle.outputFiles.find(f => f.path.endsWith('.js')).text;
const css = bundle.outputFiles.find(f => f.path.endsWith('.css')).text;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', route => route.abort());
async function mount(desktop) {
  await page.goto('about:blank', { timeout: 120000 });
  await page.setContent('<html data-theme="dark"><head></head><body><div id="root"></div></body></html>');
  await page.addStyleTag({ content: css + '.qa-save{max-width:1000px;margin:auto}.qa-save .set-page{padding:var(--sp-4)}' });
  await page.evaluate(desktop => { window.b3Desktop = desktop; window.b3Toasts = []; window.b3Opened = []; }, desktop);
  await page.addScriptTag({ content: js });
  await page.getByText('命名模板', { exact: true }).waitFor();
}
const patternValue = () => page.evaluate(() => window.b3QA.useSettings.getState().settings.save.pattern);
async function setPattern(pattern) {
  await page.evaluate(pattern => { const store = window.b3QA.useSettings.getState(); store.update('save', { ...store.settings.save, pattern }); }, pattern);
}
async function dropOn(selector, data) {
  await page.locator(selector).first().evaluate((element, data) => { const transfer = new DataTransfer(); transfer.setData('application/x-momo-name-block', data); element.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: transfer, cancelable: true })); element.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer, cancelable: true })); }, data);
}
try {
  await mount(false);
  assert.ok(await page.getByRole('button', { name: '打开文件夹', exact: true }).isDisabled());
  assert.match(await page.getByRole('button', { name: '打开文件夹', exact: true }).getAttribute('title'), /桌面版/);
  await page.getByRole('button', { name: '右移第 1 个区块' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await patternValue(), '{time}_{date}_{model}', '键盘可移动区块');
  await page.getByRole('button', { name: '第 1 个连接符：_' }).click();
  assert.equal(await patternValue(), '{time}-{date}_{model}');
  await dropOn('.save-pattern-block', 'block:2');
  assert.equal(await patternValue(), '{model}-{time}_{date}', '拖放排序');
  await dropOn('.save-pattern-block', 'variable:{seed}');
  assert.equal(await patternValue(), '{seed}-{model}_{time}_{date}', '可选变量拖入指定位置');
  await page.getByRole('button', { name: '移除第 2 个区块' }).click();
  assert.equal(await patternValue(), '{seed}-{time}_{date}');
  await page.getByRole('button', { name: '直接编辑文本' }).click();
  await page.getByLabel('命名模板', { exact: true }).fill('我的作品_{date}-final{xxx}');
  assert.equal(await page.getByLabel('自定义文字 1').inputValue(), '我的作品');
  await page.getByLabel('自定义文字 1').fill('新作品');
  assert.equal(await patternValue(), '新作品_{date}-final{xxx}');
  await page.getByRole('button', { name: '清空', exact: true }).click();
  assert.match(await page.locator('.save-preview-name').textContent(), /空模板将使用 momo_日期_时间/);
  await page.getByRole('button', { name: '日期', exact: true }).click();
  assert.equal(await patternValue(), '{date}');
  await page.getByRole('button', { name: '自定义文字', exact: true }).click();
  await page.getByLabel('自定义文字 2').fill('');
  await page.getByLabel('自定义文字 2').pressSequentially('final');
  assert.equal(await patternValue(), '{date}_final', '文字清空后可连续输入，连接符独立保留');
  await setPattern('{date}_{time}_{model}');
  await page.locator('.save-pattern-handle').first().dragTo(page.locator('.save-pattern-block').nth(2));
  assert.equal(await patternValue(), '{time}_{model}_{date}', '浏览器原生拖动手柄排序');
  await setPattern('我的作品_{date}_{time}_{model}_{prompt}_{size}_{ratio}_{n}_{seed}');
  for (const width of [1200, 480]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: path.join(outDir, `save-${width}.png`), fullPage: true });
    assert.ok(await page.locator('.qa-save').evaluate(el => el.scrollWidth <= el.clientWidth), `命名模板 ${width}px 无溢出`);
  }
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.evaluate(() => window.b3QA.useUi.getState().setSkillMgrOpen(true));
  await page.locator('.skill-manager-card').first().waitFor();
  assert.equal(await page.locator('.skill-manager-card').count(), 5);
  const filters = page.getByRole('group', { name: 'Skill 分类筛选' });
  assert.deepEqual(await filters.locator('.skill-manager-count').allTextContents(), ['5', '2', '2', '2', '1']);
  await filters.getByRole('button', { name: '图片 2' }).click();
  assert.equal(await page.locator('.skill-manager-card').count(), 2);
  assert.ok((await page.locator('.skill-manager-title').allTextContents()).includes('多类规则'));
  await filters.getByRole('button', { name: '未分类 1' }).click();
  assert.deepEqual(await page.locator('.skill-manager-title').allTextContents(), ['待分类规则']);
  await filters.getByRole('button', { name: '全部 5' }).click();
  const card = page.locator('.skill-manager-card').filter({ hasText: '文本规则' });
  await card.getByRole('button', { name: '已启用', exact: true }).click();
  assert.ok(await card.getByRole('button', { name: '已禁用', exact: true }).isVisible());
  await card.getByRole('button', { name: '收藏 Skill「文本规则」', exact: true }).click();
  assert.equal(await page.locator('.skill-manager-title').first().textContent(), '文本规则');
  await card.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  assert.ok(await page.getByRole('button', { name: 'AI 分析分型', exact: true }).isVisible());
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.locator('.skill-manager-card').first().waitFor();
  for (const width of [1200, 480]) {
    await page.setViewportSize({ width, height: 900 });
    const columns = await page.locator('.skill-manager-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    assert.ok(width === 480 ? columns === 1 : columns > 1, `Skill ${width}px 响应式列数`);
    assert.ok(await page.locator('.skill-manager-grid').evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await page.locator('.skill-manager-card-actions').evaluateAll(rows => rows.every(row => {
      const centers = [...row.children].map(el => { const rect = el.getBoundingClientRect(); return rect.top + rect.height / 2; });
      return Math.max(...centers) - Math.min(...centers) < 2;
    })), '卡片操作保持同一行');
    assert.equal(await page.locator('.skill-manager-import-note').evaluate(el => getComputedStyle(el).fontSize), '11px');
    await page.screenshot({ path: path.join(outDir, `skills-${width}.png`), fullPage: true });
  }
  await page.locator('.skill-manager-card').first().getByRole('button', { name: '删除 Skill「文本规则」' }).click();
  await page.getByRole('button', { name: '删除 Skill', exact: true }).click();
  assert.equal(await page.locator('.skill-manager-card').count(), 4);
  await mount(true);
  const open = page.getByRole('button', { name: '打开文件夹', exact: true });
  assert.ok(await open.isDisabled());
  assert.equal(await open.getAttribute('title'), '尚未选择文件夹');
  await page.getByLabel('保存文件夹', { exact: true }).fill('missing');
  await open.click();
  assert.deepEqual(await page.evaluate(() => window.b3Opened), ['missing']);
  assert.deepEqual(await page.evaluate(() => window.b3Toasts), [{ text: '文件夹不存在或无法打开：missing', type: 'err' }]);
  await page.getByLabel('保存文件夹', { exact: true }).fill('G:/作品');
  await open.click();
  assert.deepEqual(await page.evaluate(() => window.b3Opened), ['missing', 'G:/作品']);
  await page.getByLabel('保存文件夹', { exact: true }).fill('not-exists');
  await open.click();
  assert.equal(await page.evaluate(() => window.b3Toasts.at(-1).text), '文件夹不存在或无法打开：not-exists');
  await page.getByLabel('保存文件夹', { exact: true }).fill('scope-denied');
  await open.click();
  assert.deepEqual(await page.evaluate(() => window.b3Opened), ['missing', 'G:/作品', 'scope-denied'], 'exists 无权限时仍允许系统打开');
  assert.deepEqual(errors, []);
  // 菜单隐藏简介的同时，详情继续保留说明与变量。
  for (const file of ['PromptAiTools.tsx', 'PromptToolsBtn.tsx']) {
    const source = await readFile(path.join(root, 'src/ui', file), 'utf8');
    const menu = source.slice(source.indexOf('availableSkills.map'), source.indexOf('))}', source.indexOf('availableSkills.map')));
    assert.doesNotMatch(menu, /pi-desc|<span>\{s\.description/);
    assert.match(menu, /title=/);
    assert.match(source, /activeSkill\.description/);
    assert.match(source, /activeSkill\.variables\.map/);
  }
  console.log('通过：实际组件区块拖放/键盘/连接符/文字编辑，分类/收藏/启停/编辑/删除，宽窄布局及文件夹成功/错误桩。截图：'+outDir);
} finally { await browser.close(); }

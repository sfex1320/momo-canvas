import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const started = performance.now();
const phases = [];
let scenario;
const ms = value => Math.round(value * 10) / 10;

async function measure(phase, run, detail) {
  const start = performance.now();
  try {
    return await run();
  } finally {
    const durationMs = ms(performance.now() - start);
    phases.push({ phase, scenario, detail, durationMs });
    if (!scenario) console.log('[ux-h]', phase, detail ?? '', durationMs, 'ms');
  }
}

function byPhase(rows) {
  const totals = {};
  for (const { phase, durationMs } of rows) {
    const item = totals[phase] ??= { count: 0, durationMs: 0 };
    item.count++;
    item.durationMs = ms(item.durationMs + durationMs);
  }
  return totals;
}

const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=process.cwd(),out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/ux-h');await fs.mkdir(path.join(out,'screenshots-fix1'),{recursive:true});await fs.mkdir(path.join(out,'tmp'),{recursive:true});for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=path.join(out,'tmp');
const fixtureFiles={};async function load(dir,rel=''){for(const e of await fs.readdir(dir,{withFileTypes:true})){const next=rel?rel+'/'+e.name:e.name;if(e.isDirectory())await load(path.join(dir,e.name),next);else fixtureFiles['G:/fixture/skills/'+next]=await fs.readFile(path.join(dir,e.name),'utf8');}}await measure('读取夹具', () => load(path.join(root,'scripts/qa/fixtures/ux-h')));
const nativeFs=String.raw`const files=()=>window.__uxhFiles;export async function readDir(p){p=p.replace(/\\/g,'/').replace(/\/$/,'');const rows=new Map();for(const name of Object.keys(files())){if(!name.startsWith(p+'/'))continue;const tail=name.slice(p.length+1),first=tail.split('/')[0];rows.set(first,{name:first,isDirectory:tail.includes('/'),isFile:!tail.includes('/'),isSymlink:false});}return [...rows.values()];}export async function readTextFile(p){window.__uxhReads.push(p);if(/\.py$/.test(p))throw Error('不得读取脚本');if(!(p in files()))throw Error('not found '+p);return files()[p];}export async function stat(p){return {size:new TextEncoder().encode(files()[p]??'').length};}export async function exists(p){return p in files();}`;
const memory=String.raw`const m=new Map();export async function loadJSON(f,k){return m.get(f+':'+k)??null;}export async function loadJSONChecked(f,k){return {ok:true,value:await loadJSON(f,k)};}export async function saveJSON(f,k,v){m.set(f+':'+k,structuredClone(v));}export async function releaseJSONStore(){}`;
const checks = [], errors = [], screenshots = [];
let server, browser, page;

async function writeResults(limitations) {
  const timings = { totalMs: ms(performance.now() - started), byPhase: byPhase(phases), phases };
  await fs.writeFile(path.join(out, 'ui-results-fix1.json'),
    JSON.stringify({ checks, errors, screenshots, timings, limitations }, null, 2));
}

async function test(name, run) {
  const start = performance.now(), first = phases.length;
  scenario = name;
  console.log('[ux-h]', name);
  let result;
  try {
    result = { name, pass: true, detail: await run() };
  } catch (e) {
    result = { name, pass: false, error: e.stack };
  } finally {
    scenario = undefined;
  }
  const durationMs = ms(performance.now() - start);
  // 其余时间包括点击、读状态、断言和视口切换，各阶段互不重复。
  const measuredMs = phases.slice(first).reduce((sum, item) => sum + item.durationMs, 0);
  phases.push({ phase: '场景交互与断言', scenario: name, durationMs: ms(durationMs - measuredMs) });
  checks.push({ ...result, durationMs, byPhase: byPhase(phases.slice(first)) });
  console.log(JSON.stringify(checks.at(-1)));
  await writeResults();
}

const businessWait = run => measure('业务条件等待', run);

const panelSelector = '.h3-first-step,.h3-validation,.skill-directory-tools,.skill-binding-card,.ds-ask-card,.modal';

async function waitForLayout() {
  // 用连续两个动画帧核对实际要测的几何；换色过渡和旋转图标可以继续播放。
  await measure('布局就绪', async () => {
    const previous = await page.evaluateHandle(() => ({ geometry: null }));
    try {
      await page.waitForFunction(({ previous, selector }) => {
        if (document.fonts.status !== 'loaded') {
          previous.geometry = null;
          return false;
        }
        const elements = [document.body, ...document.querySelectorAll(selector)];
        const geometry = elements.map(el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return [x, y, width, height, el.scrollWidth, el.scrollHeight].join(',');
        }).join('|');
        const stable = geometry === previous.geometry;
        previous.geometry = geometry;
        return stable;
      }, { previous, selector: panelSelector + ',.h3-issue-row,.h3-issue-copy,.h3-inline-actions' }, { polling: 'raf' });
    } finally {
      await previous.dispose();
    }
  });
}

async function capture(prefix, theme) {
  await waitForLayout();
  const layout = await measure('布局测量', () => page.evaluate(selector => ({
    viewport: innerWidth, viewportHeight: innerHeight, body: document.body.scrollWidth,
    panels: [...document.querySelectorAll(selector)]
      .filter(x => x.getClientRects().length)
      .map(x => ({
        className: x.className, width: x.clientWidth, scrollWidth: x.scrollWidth,
        height: x.clientHeight, scrollHeight: x.scrollHeight,
        top: x.getBoundingClientRect().top, bottom: x.getBoundingClientRect().bottom,
        overflowY: getComputedStyle(x).overflowY
      }))
  }), panelSelector));
  assert(layout.body<=layout.viewport+2,prefix+' 页面横向溢出');
  for (const panel of layout.panels) {
    assert(panel.scrollWidth<=panel.width+2,prefix+' 面板横向溢出 '+JSON.stringify(panel));
    if (/(^| )(ds-ask-card|modal)( |$)/.test(panel.className)) {
      assert(panel.top>=-2&&panel.bottom<=layout.viewportHeight+2,prefix+' 对话框超出屏幕 '+JSON.stringify(panel));
    }
  }
  const file = prefix+'-'+theme+'.png';
  await measure('截图', () => page.screenshot({path:path.join(out,'screenshots-fix1',file),animations:'disabled'}), file);
  screenshots.push({file,theme,layout});
}

async function shots(prefix) {
  await page.mouse.move(4, 4);
  await page.evaluate(() => window.uxh.ui.setState({toasts:[]}));
  for (const theme of ['light','dark','black']) {
    await page.evaluate(t => document.documentElement.dataset.theme=t, theme);
    await capture(prefix, theme);
  }
  await page.setViewportSize({ width: 680, height: 820 });
  await capture(prefix, 'narrow');
  await page.setViewportSize({ width: 1280, height: 960 });
}

try {
  const {createServer} = await measure('Vite 加载', () => import('vite'));
  server = await measure('Vite 建服务', () => createServer({
    configFile: false, root, cacheDir: path.join(out,'ui-vite'), esbuild: {jsx:'automatic'},
    plugins:[{
      name:'ux-h-isolated-boundaries', enforce:'pre',
      resolveId(id, importer) {
        if(id==='@tauri-apps/plugin-fs') return '\0uxh:fs';
        if(id==='@tauri-apps/plugin-dialog') return '\0uxh:dialog';
        const resolved=id.startsWith('.')?path.resolve(path.dirname(importer??root),id).replaceAll('\\','/'):id;
        if(/\/src\/core\/persist(?:\.ts)?$/.test(resolved)) return '\0uxh:persist';
        if(/\/src\/core\/studio\/h3FirstStep(?:\.ts)?$/.test(resolved)) return path.join(root,'scripts/qa/ux-h-ui-firststep.ts');
      },
      load(id) {
        if(id==='\0uxh:fs') return nativeFs;
        if(id==='\0uxh:dialog') return "export async function open(){return 'G:/fixture/skills';}";
        if(id==='\0uxh:persist') return memory;
      }
    }],
    // 宿主用到的界面依赖；PSD、PDF、ZIP 和文字转换没有进入这两个页面。
    optimizeDeps: { entries: [], noDiscovery: true, include: [
      'react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','zustand','zustand/shallow',
      'zustand/react/shallow','nanoid','@xyflow/react'
    ] },
    server: {
      host: '127.0.0.1', port: Number(process.env.MOMO_QA_PORT??1962), strictPort: true, hmr: false,
      // 一次验收期间源码固定，无需递归监听整个工作树；按需转换仍由 Vite 处理。
      watch: null, fs: { allow: [root,'C:/Users/96311/.cache/codex-runtimes'] }
    }
  }));
  await measure('Vite 监听', () => server.listen());
  browser = await measure('浏览器启动', () => chromium.launch({headless:true}));
  const context = await measure('浏览器上下文', () => browser.newContext({viewport:{width:1280,height:960}}));
  page = await measure('浏览器建页', () => context.newPage());
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:\/\//, r => r.request().url().startsWith('http://127.0.0.1:') ? r.continue() : r.abort());
  await page.addInitScript(files => {
    window.__uxhFiles=files;
    window.__uxhReads=[];
    window.__TAURI_INTERNALS__={invoke:async()=>{throw Error('不允许真实native调用')}};
  }, fixtureFiles);
  const url = 'http://127.0.0.1:'+server.config.server.port+'/scripts/qa/ux-h-ui.html';
  await measure('首次导航与冷转换', () => page.goto(url, { timeout: 120000 }));
  await measure('宿主就绪', () => page.waitForFunction(()=>window.uxh));

  await test('测试宿主加载真实全局与导演台样式', async () => {
    const proof=await page.evaluate(()=>{const root=document.querySelector('.director-studio.studio3'),button=root?.querySelector('.st-btn');const sheets=[...document.querySelectorAll('style[data-vite-dev-id]')].map(x=>x.getAttribute('data-vite-dev-id'));return {root:!!root,sheets,button:button?{borderStyle:getComputedStyle(button).borderStyle,borderRadius:getComputedStyle(button).borderRadius,height:getComputedStyle(button).height,fontFamily:getComputedStyle(button).fontFamily}:null};});
    for(const name of ['theme.css','base.css','director/director.css','studio/studio.css'])assert(proof.sheets.some(x=>x.endsWith(name)),name+' 未加载');
    assert(proof.root);
    assert.equal(proof.button.borderStyle,'solid');
    return proof;
  });
  await test('文件夹扫描勾选、职能确认后才导入', async () => {
    await page.evaluate(()=>window.uxh.openManager());
    await page.getByRole('button',{name:'从文件夹导入',exact:true}).click();
    await businessWait(() => page.getByText('选择要导入的 Skill',{exact:true}).waitFor());
    assert.equal(await page.getByRole('checkbox').count(),2);
    await shots('skill-import-list');
    await page.getByRole('button',{name:'预览职能与位置',exact:true}).click();
    await businessWait(() => page.getByRole('button',{name:'确认导入',exact:true}).waitFor());
    assert.equal(await page.evaluate(()=>window.uxh.skills.getState().skills.some(s=>s.id==='h3-prompt-writing')),false);
    await page.getByRole('button',{name:'确认导入',exact:true}).click();
    await page.getByRole('button',{name:'确认导入',exact:true}).click();
    await businessWait(() => page.waitForFunction(()=>window.uxh.skills.getState().skills.some(s=>s.id==='h3-script-package')));
    assert.equal(await page.evaluate(()=>window.__uxhReads.some(p=>p.endsWith('.py'))),false);
    return await page.evaluate(()=>window.uxh.skills.getState().skills.filter(s=>s.sourceDirectory).map(s=>({name:s.name,purposes:s.purposes,references:s.references,key:s.referenceStorageKey,indexHasBody:!!s.referenceContents})));
  });
  await test('来源更新摘要、本地编辑取消保留及明确覆盖', async () => {
    await page.evaluate(async()=>{const api=window.uxh,sk=api.skills.getState().getById('h3-prompt-writing');await api.skills.getState().install({...sk,instructions:sk.instructions+'\n我的修改'});window.__uxhFiles['G:/fixture/skills/h3-prompt-writing/SKILL.md']+='\n来源新增规则';});
    await page.getByRole('button',{name:'检查来源更新',exact:true}).click();
    await businessWait(() => page.getByText(/来源有更新/).waitFor());
    await shots('skill-source-updated');
    await page.getByRole('button',{name:'查看并更新',exact:true}).click();
    await businessWait(() => page.getByText(/你在 MOMO 内改过此 Skill/).waitFor());
    await shots('skill-source-conflict');
    await page.getByRole('button',{name:'取消',exact:true}).last().click();
    assert.match(await page.evaluate(()=>window.uxh.skills.getState().getById('h3-prompt-writing').instructions),/我的修改/);
    await page.getByRole('button',{name:'查看并更新',exact:true}).click();
    await page.getByRole('button',{name:'覆盖本地修改并更新',exact:true}).click();
    await businessWait(() => page.waitForFunction(()=>window.uxh.skills.getState().getById('h3-prompt-writing').instructions.includes('来源新增规则')));
    return '取消保留本地修改；明确覆盖后来源生效';
  });
  await test('管理器三主题窄窗', async () => {
    await shots('skill-manager');
    await page.evaluate(()=>window.uxh.ui.getState().setSkillMgrOpen(false));
  });
  await test('环节视图与套件确认后才绑定', async () => {
    await businessWait(() => page.getByText('分段规划',{exact:true}).waitFor());
    await page.getByRole('button',{name:'一键套用 H3 拍片套件',exact:true}).click();
    await businessWait(() => page.getByRole('button',{name:'确认套用',exact:true}).waitFor());
    assert.equal(await page.evaluate(()=>window.uxh.current().skillBindings.length),0);
    await shots('h3-suite-confirm');
    await page.getByRole('button',{name:'确认套用',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.uxh.current().skillBindings.length),4);
    await shots('skill-bindings');
  });
  await test('一条龙规划预览、调整、暂停审阅、单次纠正结果与取消', async () => {
    await page.getByRole('button',{name:'第一步流程',exact:true}).click();
    await page.getByRole('button',{name:'从故事生成分段 · 第一步',exact:true}).click();
    await page.locator('.h3-step-content').getByRole('button',{name:'分段规划',exact:true}).click();
    await businessWait(() => page.getByLabel('规划片段标题').waitFor());
    await page.getByLabel('规划片段标题').fill('推门之前的等待');
    await page.getByLabel('规划片段时长').fill('8');
    assert.equal(await page.evaluate(()=>window.uxh.current().scenes.flatMap(s=>s.segments).length),0);
    await shots('first-step-plan-review');
    await page.getByRole('button',{name:'采用分段，暂停审阅',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.uxh.current().scenes[0].segments[0].durationSec),8);
    await page.evaluate(()=>{window.__uxhPauseWriting=true;window.__uxhOutcome='error';});
    await page.getByRole('button',{name:'写双稿并校验',exact:true}).click();
    await businessWait(() => page.getByRole('button',{name:'取消当前流程',exact:true}).waitFor());
    await shots('first-step-writing');
    await page.evaluate(()=>window.__uxhPauseWriting=false);
    await businessWait(() => page.getByText(/待处理 1 段/).waitFor());
    assert.match(await page.locator('body').innerText(),/时间线终点为 6 秒/);
    await shots('first-step-validation-error');
    const progress=page.getByRole('navigation',{name:'第一步流程进度'});
    assert.equal(await progress.getByRole('button',{name:'单段校验',exact:true}).locator('.h3-status.warning').count(),1);
    assert.equal(await progress.getByRole('button',{name:'修正与完成',exact:true}).locator('.h3-status.error').count(),1);
    await page.getByRole('button',{name:'返回双稿步骤',exact:true}).click();
    assert.match(await page.locator('.h3-progress').innerText(),/写中文审阅稿 · 0\/1/);
    await page.getByRole('button',{name:'写双稿并校验',exact:true}).click();
    await page.getByRole('button',{name:'取消当前流程',exact:true}).click();
    await businessWait(() => page.getByText(/已取消，已完成片段保留/).waitFor());
    await progress.getByRole('button',{name:'分段规划',exact:true}).click();
    assert.match(await page.locator('.h3-progress').innerText(),/分段规划已采用/);
    await progress.getByRole('button',{name:/中英双稿/}).click();
    assert.match(await page.locator('.h3-progress').innerText(),/已取消，已完成片段保留/);
  });
  await test('一条龙全部通过', async () => {
    await page.evaluate(()=>window.__uxhOutcome='pass');
    await page.getByRole('button',{name:'写双稿并校验',exact:true}).click();
    await businessWait(() => page.getByText(/完成 1 段，待处理 0 段/).waitFor());
    await shots('first-step-pass');
    const progress=page.getByRole('navigation',{name:'第一步流程进度'});
    await progress.getByRole('button',{name:'分段规划',exact:true}).click();
    assert.equal(await progress.getByRole('button',{name:'分段规划',exact:true}).getAttribute('aria-current'),'step');
    await businessWait(() => page.getByText('共 1 段 · 规划已采用',{exact:true}).waitFor());
    assert.match(await page.locator('.h3-progress').innerText(),/分段规划已采用/);
    await progress.getByRole('button',{name:'修正与完成',exact:true}).click();
  });
  await test('H3校验结果、定位、插件开关及三主题窄窗', async () => {
    await page.evaluate(()=>{const p=window.uxh.current();window.uxh.director.getState().updateProject(p.id,{scenes:p.scenes.map(s=>({...s,segments:s.segments.map(x=>({...x,promptOverride:x.promptOverride.replace('<Subject 1>','<Subject 2>').replace(/00:08\.000/g,'00:06.000')}))}))});});
    await page.getByRole('button',{name:'H3检查器',exact:true}).click();
    const results=page.locator('.h3-validation').getByRole('button',{name:/单段校验/});
    if(await results.getAttribute('aria-expanded')==='false')await results.click();
    await page.getByRole('button',{name:'定位',exact:true}).first().click();
    assert((await page.evaluate(()=>window.uxh.locate))>0);
    await page.getByRole('button',{name:/校验插件开关/}).click();
    const b=page.getByRole('checkbox').first(),before=await b.isChecked();
    await b.click();
    assert.equal(await b.isChecked(),!before);
    await shots('h3-validator-error');
    await page.locator('.h3-validation').evaluate(x=>x.classList.add('uxh-inspector-width'));
    await page.mouse.move(4,4);
    await waitForLayout();
    const inspector=await page.locator('.h3-validation').evaluate(x=>({width:x.clientWidth,scrollWidth:x.scrollWidth,rows:[...x.querySelectorAll('.h3-issue-row')].map(r=>({copyWidth:r.querySelector('.h3-issue-copy').getBoundingClientRect().width,actionsRight:r.querySelector('.h3-inline-actions').getBoundingClientRect().right,panelRight:x.getBoundingClientRect().right}))}));
    assert(inspector.width<=320);
    assert(inspector.scrollWidth<=inspector.width+2);
    for(const row of inspector.rows){assert(row.copyWidth>=200);assert(row.actionsRight<=row.panelRight+1);}
    await measure('截图', () => page.locator('.h3-validation').screenshot({path:path.join(out,'screenshots-fix1/h3-validator-inspector-320.png'),animations:'disabled'}), 'h3-validator-inspector-320.png');
    screenshots.push({file:'h3-validator-inspector-320.png',theme:'black',layout:inspector});
    await page.locator('.h3-validation').evaluate(x=>x.classList.remove('uxh-inspector-width'));
    await b.click();
    assert.equal(await b.isChecked(),before);
    await page.getByRole('button',{name:/校验插件开关/}).click();
    await page.evaluate(()=>window.uxh.makeValid());
    await businessWait(() => page.waitForFunction(()=>window.uxh.issues().length===0));
    await shots('h3-validator-pass');
    assert.equal(await page.locator('.h3-validation').getByRole('button',{name:'定位',exact:true}).count(),0);
  });
  // 桌面替身的八个场景已结束。先释放该页面的渲染进程，再打开无 Tauri 的独立上下文。
  await measure('浏览器上下文关闭', () => context.close(), '桌面替身');
  await test('浏览器文件夹导入不可用且有说明', async () => {
    const c = await measure('浏览器上下文', () => browser.newContext());
    try {
      const p = await measure('浏览器建页', () => c.newPage());
      await measure('隔离浏览器再次导航', () => p.goto(url, { timeout: 120000 }));
      await measure('宿主就绪', () => p.waitForFunction(()=>window.uxh));
      await p.evaluate(()=>window.uxh.openManager());
      assert.equal(await p.getByRole('button',{name:'从文件夹导入',exact:true}).isDisabled(),true);
      await businessWait(() => p.getByText('文件夹导入与来源同步需要桌面版；浏览器可导入 ZIP。',{exact:true}).waitFor());
      await measure('截图', () => p.screenshot({path:path.join(out,'screenshots-fix1/skill-browser-degraded.png')}), 'skill-browser-degraded.png');
    } finally {
      await measure('浏览器上下文关闭', () => c.close(), '纯浏览器');
    }
  });
  assert.equal(errors.length,0,'页面异常');
  if (checks.some(c => !c.pass)) process.exitCode = 1;
} finally {
  try {
    await measure('浏览器关闭', () => browser?.close());
  } finally {
    try {
      await measure('Vite 关闭', () => server?.close());
    } finally {
      console.log('[ux-h] 汇总', JSON.stringify(byPhase(phases)));
      await writeResults([
        '真实组件与Skill导入/更新，原生FS/dialog/persist使用内存替身',
        '一条龙按钮与进度为UI动作替身，真实编排另由单元/适配器测试验收',
        '未调用真实模型，未读写用户AppData或用户源目录'
      ]);
    }
  }
}


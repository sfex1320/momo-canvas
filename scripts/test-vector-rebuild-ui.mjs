#!/usr/bin/env node
/**
 * VEC-04 矢量重建面板检查：
 * [1] 静态合同/接线/安全（辅助——不是行为测试）；
 * [2] 真实 DOM 行为测试：bundled Playwright + 系统 Chrome headless + 隔离 Vite（--[::1]:14390），
 *     只装载 scripts/qa/vector-rebuild.html 的 DEV 布局页，不启动/重启正常软件。
 *     覆盖：焦点进入/Tab 圈禁/Esc 关闭并恢复触发控件、锁定色板失焦校验（非法保留不提交）、
 *     缩放 25/100/200% 真实像素与等比（含竖图/宽条）、运行中输入冻结、保护框数字联合裁限、
 *     pointercancel 只丢弃拖画草稿不提交。
 * 真实核心动作（重建/取消/应用/导出/持久化）需 core/vectorRebuild 合并后另行验证——QA 装载为只读，不假造成功。
 * 运行：node scripts/test-vector-rebuild-ui.mjs
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDir = process.env.VECTOR_REBUILD_EVIDENCE_DIR || join(root, "work", "agent-runs", "20261021-vector-rebuild");
const read = (...p) => readFileSync(join(root, ...p), "utf8");
let failed = 0;
let behaviorFailed = 0;
const ok = (name, cond, detail = "") => {
  if (cond) console.log(`  PASS ${name}`);
  else { failed += 1; console.log(`  FAIL ${name}${detail ? `：${detail}` : ""}`); }
};
const bok = (name, cond, detail = "") => {
  if (cond) console.log(`  PASS ${name}`);
  else { behaviorFailed += 1; failed += 1; console.log(`  FAIL ${name}${detail ? `：${detail}` : ""}`); }
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

console.log("[1] 静态合同 / 接线 / 安全（辅助检查）");
const panel = read("src", "modules", "canvas", "VectorRebuildPanel.tsx");
const menu = read("src", "modules", "canvas", "NodeEditMenu.tsx");
const uiStore = read("src", "core", "stores", "uiStore.ts");
const app = read("src", "App.tsx");
const css = read("src", "modules", "canvas", "vectorRebuild.css");
const qaPage = read("scripts", "qa", "vector-rebuild.html");
// 检查真实调用结构，避免仅匹配import整行或找到无关的同名字串。
const ts = createRequire(import.meta.url)("typescript");
const panelAst = ts.createSourceFile("VectorRebuildPanel.tsx", panel, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const astNodes = [];
const visit = node => { astNodes.push(node); ts.forEachChild(node, visit); };
visit(panelAst);
const descendants = node => { const rows = []; const walk = n => { rows.push(n); ts.forEachChild(n, walk); }; if (node) walk(node); return rows; };
const variable = name => astNodes.find(n => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name)?.initializer;
const calls = (nodes, name) => nodes.filter(n => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name);
const field = (node, owner, name) => !!node && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === owner && node.name.text === name;
const properties = node => node && ts.isObjectLiteralExpression(node) ? new Map(node.properties.filter(ts.isPropertyAssignment).map(p => [p.name.getText(panelAst), p.initializer])) : new Map();
const draftImport = astNodes.find(n => ts.isImportDeclaration(n) && n.moduleSpecifier.text === "../../core/vectorRebuild/draft");
const draftNames = draftImport?.importClause?.namedBindings;
const imported = new Set(draftNames && ts.isNamedImports(draftNames) ? draftNames.elements.map(n => n.name.text) : []);
const planCalls = calls(descendants(variable("executionPlan")), "getVectorRebuildExecutionPlan");
const refusalCalls = calls(descendants(variable("refusal")), "constraintRefusal");
const refusalFields = properties(refusalCalls[0]?.arguments[0]);

ok("核心真实模块普通动态 import（已合并），失败不永久缓存可重试", panel.includes('import("../../core/vectorRebuild")') && !panel.includes("import.meta.glob") && panel.includes("coreLoader = null"));
ok("加载失败简洁报错可重试（无开发术语）", panel.includes("矢量重建服务加载或打开草稿失败") && !panel.includes("核心未合并") && !panel.includes("待根端"));
ok("类型只从合同共享类型引入", /^import type \{[^}]*\} from "\.\.\/\.\.\/core\/vectorRebuild";/m.test(panel));
ok("约束判定复用实际执行计划与核心 constraintRefusal（无 UI 镜像）", imported.has("constraintRefusal") && imported.has("getVectorRebuildExecutionPlan") && planCalls.length === 1 && planCalls[0].arguments.length === 1 && planCalls[0].arguments[0].getText(panelAst) === "draft" && refusalCalls.length === 1 && refusalCalls[0].arguments.length === 1 && ["config", "protectedRegions", "textRecovery"].every(key => field(refusalFields.get(key), "executionPlan", key)) && !panel.includes("constraintRefusalOf") && panel.includes("!!refusal"));
ok("受约束引擎支持保护/色板/局部；非受约束按核心判定前置禁用", panel.includes('"inkvec-constrained"') && panel.includes("gateConstraints") && panel.includes("仅受约束重建引擎支持") && !panel.includes("CONSTRAINT_NOTE"));
for (const bad of ["listVectorRebuild", "rerunVectorRebuildObject", "rebuildPartial", "deleteVectorRebuild", "exportVectorRebuild"]) ok(`不发明 API：${bad}`, !panel.includes(bad));
ok("菜单只留一个「矢量重建」入口，无旧描摹并排按钮", (menu.match(/label="矢量重建"/g) ?? []).length === 1 && !menu.includes("旧版描摹") && !menu.includes('spawnEdit(id, "vectorize")'));
ok("入口打开面板（setVectorRebuildNodeId）", /setVectorRebuildNodeId\(id\)/.test(menu));
ok("入口文案标实验候选，不宣称未验收约束能力", menu.includes("几何重建实验候选") && !menu.includes("受约束几何重建：保色保细节"));
ok("uiStore 字段/setter/进入清 mediaEdit", /vectorRebuildNodeId: string \| null;/.test(uiStore) && /setVectorRebuildNodeId: \(id\) => set\(\{ vectorRebuildNodeId: id, mediaEdit: null \}\)/.test(uiStore));
ok("App lazy + selector + 挂载", /lazy\(\(\)=>import\("\.\/modules\/canvas\/VectorRebuildPanel"\)/.test(app) && /vectorRebuildNodeId:s\.vectorRebuildNodeId/.test(app) && /panels\.vectorRebuildNodeId && <Suspense[\s\S]{0,120}<VectorRebuildPanel \/>/.test(app));
ok("引擎文案按实验候选表述", panel.includes("高保真描摹") && panel.includes("基础描摹") && panel.includes("严格保真尚未验收"));
ok("保护效果以核心实现为准，不冒充", panel.includes("实际约束效果取决于核心实现"));
ok("几何命中按对象合同（缺路径/无几何不可选并给原因）", panel.includes("缺少几何/usvg 规范化") && panel.includes("HIT_CONTRACT_NOTE"));
/* CAS 串行保存纪律（新合同：save 返回新版本；run 已持久化不重存；apply 同事务不二次写） */
ok("CAS 权威版/待存补丁串行队列存在", panel.includes("authRef") && panel.includes("pendingPatch") && panel.includes("保存失败（可能已在别处修改）"));
ok("保存返回值即 CAS 新版直接回写权威/本地（不丢返回值、无 toSave 回落）", panel.includes("authRef.current = persisted") && panel.includes("core.saveVectorRebuild({ ...base, ...p })") && !panel.includes("?? toSave"));
const runAllSeg = panel.slice(panel.indexOf("const runAll"), panel.indexOf("const cancelRun"));
ok("runVectorRebuild 返回已持久化草稿：runAll 段先 flush CAS 队列且不再重复 save", runAllSeg.includes("await drainSaves()") && /core\.runVectorRebuild(Local)?\b/.test(runAllSeg) && !runAllSeg.includes("core.saveVectorRebuild"));
const applySeg = variable("apply")?.getText(panelAst) ?? "";
ok("apply 由核心同事务保存：apply 段先 flush、不再 patch/save，重读实际草稿（带 signal）防迟到", !applySeg.includes("patch(") && !applySeg.includes("saveVectorRebuild") && applySeg.includes("openVectorRebuild(nodeId, controller.signal)"));
const cancelSeg = panel.slice(panel.indexOf("const cancelRun"), panel.indexOf("const apply"));
ok("取消绕过 action 防重锁：点击即 abort + 核心取消", !cancelSeg.includes("action(") && cancelSeg.includes("runAbort.current?.abort()") && cancelSeg.includes("cancelVectorRebuild"));
/* 对象合同扩展的受控渲染 */
ok("命中层受控渲染 fillRule（显式收窄 evenodd/nonzero）/transform/stroke/strokeWidth/opacity（无 spread）", panel.includes('fillRule={o.fillRule === "evenodd" ? "evenodd" : "nonzero"}') && panel.includes("transform={o.transform}") && panel.includes("o.strokeWidth ?? 1") && panel.includes("opacity={o.opacity}") && !/\{\.\.\.o\}/.test(panel));
ok("孔洞按 fillRule 命中、描边按描边几何命中（不按包围盒）", panel.includes('hasFill && hasStroke ? "painted" : hasFill ? "fill" : "stroke"') && panel.includes("无填充与描边几何，不可命中"));
/* 能力诚实收敛：三引擎真实合同 + 局部重算真实接线 */
const toleranceInput = astNodes.find(n => ts.isJsxSelfClosingElement(n) && n.tagName.getText(panelAst) === "NumberInput" && n.attributes.properties.some(a => ts.isJsxAttribute(a) && a.name.getText(panelAst) === "aria-label" && a.initializer?.expression && ts.isConditionalExpression(a.initializer.expression) && a.initializer.expression.whenTrue.text === "轮廓容差" && a.initializer.expression.whenFalse.text === "质量描摹 τ"));
const inputExpression = name => toleranceInput?.attributes.properties.find(a => ts.isJsxAttribute(a) && a.name.getText(panelAst) === name)?.initializer?.expression;
const numericRange = (node, a, b) => !!node && ts.isConditionalExpression(node) && Number(node.whenTrue.getText(panelAst)) === a && Number(node.whenFalse.getText(panelAst)) === b;
ok("三引擎实际参数合同（源像素0.05～2 / τ无量纲0.5～8 / VTracer无效容差不显示）", panel.includes('"inkvec-constrained", label: "快速转矢量"') && numericRange(inputExpression("min"), .05, .5) && numericRange(inputExpression("max"), 2, 8) && panel.includes("源像素") && panel.includes("标准差倍数，无量纲") && panel.includes("data-vr-vtracer-tol") && panel.includes("容差不生效"));
ok("局部重算真实接线：仅受约束候选 document + face 选择可用，走 runVectorRebuildLocal", panel.includes("LOCAL_RERUN_NOTE =") && panel.includes("local ? core.runVectorRebuildLocal : core.runVectorRebuild") && panel.includes("runAll(true)") && !panel.includes("局部重算（待接入）") && !panel.includes("VEC-06"));
ok("问题定位：bounds 裁限后图上定位框 + 滚动到可见（只读不改参数）", panel.includes("data-vr-issue-box") && panel.includes("Math.min(src.width - x") && panel.includes("el.scrollTo"));
ok("编辑结构统计：权威共享锚点去重，无文档不伪造锚点", panel.includes("docStats") && panel.includes("nodes.size + interior") && panel.includes("共享锚点") && panel.includes("未统计") && !panel.includes("路径命令口径"));
const resetCalls = calls(descendants(variable("resetDefaults")), "patch");
const resetFields = properties(resetCalls[0]?.arguments[0]);
const resetConfig = resetFields.get("config");
ok("恢复默认误差/细节：仅patch当前config默认值，保留候选/手动保护/色板/文字/原图", panel.includes("恢复默认误差/细节") && resetCalls.length === 1 && resetFields.size === 1 && resetConfig && ts.isObjectLiteralExpression(resetConfig) && resetConfig.properties.length === 3 && resetConfig.properties.some(p => ts.isSpreadAssignment(p) && field(p.expression, "cur", "config")) && ["tolerance", "protectDetails"].every(key => properties(resetConfig).has(key)));
ok("fixture 仅供只读布局且DEV限定，动作测试不扩大产品权限", panel.includes("const layoutOnly = !!fixture;") && !panel.includes("actionsMode") && /if \(fixture && !import\.meta\.env\.DEV\) throw/.test(panel));
ok("生产 fixture 拒绝 + QA 只读不假造成功", panel.includes('import.meta.env.DEV') && !panel.includes("示例面板：核心未接入"));
ok("FAIL 禁止应用", /disabled=\{running \|\| !candidate \|\| failBlock \|\| layoutOnly\}/.test(panel) && panel.includes("质量不达标（FAIL）：不能应用"));
ok("运行中关闭即取消（文案明确）", panel.includes("关闭并取消当前任务，草稿保留"));
ok("不用 dangerouslySetInnerHTML / 原生 select", !panel.includes("dangerouslySetInnerHTML") && !panel.includes("<select"));
const bodySelectors = [...css.matchAll(/(^|\n)\s*([^{}@][^{}]*)\{/g)].map((m) => m[2].trim()).filter((s) => /^(html|body|\*)/.test(s));
ok("CSS 只用主题令牌 + 允许的单条抬层", !css.includes("@import") && [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].every((m) => m[0] === "#fff" || m[0] === "#000") && bodySelectors.every((s) => s === "body:has(.vr-dialog) > .pop-layer"));
ok("等比舞台：显式 px 尺寸 + flex:none + object-fit:contain", css.includes("flex: none") && css.includes("object-fit: contain") && panel.includes("fit.w * zoom"));
ok("QA 页 DEV 装载含运行/竖图/宽条/CAS只读预设与 document 统计数据", qaPage.includes("[::1]") && qaPage.includes("running") && qaPage.includes("2048") && qaPage.includes("data-qa-cas-inject") && !qaPage.includes("makeActionsCore") && qaPage.includes("faces: [{}, {}]") && qaPage.includes("operationRevision"));

console.log("[2] 真实 DOM 行为测试（Playwright + 隔离 Vite，仅 QA 布局页）");
const RUNTIME_NM = "C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 14390;
const BASE = `http://[::1]:${PORT}`;
let viteProc = null;
let browser = null;
try {
  if (!existsSync(join(RUNTIME_NM, "playwright", "index.mjs"))) throw Error(`bundled Playwright 不存在：${RUNTIME_NM}/playwright`);
  if (!existsSync(CHROME)) throw Error(`Chrome 不存在：${CHROME}`);
  const { chromium } = await import(pathToFileURL(join(RUNTIME_NM, "playwright", "index.mjs")).href);

  viteProc = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", String(PORT), "--strictPort", "--host", "::1"], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"],
  });
  viteProc.stderr.on("data", (d) => process.stderr.write(`[vite] ${d}`));
  let viteUp = false;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const res = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) { viteUp = true; break; }
    } catch { /* 继续等 */ }
  }
  if (!viteUp) throw Error("隔离 Vite 60s 内未就绪");
  console.log(`  vite 就绪：${BASE}`);

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await page.goto(`${BASE}/scripts/qa/vector-rebuild.html`,{waitUntil:"domcontentloaded",timeout:60000});
  await page.waitForSelector(".vr-dialog", { timeout: 30000 });
  const dialog = page.locator(".vr-dialog");
  const inDialog = () => page.evaluate(() => !!document.querySelector(".vr-dialog")?.contains(document.activeElement));

  /* T1 焦点：进入弹层、Tab 圈禁、Esc 关闭并恢复触发控件 */
  bok("T1 打开后焦点进入弹层", await inDialog());
  for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
  bok("T1 连续 Tab 不逃出弹层", await inDialog());
  // 切到不同预设保证重挂载：挂载时捕获触发按钮为 previous，焦点进入新弹层
  await page.locator('[data-qa-preset="2"]').click();
  await page.waitForSelector(".vr-dialog");
  await page.waitForTimeout(150);
  await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.mouse.move(1,90);await page.waitForTimeout(160);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".vr-dialog"), null, { timeout: 5000 });
  const closed1 = await page.locator("[data-qa-closed]").getAttribute("data-qa-closed");
  const restored = await page.evaluate(() => document.activeElement?.getAttribute("data-qa-preset"));
  bok("T1 Esc 关闭回调触发且焦点恢复到触发控件", closed1 === "1" && restored === "2", `closed=${closed1} restored=${restored}`);
  await page.locator('[data-qa-preset="0"]').click();
  await page.waitForSelector(".vr-dialog");

  /* T2 锁定色板：失焦校验，非法保留输入不提交，合法提交同步 */

// 分步布局下通过真实点击展开入口，不修改DOM的open状态。
async function vrStep(page, number) {
  const step=page.locator('[data-vr-step="'+number+'"]');
  if(await step.count() && !await step.evaluate(el=>el.open)) await step.locator(':scope > summary').click();
}
async function vrSection(page, text) {
  await vrStep(page, /质量问题定位|编辑结构统计/.test(text)?3:2);
  const more=page.locator('[data-vr-more]');
  if(!/质量问题定位|编辑结构统计/.test(text) && await more.count() && !await more.evaluate(el=>el.open)) await more.locator(':scope > summary').click();
  const summary=page.locator('summary').filter({hasText:text}).first();
  if(!await summary.evaluate(el=>el.parentElement.open)) await summary.click({position:{x:5,y:8}});
}
async function vrTip(page, locator) {
  const trigger=locator.locator('[aria-describedby], [aria-expanded]').first();
  await trigger.hover();await page.waitForFunction(el=>!!el.getAttribute('aria-describedby'),await trigger.elementHandle());const id=await trigger.getAttribute('aria-describedby');const tip=page.locator('[role=tooltip][id='+JSON.stringify(id)+']');await tip.waitFor();const text=await tip.innerText();await page.mouse.move(1,1);await page.waitForTimeout(160);return text;
}
  const openDetails = text => vrSection(page,text);
  await openDetails("高级参数");
  const palette = page.locator('input[aria-label="锁定色板"]');
  const committedHint = () => vrTip(page,palette.locator(".."));
  const hint0 = await committedHint();
  await palette.fill("#1f6fe");
  await page.keyboard.press("Tab");
  bok("T2 非法 HEX：输入保留", (await palette.inputValue()) === "#1f6fe", await palette.inputValue());
  bok("T2 非法 HEX：报错且未提交", (await page.getByRole("alert").innerText()).includes("不是合法色值") && (await committedHint()) === hint0);
  await palette.fill("#1f6feb, #a1b2c3");
  await page.keyboard.press("Tab");
  bok("T2 合法 HEX：提交并同步", (await committedHint()).includes("已锁定 2 色") && (await palette.inputValue()) === "#1f6feb,#a1b2c3");
  await palette.fill("12");
  await page.keyboard.press("Tab");
  bok("T2 无 # 前缀：不提交", (await page.getByRole("alert").innerText()).includes("不是合法色值") && (await palette.inputValue()) === "12");

  /* T3 缩放：25/100/200% 真实像素变化、等比、宽条/竖图比例一致、独立滚动 */
  const box = page.locator("[data-vr-stage-box]");
  const boxSize = async () => { const b = await box.boundingBox(); return { w: b.width, h: b.height }; };
  const stage = page.locator(".vr-stage");
  const zoomTo = async (notches, dir) => {
    const c = await stage.boundingBox();
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, dir * 100 * notches);
    await page.keyboard.up("Control");
    await page.waitForTimeout(120);
  };
  const pct = async () => (await page.locator('button[aria-label="适应窗口"]').innerText()).trim();
  const s100 = await boxSize();
  bok("T3 100% 宽高比=源比例(480/320)", near(s100.w / s100.h, 1.5, 0.02), `${s100.w}/${s100.h}`);
  await zoomTo(Math.log(2) / Math.log(1.1), -1);
  bok("T3 Ctrl+滚轮到 200%：百分比与像素翻倍", (await pct()) === "200%" && near((await boxSize()).w, s100.w * 2, s100.w * 0.04), await pct());
  bok("T3 200% 保持等比", near((await boxSize()).w / (await boxSize()).h, 1.5, 0.02));
  const scrollOverflow = await page.evaluate(() => { const el = document.querySelector(".vr-stage"); return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight; });
  bok("T3 放大后舞台独立滚动（溢出可滚）", scrollOverflow);
  await zoomTo(30, 1);
  bok("T3 缩到 25% 下限：像素为 1/4 且等比", (await pct()) === "25%" && near((await boxSize()).w, s100.w * 0.25, s100.w * 0.03) && near((await boxSize()).w / (await boxSize()).h, 1.5, 0.02), await pct());
  await page.locator('button[aria-label="适应窗口"]').click();
  for (const [preset, ratio, name] of [[3, 320 / 480, "竖图"], [4, 2048 / 128, "宽条"]]) {
    await page.locator(`[data-qa-preset="${preset}"]`).click();
    await page.waitForSelector(".vr-dialog");
    await page.waitForTimeout(150);
    const s = await boxSize();
    bok(`T3 ${name} 保持源比例`, near(s.w / s.h, ratio, 0.02), `${s.w}/${s.h}`);
  }
  await page.locator('[data-qa-preset="0"]').click();
  await page.waitForSelector(".vr-dialog");

  /* T4 运行中冻结：影响本次重建输入的动作全部禁用 */
  await page.locator('[data-qa-preset="1"]').click();
  await page.waitForSelector(".vr-dialog");
  await page.waitForTimeout(150);
  await openDetails("高级参数");
  await openDetails("保护区域");
  const isDisabled = async (sel) => page.locator(sel).isDisabled();
  bok("T4 色板输入冻结", await isDisabled('input[aria-label="锁定色板"]'));
  bok("T4 容差输入冻结", await isDisabled('input[aria-label="轮廓容差"]'));
  const sourceTolerance = page.getByLabel("轮廓容差", { exact: true });
  bok("T4 受约束容差为0.05～2源像素", (await sourceTolerance.getAttribute("min")) === "0.05" && (await sourceTolerance.getAttribute("max")) === "2");
  bok("T4 保护框数字冻结", await isDisabled('input[aria-label="保护框X（源像素）"]'));
  bok("T4 画保护框开关冻结", await isDisabled('button:has-text("在图上画保护框")'));
  const cancelBtn = page.locator('[data-vr-step="3"] button:has-text("取消重建")');
  bok("T4 运行中显示取消（QA 只读禁用并说明）", (await cancelBtn.count()) === 1 && (await cancelBtn.isDisabled()));
  const closeTitle = await page.locator('button[aria-label="关闭矢量重建"]').getAttribute("title");
  bok("T4 关闭文案=关闭并取消当前任务", closeTitle === "关闭并取消当前任务，草稿保留", closeTitle);
  await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.mouse.move(1,90);await page.waitForTimeout(160);
  const beforeEsc = Number(await page.locator("[data-qa-closed]").getAttribute("data-qa-closed"));
  await page.locator('button[aria-label="关闭矢量重建"]').focus();await page.mouse.move(1,90);await page.waitForTimeout(160);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".vr-dialog"), null, { timeout: 5000 });
  bok("T4 运行中 Esc 同样走关闭取消", Number(await page.locator("[data-qa-closed]").getAttribute("data-qa-closed")) === beforeEsc + 1);
  await page.locator('[data-qa-preset="7"]').click();
  await page.waitForSelector(".vr-dialog");
  await openDetails("高级参数");
  const tau = page.getByLabel("质量描摹 τ", { exact: true });
  bok("T4 质量引擎运行中τ冻结且范围0.5～8", (await tau.isDisabled()) && (await tau.getAttribute("min")) === "0.5" && (await tau.getAttribute("max")) === "8" && (await sourceTolerance.count()) === 0);
  bok("T4 质量τ说明无量纲标准差倍数", (await vrTip(page,tau.locator(".."))).includes("标准差倍数，无量纲"));
  await page.locator('[data-qa-preset="8"]').click();
  await page.waitForSelector(".vr-dialog");
  await openDetails("高级参数");
  bok("T4 VTracer无效容差不生成输入DOM并说明固定旧预设", (await sourceTolerance.count()) === 0 && (await tau.count()) === 0 && (await vrTip(page,page.locator("[data-vr-vtracer-tol]"))).includes("旧描摹预设"));
  bok("T4 新对照布局仍不能运行/导出/应用", (await page.locator("[data-vr-run]").isDisabled()) && (await page.getByRole("button", { name: "导出 SVG", exact: true }).isDisabled()) && (await page.getByRole("button", { name: "应用为新版本", exact: true }).isDisabled()));
  await page.locator('[data-qa-preset="0"]').click();
  await page.waitForSelector(".vr-dialog");

  /* T5 保护框数字联合裁限：0<=x<W、宽高>0 且不越界 */
  await openDetails("保护区域");
  const xInput = page.locator('input[aria-label="保护框X（源像素）"]');
  const wInput = page.locator('input[aria-label="保护框宽（源像素）"]');
  await xInput.fill("9999");
  await page.keyboard.press("Tab");
  bok("T5 X 越界裁到 W-1（479）", (await xInput.inputValue()) === "479", await xInput.inputValue());
  await wInput.fill("9999");
  await page.keyboard.press("Tab");
  bok("T5 宽度按剩余空间裁到 1", (await wInput.inputValue()) === "1", await wInput.inputValue());
  await xInput.fill("0");
  await page.keyboard.press("Tab");
  await wInput.fill("480");
  await page.keyboard.press("Tab");
  bok("T5 贴边组合合法（x=0,w=480 保留）", (await xInput.inputValue()) === "0" && (await wInput.inputValue()) === "480");

  /* T6 pointercancel 只丢弃拖画草稿；真实 pointerup 提交 */
  await page.locator('button:has-text("在图上画保护框")').click();
  const regionRows = () => page.locator(".vr-region-row").count();
  const rows0 = await regionRows();
  const c = await box.boundingBox();
  await page.mouse.move(c.x + c.width * 0.6, c.y + c.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width * 0.7, c.y + c.height * 0.7, { steps: 4 });
  await page.evaluate(() => document.querySelector('[data-vr-capture]')?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, cancelable: true })));
  await page.waitForTimeout(120);
  bok("T6 pointercancel：不提交保护框", (await regionRows()) === rows0 && (await page.locator(".vr-region.draw").count()) === 0, `rows=${await regionRows()}`);
  await page.mouse.up();
  await page.mouse.move(c.x + c.width * 0.2, c.y + c.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width * 0.4, c.y + c.height * 0.4, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  bok("T6 正常拖画提交新保护框", (await regionRows()) === rows0 + 1, `rows=${await regionRows()}`);
  // 退出保护框绘制模式，恢复对象命中层可点
  await page.locator('button:has-text("正在画保护框")').click();
  await page.waitForTimeout(120);

  /* T7 对象几何命中合同：fillRule 孔洞、transform 平移、描边几何（只测 UI 契约，非真引擎） */
  const v2p = async (vx, vy) => { const b = await box.boundingBox(); return { x: b.x + (vx / 480) * b.width, y: b.y + (vy / 320) * b.height }; };
  const rowOn = (tag) => page.locator(".vr-object-row", { hasText: tag }).first().evaluate((el) => el.classList.contains("on"));
  const clickAt = async (vx, vy) => { const p = await v2p(vx, vy); await page.mouse.click(p.x, p.y); await page.waitForTimeout(60); };
  await clickAt(360, 85);
  bok("T7 evenodd 孔洞不命中（孔洞非填充）", !(await rowOn("evenodd孔洞")));
  await clickAt(310, 120);
  bok("T7 evenodd 环带命中", await rowOn("evenodd孔洞"));
  await clickAt(100, 85);
  bok("T7 nonzero 默认孔洞命中（fillRule 生效对照）", await rowOn("nonzero默认"));
  await clickAt(30, 20);
  bok("T7 transform 原坐标不命中", !(await rowOn("平移对象")));
  await clickAt(270, 220);
  bok("T7 transform 平移后命中", await rowOn("平移对象"));
  await clickAt(120, 253);
  bok("T7 描边线外（包围盒内）不命中", !(await rowOn("描边线段")));
  await clickAt(120, 240);
  bok("T7 描边线上命中（线段按描边几何）", await rowOn("描边线段"));
  const noGeom = page.locator(".vr-object-row", { hasText: "无几何对象" }).first().locator('input[type="checkbox"]');
  bok("T7 无填充且无描边对象不可选并给原因", (await noGeom.isDisabled()) && ((await noGeom.getAttribute("title")) ?? "").includes("无填充与描边几何"));

  /* T8 CAS 串行保存（注入合同双：save 校验 operationRevision、返回新版本、失配 throw） */
  await page.locator('[data-qa-preset="5"]').click();
  await page.waitForSelector(".vr-dialog");
  await page.waitForTimeout(150);
  await openDetails("高级参数");
  const parseStats = (t) => { const m = t.match(/rev:(\d+) \| saves:(\d+) \| errors:(\d+)/); return m ? { rev: +m[1], saves: +m[2], errors: +m[3] } : null; };
  await palette.fill("#111111");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(80);
  await palette.fill("#222222");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(400);
  const s1 = parseStats(await page.locator("[data-qa-cas]").innerText());
  bok("T8 连续输入串行保存（rev=saves 且零失配）", !!s1 && s1.rev >= 2 && s1.rev === s1.saves && s1.errors === 0, JSON.stringify(s1));
  bok("T8 最终态为最后一次输入", (await committedHint()).includes("#222222"));
  await page.locator("[data-qa-cas-inject]").click();
  await page.waitForTimeout(100);
  await palette.fill("#333333");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(400);
  const conflictCount = await page.getByRole("alert").filter({ hasText: "保存失败" }).count();
  bok("T8 CAS 失配明确报错", conflictCount > 0);
  bok("T8 回读权威版（采纳外部值，不把未保存当已落库）", (await committedHint()).includes("#999999"));
  await palette.fill("#444444");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(400);
  const s2 = parseStats(await page.locator("[data-qa-cas]").innerText());
  bok("T8 失配后恢复保存（rev 单调递增、仅一次失配）", !!s2 && !!s1 && s2.rev > s1.rev && s2.errors === 1, JSON.stringify(s2));
  bok("T8 恢复后最终态正确", (await committedHint()).includes("#444444"));

  /* T9 质量问题定位与编辑结构统计：定位框真实显示 + 滚动到可见 + 口径区分 */
  await page.locator('[data-qa-preset="0"]').click();
  await page.waitForSelector(".vr-dialog");
  await page.waitForTimeout(150);
  await openDetails("质量问题定位");
  await page.locator(".vr-issue-locate").first().click();
  await page.waitForTimeout(200);
  const issueBox = page.locator("[data-vr-issue-box]");
  bok("T9 定位框显示且几何为裁限后的源坐标（30%/35% 宽）", (await issueBox.count()) === 1 && (await issueBox.getAttribute("style")).includes("width: 35%") && (await issueBox.getAttribute("style")).includes("left: 30%"));
  await page.locator('button[aria-label="放大"]').click();
  await page.locator('button[aria-label="放大"]').click();
  await page.waitForTimeout(120);
  await page.evaluate(() => { const el = document.querySelector(".vr-stage"); if (el) { el.scrollTop = 0; el.scrollLeft = 0; } });
  await page.locator(".vr-issue-locate").first().click();
  await page.waitForTimeout(400);
  const scrolled = await page.evaluate(() => { const el = document.querySelector(".vr-stage"); return el && (el.scrollLeft > 0 || el.scrollTop > 0); });
  bok("T9 放大态定位触发舞台滚动到问题位置", scrolled);
  await openDetails("编辑结构统计");
  const statsText = await vrTip(page,page.locator("summary", { hasText: "编辑结构统计" }));
  const statsCaliber = await vrTip(page,page.locator("summary", { hasText: "编辑结构统计" }).locator("..").locator(":scope > .vr-context-help"));
  bok("T9 面/共享边读候选 document（2 面 · 1 共享边）", statsText.includes("面 2") && statsText.includes("共享边 1"), statsText);
  bok("T9 无有效边拟合文档时锚点显示未统计，路径指令另列", statsText.includes("共享锚点 未统计") && statsText.includes("路径指令") && statsCaliber.includes("没有权威数据则不统计"));
  await page.locator('button[aria-label="适应窗口"]').click();

  bok("页面无未捕获脚本错误", pageErrors.length === 0, pageErrors.join(" | ").slice(0, 300));
  /* 证据截图（布局态）：写入 work 证据目录 */
  try {
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "glm-ui-final-layout.png"), fullPage: false });
  } catch { /* 截图失败不阻塞测试 */ }
  await browser.close();
  browser = null;
} catch (e) {
  behaviorFailed += 1;
  failed += 1;
  console.log(`  FAIL 行为测试未能执行/中断：${String(e && e.message ? e.message : e)}`);
  console.log("  （若为环境阻塞请如实记录；不得以桩替换过关）");
} finally {
  if (browser) await browser.close().catch(() => {});
  if (viteProc) {
    viteProc.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
}

console.log("[3] 依赖状态");
if (existsSync(join(root, "src", "core", "vectorRebuild.ts"))) {
  console.log("  core/vectorRebuild.ts 已存在：真实核心动作可在本页之外补充验证");
} else {
  console.log("  SKIP core/vectorRebuild.ts 尚未合并（Kimi 树实现）——tsc/Vite 的缺模块报错属预期依赖；真实重建/取消/应用/导出待合并后验证");
}
console.log(failed ? `\n${failed} 项未通过（其中行为测试 ${behaviorFailed}）` : "\n静态合同 + 真实 DOM 行为测试全部通过");
process.exit(failed ? 1 : 0);

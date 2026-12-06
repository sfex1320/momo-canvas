import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

// 独立页面只改本页 React 状态；不连接 ComfyUI、不改 MOMO 持久化数据。
const require=createRequire(import.meta.url);
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??"C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules","playwright"));
// 产物写本轮布局修复的专属目录，不覆盖 docs/qa/comfy-controls-20260928 的留存证据；端口可由环境变量覆盖（Windows 保留段可能占用 1430）。
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/comfy-controls-ui");
const port = process.env.MOMO_QA_PORT ?? "1430";
await mkdir(out, { recursive: true });
import {createServer} from './qa/p13-integ-vite.mjs';
const qaServer=await createServer({root:process.cwd(),configFile:false,cacheDir:(process.env.MOMO_QA_CACHE??process.env.TEMP)+'/vite',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','opencc-js/t2cn']},server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1430),strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
await qaServer.listen();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const checks = [];
const field = (key) => page.locator(`[data-param-key="${key}"]`);
const state = () => page.evaluate(() => window.__comfyControls.current);
const check = (name, actual, expected) => { assert.deepEqual(actual, expected, name); checks.push(name); };
// 瀑布流列数按真实 DOM 几何统计：首行（同一 top 的卡）去重后的 left 数量即列数。
const colCount = () => page.locator(".cf-masonry").evaluate((el) => {
  const cards = [...el.children].map((n) => n.getBoundingClientRect());
  const top = Math.min(...cards.map((b) => b.top));
  return new Set(cards.filter((b) => Math.abs(b.top - top) < 4).map((b) => Math.round(b.left))).size;
});
const select = async (key, label) => {
  await field(key).locator(".pop-trigger").click();
  const layer = page.locator(".pop-layer");
  const bounds = await layer.boundingBox();
  const viewport = page.viewportSize();
  assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1, "下拉浮层保持在视口内");
  await layer.getByRole("button", { name: label, exact: true }).click();
};

try {
 await page.goto(`http://[::1]:${port}/scripts/qa/comfy-controls.html`, { waitUntil: "networkidle", timeout: 120000 });
 await field("9.aspect_ratio").waitFor();
 check("原始英文比例键显示中文", await field("9.aspect_ratio").locator("label").innerText(), "比例");
 check("默认瀑布流为两列", await colCount(), 2);
  await page.locator(".qa-panel").screenshot({ path: path.join(out, "01-waterfall-wide.png") });
  await select("9.aspect_ratio", "自定义");
  check("新版下拉中文显示且保留英文协议原值", (await state()).aspect_ratio, "custom");
  await select("9.resolution", "4K");
  check("分辨率下拉可同步选择", (await state()).resolution, "4K");
  await select("9.alignment", "64");
  check("数值枚举提交为 number", (await state()).alignment, 64);
  await select("13.task_type", "图生图");
  check("旧版下拉中文显示且保留工作流原值", (await state()).task_type, "i2i");
  await select("13.mode", "是");
  check("布尔枚举提交为 boolean", (await state()).mode, true);
  const cfg = field("13.cfg").locator('input[type="number"]');
  await cfg.fill("8.2"); await cfg.press("Tab");
  check("精确输入同步滑块值", await field("13.cfg").locator('input[type="range"]').inputValue(), "8.2");
  await field("13.cfg").getByRole("slider").focus();
  await field("13.cfg").getByRole("slider").press("ArrowRight");
  check("滑块按节点步长同步数值", (await state()).cfg, 8.3);
  const width = field("9.custom_width").locator('input[type="number"]');
  await width.fill("1933"); await width.press("Tab");
  check("数值提交按节点步长对齐", (await state()).custom_width, 1920);
  await width.fill(""); await width.press("Tab");
  check("清空草稿失焦恢复有效值", await width.inputValue(), "1920");
  await field("13.prompt").locator("textarea").fill("新的主标题\n保留第二行");
  check("多行提示词输入同步", (await state()).prompt, "新的主标题\n保留第二行");
  await field("13.preserve_alpha").getByRole("switch").click();
  check("开关提交布尔值", (await state()).preserve_alpha, false);
  await page.getByRole("button", { name: "模板默认值", exact: true }).click();
  await select("9.alignment", "16");
  check("模板默认值与画布使用同一下拉控件", (await state()).alignment, 16);
  await page.getByRole("button", { name: "画布参数", exact: true }).click();
  await page.reload({ waitUntil: "networkidle" });
  await page.setViewportSize({ width: 440, height: 1100 });
  // ResizeObserver 下一帧提交排版，仍使用原来的单列几何断言。
  await page.locator(".cf-masonry").evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  check("窄视口瀑布流降为单列", await colCount(), 1);
  await page.locator(".qa-panel").screenshot({ path: path.join(out, "02-waterfall-narrow.png") });
  await select("9.aspect_ratio", "16:9");
  check("窄视口下拉可选择", (await state()).aspect_ratio, "16:9");
  check("浏览器页面无运行错误", errors, []);
  await writeFile(path.join(out, "ui-result.json"), JSON.stringify({ checks, errors, screenshots: ["01-waterfall-wide.png", "02-waterfall-narrow.png"], boundary: "独立浏览器控件夹具验证，不调用绘画模型，不修改用户工作流或配置" }, null, 2));
  console.log(`${checks.length} 项 ComfyUI 参数交互与瀑布流检查通过；截图已保存。`);
} catch(error) { await writeFile(path.join(out,"failure.json"),JSON.stringify({checks,errors,error:error.stack},null,2));throw error; } finally { await browser.close();await qaServer.close(); }

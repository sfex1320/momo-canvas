import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

// ComfyUI 字段映射真实组件验收：断线后可清映射 / 只读实际提交预览 / 本地草稿暂不生效 /
// 图片失效映射与本地值一致提示 / 换模板孤儿映射清理。内存夹具，不连真实 ComfyUI、不上传素材、不读写用户数据。
const require = createRequire(import.meta.url);
const runtime = process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const { chromium } = require(join(runtime, 'playwright'));
const port = process.env.MOMO_QA_PORT ?? '1430';
const output = process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/comfy-text-mapping-ui';
await mkdir(output, { recursive: true });

import {createServer} from './qa/p13-integ-vite.mjs';
const qaServer=await createServer({root:process.cwd(),configFile:false,cacheDir:(process.env.MOMO_QA_CACHE??process.env.TEMP)+'/vite',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','zustand','zustand/shallow','zustand/react/shallow','nanoid','@xyflow/react','ag-psd','jszip','pdf-lib','pdfjs-dist','opencc-js','opencc-js/t2cn']},server:{host:'::1',port:Number(process.env.MOMO_QA_PORT??1430),strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},logLevel:'error'});
await qaServer.listen();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1760, height: 1000 } });
const checks = [], failures = [], remote = [];
const caseErrors = [];
page.on('pageerror', (e) => caseErrors.push(e.message));
page.on('request', (r) => { if (!['[::1]', 'localhost'].includes(new URL(r.url()).hostname)) remote.push(r.url()); });
const verify = (name, actual, expected) => { checks.push(name); try { assert.deepEqual(actual, expected, name); } catch { failures.push({ name, actual, expected }); } };
const field = (key) => page.locator(`[data-param-key="${key}"]`);
const state = () => page.evaluate(() => window.__review.state());
const textMapBtn = page.getByRole('button', { name: '文本映射', exact: true });
const imgMapBtn = page.getByRole('button', { name: '输入映射', exact: true });

try {
  await page.route('**/__qa_comfy/object_info', (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.goto(`http://[::1]:${port}/scripts/qa/comfy-text-mapping.html`, { waitUntil: 'networkidle', timeout: 120000 });
  await field('2.value').waitFor();

  // —— ① 已连接：被替代字段显示只读「本轮实际提交」，本地草稿保留可恢复 ——
  verify('映射字段只读预览为上游实时输出', await field('2.value').locator('.cf-param-preview').innerText(), 'Qwen 当前输出');
  verify('映射字段带虚线弱化态', await field('2.value').evaluate((el) => el.className.includes('cf-param-replaced')), true);
  verify('旧手填文本不再直接摆在主控件（草稿收起）', await field('2.value').locator('textarea, input').count(), 0);
  await field('2.value').locator('.cf-param-draft-toggle').click();
  verify('本地草稿可展开且保留手填值', await field('2.value').locator('.cf-param-draft :is(textarea, input)').inputValue(), '我的手填正文');
  verify('草稿明确标注暂不生效', (await field('2.value').locator('.cf-param-draft').innerText()).includes('暂不生效'), true);
  await field('2.value').locator('.cf-param-draft-toggle').click();
  verify('留空正向字段自动合并也显示只读预览', await field('1.text').locator('.cf-param-preview').innerText(), 'Qwen 当前输出');
  verify('自动合并提示来源说明', (await field('1.text').locator('.cf-param-upstream').innerText()).includes('自动合并'), true);
  verify('本地有值无映射字段不误报覆盖', await field('4.system_prompt').locator('.cf-param-upstream').count(), 0);
  verify('本地有值字段主控件正常可编辑', await field('4.system_prompt').locator('textarea, input').first().inputValue(), '系统模板');
  await page.locator('.qa-page').screenshot({ path: `${output}/01-connected-preview.png` });

  // —— 字段旁直接改来源：把原先进入「正文」的文本移到「系统提示」，原框退出接入 ——
  await field('4.system_prompt').locator('.cf-param-source-select .pop-trigger').click();
  await page.locator('.pop-layer .pop-item', { hasText: '段1 ·' }).click();
  await page.waitForFunction(() => window.__review.state()?.textInputMap?.['4.system_prompt']?.nodeId === 'up-qwen');
  verify('系统提示框旁可直接选择上游文本', (await state()).textInputMap?.['4.system_prompt'], { from: 'node', nodeId: 'up-qwen', index: 0 });
  verify('原正文字段不再重复接入同一段', (await state()).textInputMap?.['2.value'], { from: 'none' });
  verify('自动接入的正向框也退出接入', (await state()).textInputMap?.['1.text'], { from: 'none' });
  verify('系统提示框立即预览实际接入文字', await field('4.system_prompt').locator('.cf-param-preview').innerText(), 'Qwen 当前输出');
  await page.locator('.qa-page').screenshot({ path: `${output}/01-inline-routing.png` });
  await page.evaluate(() => window.__review.setTextMap({ '2.value': { from: 'node', nodeId: 'up-qwen' } }));

  // —— ② 断线：映射入口保留，可进入清除；清除后恢复手填 ——
  await page.evaluate(() => window.__review.disconnect());
  await field('2.value').locator('.cf-param-upstream.err').waitFor();
  verify('断线后映射字段显示错误且保留可编辑草稿', await field('2.value').locator(':is(textarea, input)').first().inputValue(), '我的手填正文');
  verify('断线后「文本映射」入口仍可见可用', (await textMapBtn.count()) === 1 && (await textMapBtn.isEnabled()), true);
  await textMapBtn.click();
  await page.locator('.gd-side-panel .gd-slot-row').first().waitFor();
  const rowValue = page.locator('.gd-side-panel .gd-slot-row', { hasText: '正文' });
  verify('映射面板标注来源已失效', (await rowValue.locator('.gd-slot-state').innerText()).includes('来源已失效'), true);
  await rowValue.click();
  await page.getByRole('button', { name: '自动（默认规则）', exact: true }).click();
  await page.waitForFunction(() => !window.__review.state()?.textInputMap);
  verify('断线后可在面板清除旧映射', (await state()).textInputMap, undefined);
  await textMapBtn.click(); // 收起面板
  verify('清除映射后手填值恢复且不再报错', await field('2.value').locator(':is(textarea, input)').first().inputValue(), '我的手填正文');
  verify('清除后错误提示消失', await field('2.value').locator('.cf-param-upstream.err').count(), 0);
  await page.locator('.qa-page').screenshot({ path: `${output}/02-disconnect-cleared.png` });

  // —— ③ 上游图实际分配：主区域只显示本轮实际上游图，模板旧文件名收进可展开编辑区 ——
  await page.evaluate(() => window.__review.connectImage());
  await field('5.image').locator('.cf-param-preview-img').waitFor();
  verify('实际分配上游图的图片入口带虚线弱化态', await field('5.image').evaluate((el) => el.className.includes('cf-param-replaced')), true);
  verify('主区域显示本轮实际上游图缩略图', await field('5.image').locator('.cf-param-preview-img').count(), 1);
  verify('模板旧占位文件名不在主显示', (await field('5.image').innerText()).includes('占位A.png'), false);
  verify('无本地值时旧文件名不摆在主控件', await field('5.image').locator('input, textarea').count(), 0);
  const imgToggle = field('5.image').locator('.cf-param-draft-toggle');
  verify('模板旧值标注为模板原值（不误称留空草稿）', (await imgToggle.innerText()).includes('模板原值'), true);
  await imgToggle.click();
  const imgDraft = field('5.image').locator('.cf-param-draft :is(textarea, input)');
  verify('可展开编辑区保留模板/本地输入', await imgDraft.inputValue(), '占位A.png');
  await imgDraft.fill('本地新图.png');
  await page.waitForFunction(() => !document.querySelector('[data-param-key="5.image"]')?.className.includes('cf-param-replaced'));
  verify('输入本地值后退出替代状态', await field('5.image').evaluate((el) => el.className.includes('cf-param-replaced')), false);
  verify('本地值进入主控件优先生效', await field('5.image').locator(':is(textarea, input)').first().inputValue(), '本地新图.png');
  verify('本地值优先后上游提示消失', await field('5.image').locator('.cf-param-upstream').count(), 0);
  await page.locator('.qa-page').screenshot({ path: `${output}/03-image-assigned.png` });
  await page.evaluate(() => window.__review.disconnectImage());

  // —— ④ 图片失效映射与本地值一致：本地值中性提示、无本地值报错；入口可清理 ——
  await page.evaluate(() => window.__review.setImageCase());
  await field('6.image').locator('.cf-param-upstream.err').waitFor();
  const note5 = field('5.image').locator('.cf-param-upstream');
  verify('本地值图片参数显示本地值优先中性提示', (await note5.innerText()).includes('本地值优先'), true);
  verify('本地值图片参数不按错误拦截展示', await field('5.image').locator('.cf-param-upstream.err').count(), 0);
  verify('本地值优先中性提示不标替代虚线', await field('5.image').evaluate((el) => el.className.includes('cf-param-replaced')), false);
  verify('本地值图片参数主控件保持正常可编辑输入', await field('5.image').locator(':is(textarea, input)').first().inputValue(), '本地图.png');
  verify('无本地值的失效映射图片参数显示错误', (await field('6.image').locator('.cf-param-upstream.err').innerText()).includes('运行前会报错拦截'), true);
  verify('无上游图时「输入映射」入口仍可见可用', (await imgMapBtn.count()) === 1 && (await imgMapBtn.isEnabled()), true);
  await imgMapBtn.click();
  await page.locator('.gd-side-panel .gd-slot-row').first().waitFor();
  verify('输入映射面板列出两个图片入口', await page.locator('.gd-side-panel .gd-slot-row').count(), 2);
  verify('失效入口标注来源已断开', (await page.locator('.gd-side-panel .gd-slot-state').allInnerTexts()).filter((t) => t.includes('来源已断开')).length, 2);
  await page.locator('.gd-side-panel .gd-slot-row').nth(1).click();
  await page.getByRole('button', { name: '自动（按剩余图片顺序）', exact: true }).click();
  await page.waitForFunction(() => Object.keys(window.__review.state()?.imageSlotMap ?? {}).length === 1);
  verify('可在面板清除失效图片映射（保留另一条）', Object.keys((await state()).imageSlotMap ?? {}), ['5.image']);
  await imgMapBtn.click(); // 收起面板
  await page.locator('.qa-page').screenshot({ path: `${output}/04-image-stale.png` });

  // —— ⑤ 换模板：孤儿文本映射可清理，不误填新字段 ——
  await page.evaluate(() => { window.__review.setTextMap({ '2.value': { from: 'node', nodeId: 'up-qwen' } }); window.__review.switchTemplate('qa-other'); });
  await field('1.text').waitFor();
  verify('换模板后不再渲染旧模板字段', await field('4.system_prompt').count(), 0);
  verify('换模板后「文本映射」入口仍可见（存在已保存映射）', (await textMapBtn.count()) === 1 && (await textMapBtn.isEnabled()), true);
  await textMapBtn.click();
  await page.locator('.gd-side-panel .cf-orphan-row').waitFor();
  verify('孤儿映射单独列出且不参与运行', await page.locator('.gd-side-panel .cf-orphan-key').allInnerTexts(), ['2.value']);
  verify('新模板字段未被旧映射误填', (await state()).textInputMap?.['1.text'], undefined);
  await page.locator('.gd-side-panel .cf-orphan-row button[title="清掉这条失效映射"]').click();
  await page.waitForFunction(() => !window.__review.state()?.textInputMap);
  verify('孤儿映射可清除', (await state()).textInputMap, undefined);
  await page.locator('.qa-page').screenshot({ path: `${output}/05-orphan-cleared.png` });

  verify('验收不调用外部服务', remote, []);
  verify('浏览器页面无运行错误', caseErrors, []);
  await writeFile(`${output}/ui-result.json`, JSON.stringify({ checks, failures, remote, errors: caseErrors, boundary: '真实 ComfyConfigPanel + 内存节点/模板夹具；object_info 路由拦截为空；不连真实 ComfyUI、不上传素材、不运行模型、不读写用户数据。' }, null, 2));
  if (failures.length) {
    console.log(`失败 ${failures.length} 项：`);
    for (const item of failures) console.log(`${item.name}；实际 ${JSON.stringify(item.actual)}，预期 ${JSON.stringify(item.expected)}`);
    process.exitCode = 1;
  } else console.log(`${checks.length} 项字段映射交互检查通过；产物在 ${output}/。`);
} finally { await browser.close();await qaServer.close(); }

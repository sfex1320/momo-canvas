/** 汇总已完成的截图矩阵；不操作产品状态。 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]='G:/Project/momo智能画布/work/build-cache/tmp';
const dir='docs/qa/ux-audit-20261103',before=JSON.parse(await fs.readFile(`${dir}/before/results.json`,'utf8')),after=JSON.parse(await fs.readFile(`${dir}/after/results.json`,'utf8'));
assert.equal(after.results.length,after.states.length*9);assert.equal(before.results.length,before.states.length*9);assert.equal(after.errors.length,0);
const themes=['light','dark','black'],widths=[1024,1280,1440],links=(state,phase)=>themes.flatMap(t=>widths.map(w=>`[${t}/${w}](${phase}/${state}-${t}-${w}.png)`)).join(' · ');
let coverage='# A1 截图矩阵\n\n每个状态均有云白、深空蓝、深邃黑 × 1024、1280、1440，共 9 张修前和 9 张修后截图。节点位置可自由平移，节点越过视口不当作固定面板溢出；固定面板边界单独断言。\n\n| 状态 | 修前 | 修后 |\n|---|---|---|\n';
for(const s of after.states)coverage+=`| ${s} | ${links(s,'before')} | ${links(s,'after')} |\n`;
await fs.writeFile(`${dir}/coverage.md`,coverage);
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:1000}}),contacts=[];
try{
 for(const theme of themes)for(const width of widths){
  const rows=after.states.map(s=>after.results.find(r=>r.state===s&&r.theme===theme&&r.width===width));
  for(let start=0;start<rows.length;start+=16){
   const cells=await Promise.all(rows.slice(start,start+16).map(async r=>`<article><p>${r.state}</p><img src="data:image/png;base64,${(await fs.readFile(`${dir}/after/${r.shot}`)).toString('base64')}"></article>`));
   await page.setContent(`<html><style>body{margin:0;background:#34373c;color:white;font:12px sans-serif;display:grid;grid-template-columns:repeat(4,320px)}article{height:250px}p{height:20px;margin:4px}img{width:320px;height:220px;object-fit:contain}</style>${cells.join('')}</html>`);
   const name=`contact-${theme}-${width}-${start/16}.jpg`;await page.screenshot({path:`${dir}/${name}`});contacts.push(name);
  }
 }
}finally{await browser.close();}
await fs.writeFile(`${dir}/contacts.md`,'# 修后联系表\n\n'+contacts.map(n=>`- [${n}](${n})`).join('\n')+'\n');
const get=(q,t)=>q.results.find(r=>r.state==='canvas-empty'&&r.theme===t).geometry.contrast.muted.toFixed(2);
const screenshot=(name,custom=false)=>`[修前](before/${custom?name:`${name}-dark-1024`}.png) / [修后](after/${custom?name:`${name}-dark-1024`}.png)`;
const table=[
 ['标题栏','多标签挤压品牌，1024 宽折为两行','P2','品牌禁止收缩及换行；画布标签继续横向滚动。shell.css:18',screenshot('target-titlebar',true)],
 ['画布底部','运行/缩放条遮住添加坞前部入口','P1','视图条移到画布左上，避免与添加坞及可变高生成栏相交。canvas.css:1745',screenshot('target-dock',true)],
 ['添加坞','div 只有鼠标交互，Tab/Enter 无法添加','P2','改为原生 button，保留点击与拖拽处理。SmartCanvas.tsx:1669',screenshot('canvas-empty')],
 ['三主题辅助文字',`小字号灰字对面板仅 ${themes.map(t=>get(before,t)).join(' / ')}:1`,'P1',`只调整 --text-3，修后 ${themes.map(t=>get(after,t)).join(' / ')}:1；禁用态另计。theme.css:92/124/161`,screenshot('settings-request')],
 ['通用 Modal','缺语义、初始焦点/圈定、Esc；键盘可落到背景','P2','增加 dialog 语义和共享焦点守卫；仅处理最上层，给浮出下拉让位。kit.tsx:128，useDialogFocus.ts:4',screenshot('target-dialog',true)],
 ['破坏性确认卡','焦点和 Esc 未受控','P2','alertdialog、取消按钮初始聚焦；Esc 取消，关闭恢复原触发器。AskCard.tsx:24',screenshot('confirm-card')],
 ['打光辅助光排序','↑/↓ 文字字符；首尾禁用无单独说明','P2','新增手绘 IcArrowU/D，保留 aria-label，补首尾原因。RelightNode.tsx:120',screenshot('target-light-sort',true)],
 ['多角度/打光属性','4 个下拉的当前值没图标，同菜单选项图标重复','P2','全部 triggerIcon；用日光/窗/烛/灯/反射与不同遮挡语义图标。RelightNode.tsx:186，MultiAngleNode.tsx:139',screenshot('node-relight-idle')+'；'+screenshot('node-multiAngle-idle')],
 ['初剪交付 → 配音','作用片段、配音角色使用原生 select','P2','改统一 PopSelect，每项带图标；sid/cid、角色换选清空音色的处理保持原样。AudioSetup.tsx:37',screenshot('target-audio-dark-1024',true)],
];
const files=JSON.parse(await fs.readFile('work/build-cache/ux-audit-20261103/changed-files.json','utf8'));
const tests=[['npx tsc --noEmit','通过，0 错误','tsc.log'],['npm run build','通过；保留现有大 chunk 提示','build.log'],['node scripts/qa/ux-audit.mjs',`${after.states.length} 状态 × 3 主题 × 3 宽度，${after.results.length} 张修后图；几何、文本令牌对比度、原生下拉、浏览器异常断言通过`,'after.log'],['node scripts/qa/ux-audit-interactions.mjs','10 项键盘/焦点/图标/遮挡检查通过','interactions-after.log'],['node scripts/test-hotkeys.mjs','通过','test-hotkeys-final.log'],['node scripts/qa/canvas-hotkeys.mjs','通过，含导演台作用域和新增控件冲突回归','canvas-hotkeys.log'],['node scripts/test-angle-light.mjs','312 项几何、110 组旧提示词指纹及多光源/遮挡兼容通过','test-angle-light-final.log'],['node scripts/test-background-run.mjs','通过：归属、取消、旧进度/finally 隔离','test-background-run-final.log'],['node scripts/test-b3-ui.mjs','通过','test-b3-ui-final.log'],['node scripts/qa/ui-fixes.mjs','通过：8 组滑杆/箭头、高清/扩图、72 组 Comfy 几何、历史删除确认','ui-fixes.log'],['node scripts/qa/structured-adjust.mjs','通过：取消竞态、最新值自动应用、撤销重做、真实 Worker、SVG/PNG/Markdown 导出','structured-adjust.log'],['node scripts/test-comfy-catalog-sync.mjs','通过；只补宿主导出','test-comfy-catalog-sync-final.log'],['node scripts/test-director-delivery.mjs','140 项通过；只补宿主导出','test-director-delivery-final.log'],['node scripts/test-director-persistence.mjs','失败：原节点停止输出旧成片（断言保留）','test-director-persistence-final.log'],['node scripts/test-director-prompt-persistence.mjs','8 通过 / 1 失败：检查点错误文案与旧断言不同（断言保留）','test-director-prompt-persistence-final.log']];
await fs.mkdir(`${dir}/logs`,{recursive:true});
for(const [, ,log] of tests)await fs.copyFile(`work/build-cache/ux-audit-20261103/${log}`,`${dir}/logs/${log}`);
for(const name of ['test-comfy-catalog-sync','test-director-persistence','test-director-delivery','test-director-prompt-persistence'])await fs.copyFile(`work/build-cache/ux-audit-20261103/${name}-before.log`,`${dir}/logs/${name}-before.log`);
for(const name of ['director-before.log','director-after.log','audio-comparison.log'])await fs.copyFile(`work/build-cache/ux-audit-20261103/${name}`,`${dir}/logs/${name}`);
const readme=`# A1 大范围 UI/UX 抽查与修复 · 2026-11-03

本轮完成 ${after.states.length} 个浏览器界面/状态的系统抽查：云白/深空蓝/深邃黑 × 1024/1280/1440，修前 ${before.results.length} 张、修后 ${after.results.length} 张。9 项明确 UI 缺陷已修；未改变节点/设置/草稿数据结构与生成、授权、采用、归属规则。没有启动、重启或结束 MOMO/Vite，没有收费生成、提交、推送或委派。

## 证据与复现

- [全部状态和 9 格修前/修后链接](coverage.md)；[45 张修后联系表](contacts.md)；[原始测量](after/results.json)；[修前测量](before/results.json)。
- 真实 Titlebar、SmartCanvas、节点、NodeEditMenu、生成栏、助手、资产库、SettingsDialog 全部 21 页、导演台七工位、同步中心、Comfy 参数、矢量/元素/海报/合成等组件。只注入隔离项目、图像及状态，外部请求被阻断；运行态非真实模型任务。
- UI 夹具不执行 App 的原生初始化，不读取用户真实配置，不调用模型。窗口统一高 900。空项目导演台各工位均等待懒加载完成后截图；节点按真实高度适应视口。
- 同步中心/设置中桌面专属能力只作浏览器提示检查；真正写盘、媒体导出由已有隔离协议测试承担。不能据此声称原生 GUI 全流程通过。
- 抽查脚本检查固定面板边界、文档水平溢出、标题单行、视图条与添加坞/生成栏不相交、可见原生 select，以及主/次/辅助文本令牌对 panel-solid 的对比度。不是对所有文本、透明叠层、禁用态或图片内容的全量 WCAG 认证。
- AudioSetup 修前展开截图由修改前完整源码副本通过 Vite 装载，仅把相对 import 改为原源码绝对路径；其余组件采用最终版本。[18 张三主题三宽度比对测量](audio-comparison.json)。辅助光排序的定向修前图同样使用保留的原 RelightNode 与原样式副本，实际呈现旧 ↑/↓ 字符；通用对话框修前定向图复用原矩阵的 dialog-dark-1024 实拍。
- 中途一次夹具 HMR 打断的轮次已排除；完整重跑后，人工联系表检查还发现首次加载的工位需等待中文省略号状态，已修正等待条件并补验七工位全部 9 格。[七工位补验日志](logs/director-after.log)，最终结果以 after/results.json 为准。

## 已修问题

| 位置 | 问题/根因 | 严重度 | 修复方式（源码位置） | 修前/修后截图 |
|---|---|---|---|---|
${table.map(row=>'| '+row.join(' | ')+' |').join('\n')}

Modal/AskCard 的焦点管理只在最上层起效，长表单保持原有滚动。下拉 Esc 先关闭下拉；嵌套确认 Esc 只取消该卡，焦点回到打开按钮；第二次 Esc 才关父对话框。[10 项定向结果](after/interactions.json)。本轮没有新增快捷键绑定。

## 测试宿主修复与剩余失败

四项打包失败均已先复现，[基线日志](logs/test-comfy-catalog-sync-before.log)。没有修改业务断言：

- comfy-catalog-sync：补 Resource/Channel 与 loadComfyRuntime/useComfyRuntime；目录增删改、离线/不完整扫描保护和独立模板隔离通过。
- director-delivery：补 NODE_INPUTS、flushBoards/flushAssets、edgeClassFor/wouldCycle、stat/readFile；140 项通过，非目标文件 IO 使用显式报错桩。
- director-persistence：工具 mock 转发真实 utils 导出并保留原确定性 uid；打包通过后旧断言仍失败。fixture 没有原节点 outputUrl 与有效 outputAssetSignature；当前 directorStore.ts:63–71 要求 URL、资产签名和唯一归属证据才撤销，避免回退前序保护，未改业务实现或断言。
- director-prompt-persistence：补 .md 文本加载、真实 utils/交付输入模块导出，保留原 uid/签名 mock；8/9 通过。conversationJournal.ts:6、:107 把写失败转为中文检查点保护错误，旧断言只接受 fixture write failure；没有为了通过而修改断言或移除保护。

| 命令 | 结果 | 日志 |
|---|---|---|
${tests.map(([cmd,result,log])=>'| '+cmd+' | '+result+' | [日志](logs/'+log+') |').join('\n')}

## 未修项、建议与未验证

| 项目 | 状态/原因 |
|---|---|
| 上述两项导演持久化测试断言 | 未修。补齐宿主后暴露，不能修改断言含义或回退 R1/R1b 的来源保护来制造通过；需由对应测试维护任务核对新的期望。 |
| 源码扫描到的深层原生 select（MaterialStation.tsx:36/82、SegmentWriter.tsx:32/68、Agent*Controls、PromptAiTools、GgufImportDialog） | 未验证/未修。本轮空项目与普通助手状态未进入这些带版本、提案或导入文件的条件表单；仍违反统一控件方向，列为 P2 待办。应补真实授权/版本/导入数据的浏览器夹具后逐项换控件，不把本轮普通状态 select=0 解读为全仓已消除。 |
| 原生 Tauri GUI、真实 ComfyUI 服务、OS 文件选择/拖放、原生窗口控件 | 未验证。按本次约束保持软件关闭；浏览器无法证明这些能力。 |
| 真实模型运行、成功/失败/取消收费链路、真实音视频播放和最终成片质量 | 未验证。本轮只注入状态和隔离 HTTP/IO；没有创建真实生成请求。 |
| 导演台深层有数据项目、极端长名称/超大资产量、全部弹层组合、读屏软件 | 未验证。抽查不等于所有排列穷尽；已运行前序 U1/快捷键/多光源/矢量调节关键回归。 |
| 流程重设计/说明重新分组 | 建议后续依据真实使用数据决策，本轮没有擅自改变。 |

## 改动文件

${files.map(f=>'- '+f).join('\n')}

另新增本目录截图、测量、报告、日志；临时基线/构建/测试缓存在 work/build-cache/ux-audit-20261103，系统临时目录由本次进程显式指向 G:/Project/momo智能画布/work/build-cache/tmp。未修改 Rust，未打包发行版。相关旧 QA 脚本按其既定路径也更新了 U1/快捷键证据；本目录保存实际命令日志。

## 重跑

使用已有 QA Vite http://[::1]:1430，不启动桌面软件：

\`\`\`powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:AUDIT_PHASE='after'
node scripts/qa/ux-audit.mjs
node scripts/qa/ux-audit-interactions.mjs
node scripts/qa/ux-audit-report.mjs
\`\`\`

抽查脚本默认复验修后；AUDIT_PHASE=before 只用于变更前留证，不应对最终代码重写历史基线。报告脚本要求 before/after 的完整 9 格矩阵，缺图或浏览器异常会拒绝生成。
`;
await fs.writeFile(`${dir}/README.md`,readme);
console.log(`报告已生成：${after.states.length} 状态、${after.results.length} 张修后图、${contacts.length} 张联系表`);

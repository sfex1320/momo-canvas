/** 从实际日志和起始副本汇总本轮证据，不依赖工作树 HEAD。 */
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const dir='docs/qa/parts-workflow-20261104/p6c';
const json=async p=>JSON.parse((await readFile(`${dir}/${p}`,'utf8')).replace(/^\uFEFF/,''));
const before=await json('before/commands.json'),after=await json('after/commands.json');
assert.equal(after.length,11,'全部指定命令、弹窗回归和海报框选回归均须运行');
assert.ok(after.every(r=>r.exitCode===0),'存在尚未通过的命令');
const count=async r=>{const output=await readFile(r.log,'utf8'),nested=[...output.matchAll(/(?:快速拆件真实执行器与协议|文字与矢量运行时|原生 SVG 文字|P3面板运行时|P6b 识图核心)\s+(\d+)\s*项通过/g)];return nested.length?nested.reduce((n,m)=>n+Number(m[1]),0):r.passed;};
const verified=[];
for(const row of after){const old=before.find(r=>r.name===row.name);verified.push({...row,passed:await count(row),beforeExit:old?.exitCode??1,beforePassed:old?await count(old):0,beforePhase:old?'before':'red'});}
await writeFile(`${dir}/verified-commands.json`,JSON.stringify(verified,null,2));
const shots=await json('after/popover/results.json'),poster=await json('after/poster-overlay/results.json');
assert.equal(shots.shots.length,36);assert.equal(shots.errors.length,0);assert.equal(poster.passed,8);assert.equal(poster.errors.length,0);
const snapshots=await json('before/snapshot-files.json');
const added=['src/modules/canvas/parts/PartConfigFields.tsx','src/modules/canvas/parts/PartsPopover.tsx','src/modules/canvas/parts/PartItemPopover.tsx','src/modules/canvas/parts/PartsBatchPopover.tsx','scripts/test-parts-popover-runtime.mjs','scripts/test-poster-overlay-runtime.mjs','scripts/test-parts-p6c-suite.mjs','scripts/qa/report-parts-p6c.mjs'];
const changed=[],unchanged=[],hashes={};let diff='';
for(const path of [...snapshots,...added]){
 const oldPath=`${dir}/before/source/${path}`,old=existsSync(oldPath)?readFileSync(oldPath):null,now=readFileSync(path);
 if(old?.equals(now)){unchanged.push(path);continue;}
 changed.push({path,status:old?'修改':'新增'});hashes[path]=createHash('sha256').update(now).digest('hex');
 if(old){const r=spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--',oldPath,path],{encoding:'utf8'});assert.ok(r.status===0||r.status===1,r.stderr);diff+=r.stdout;}
 else diff+=`\n--- /dev/null\n+++ ${path}\n`+now.toString().split('\n').map(s=>'+'+s).join('\n')+'\n';
}
assert.deepEqual(readFileSync('AGENTS.md','utf8').split(/\r?\n/).slice(1),readFileSync(`${dir}/before/source/AGENTS.md`,'utf8').split(/\r?\n/),'AGENTS 仅增加顶部一行');
for(const path of ['src/core/quickElements.ts','src/core/partsPrompt.ts','scripts/qa/planar-ui.mjs'])assert.ok(unchanged.includes(path),path+' 不应改变');
await writeFile(`${dir}/changed-files.json`,JSON.stringify({changed,unchanged},null,2));await writeFile(`${dir}/source-sha256.json`,JSON.stringify(hashes,null,2));await writeFile(`${dir}/task-review.diff`,diff);
const themes=['light','dark','black'],widths=[1280,1440],scenes=[['list','清单行'],['item-step2','② 构件弹窗'],['item-step3','③ 结果检查'],['batch','总体批量设置'],['nested','嵌套内框选中'],['merge','Shift 多选']];
const shotRows=scenes.map(([id,label])=>'| '+label+' | '+themes.flatMap(t=>widths.map(w=>{const file=`${id}-${t}-${w}.png`;assert.ok(shots.shots.includes(file));assert.ok(existsSync(`${dir}/after/popover/${file}`));return `[${t} ${w}](after/popover/${file})`;})).join(' | ')+' |').join('\n');
await writeFile(`${dir}/screenshots.md`,`# P6c 截图清单\n\n真实组件，独立无头浏览器；三主题 × 两种宽度 × 六种状态，共 36 张。使用确定性合成素材，不代表真实模型出图质量。③侧窗滚动至结果检查，以显示 Alpha/尺寸/蒙版/低像素及历史入口。\n\n| 状态 | 浅色 1280 | 浅色 1440 | 深蓝 1280 | 深蓝 1440 | 深黑 1280 | 深黑 1440 |\n|---|---|---|---|---|---|---|\n${shotRows}\n\n视口、实际浮层矩形及断言见 [运行时记录](after/popover/results.json)。\n`);
const rows=verified.map(r=>`| \`${r.command}\` | ${r.beforeExit} / ${r.beforePassed}${r.beforePhase==='red'?'（新增用例红测）':''} | ${r.exitCode} / ${r.passed} |`).join('\n');
const list=changed.map(r=>`- \`${r.path}\`：${r.status}。`).join('\n');
await writeFile(`${dir}/README.md`,`# P6c 拆件侧窗、批量设置与框选交互 · 2026-11-04

已完成本轮白名单范围。全部指定命令及新增回归通过；三主题双宽度截图 36 张，弹窗交互 ${shots.passed} 项、海报框选 ${poster.passed} 项通过。未委派、未提交/推送、未启动/强杀/重启 MOMO；无真实模型或付费请求。所有构建、缓存、临时文件及证据均在 G 盘。

## 改动位置

${list}

本轮与起始文件逐项比较：[task-review.diff](task-review.diff)、[changed-files.json](changed-files.json)、[源码哈希](source-sha256.json)。主仓已有的其他改动不计入本轮成果；AGENTS 仅追加顶部一行。导出、识别算法、Rust、共享类型和 PopLayer 本体均未改变。

## 原“当前件”能力迁移核对

删除前已列出完整清单（本证据文档的起始版本及 before/source/QuickElementsPanel 副本可追溯）；删除后逐项核对如下。

| 原能力 | 新位置 | 验收 |
|---|---|---|
| 名称、类别 | 构件侧窗 → 构件信息 | 编辑后读取真实草稿 |
| 本件要求 | 提示词七字段；旧稿 description 作为外观保留 | 七字段逐项编辑、组合词实时变化、source=user |
| 确认文字 | 文字原文，兼容写回 item.text | 真实草稿同步；文字仍由 spec 同源请求 |
| ② X/Y/宽/高 | 构件信息，②③均可编辑 | 源像素数值与归一化框一致，继续使用 NumberInput |
| 本件模型/像素/视角/质量 | 生成设置 | 四项覆盖、单独设置标记、恢复跟随 |
| 最终重绘提示词 | 提示词下方可展开只读区域 | 与实际绘画请求逐字一致；无模型也可预览组合描述 |
| 要求过期提示与处理守卫 | 结果检查 | 沿用 inputFingerprint；现有旧蒙版/换图守卫回归通过 |
| Alpha、透明比例、实际尺寸、目标、notice | 结果检查 | 各内容均可见，实际像素不插值 |
| 抠除外缘底色 | 结果检查操作 | 产生候选并保留历史 |
| 精细蒙版 | 结果检查操作 | 打开、Esc 只关蒙版、应用后回侧窗并留历史 |
| 连接超清放大 | 结果检查操作 | 创建现有放大节点 |
| 透明检查说明 | 结果检查 InfoTip | 原说明保留 |
| 接受当前低像素 | 结果检查勾选 | 未接受时已检查禁用；接受后可检查 |
| 已检查边缘/完整性/清晰度 | 结果检查勾选 | 实际写入 reviewed，仍有 Alpha/降档/过期守卫 |
| 历史素材 | 结果检查可展开区域 | 切换结果、清审阅、保留当前素材 |
| 移除本件 | 侧窗底部 | 删除正确构件、清除其合并选择并关闭侧窗 |
| 原清单上的重绘本件 | 侧窗固定底栏 | 付费报价确认/取消/提交，Codex 直接执行 |
| ③文字处理 | 侧窗下部 | 原 OCR/字体/颜色/去字/候选/PSD/SVG 共 54 项回归保留 |
| 原统一 ConfigFields、应用到已选 | 总体批量设置侧窗 | 清除已勾选件覆盖，保留未勾选件；批量报价与执行 |
| 附原效果图、整体拆件要求 | 总体批量设置侧窗 | 草稿实时写回，原效果图两/三图及单次读取回归保留 |

## 交互和定位

- 清单仅保留勾选、序号、名称、状态与 ▸。勾选表示是否参与批量；普通点击仅切换当前构件。
- 构件侧窗以整行作为锚点，复用 PopLayer side：空间足够向右，否则向左，并按实测宽高收进视口；独立 Portal 到 body，层级自动高于 .le-overlay。侧窗宽 416px（间距令牌推导），高度上限 704px 且随视口缩小，表单独立滚动、重绘固定底部；关闭后焦点回到三角入口。后开的下拉/报价沿浮层栈递增，Esc 只关闭最上层。
- 七字段编辑保留 AI 原值到 spec.ai 元数据，且保留原 description/text；恢复时精确还原。没有 AI 原值的旧稿不提供恢复按钮。元数据不参与请求或指纹；用户字段仍全部参与原指纹。无结构化描述的旧件仍保留原要求。
- 普通点击命中包含点的最小面积框；按面积设置 z-index，小框始终在上，选中外框也不遮内框。DOM 顺序保持原计划顺序，组装框编号与键盘顺序不变。Alt 从当前命中框切到面积序列下一项并循环，不触发拖动。原移动、四角、比例约束、键盘微调及禁用态保留。
- multiSelection 为可选属性，仅拆件②③启用。Shift 点击预览框或清单行加入/移出合并选择，虚线及彩色底区别于当前件细实线；复选框与这份选择互不修改。达到两件显示“合并为一件（N）”，使用 mergeQuickItems；名称连接，范围取并集，spec 按字段汇总，文字原文保留，补齐要求追加组合相对位置，不额外调用 AI。合并后清空专用选择。Esc 在没有上层弹窗时先清空选择，再按原规则关闭面板。海报未传多选属性，保留单选。

## 改动前后命令与通过数

| 命令 | 前：退出码 / 通过数 | 后：退出码 / 通过数 |
|---|---|---|
${rows}

runtime 总数包括其自动续跑：主执行器 58 + 文字/矢量 54 + TIF 9 + P6b 识图 25 = 146。原 before/commands.json 的 passedLines 只是“通过：”输出行数；此表与 [verified-commands.json](verified-commands.json) 按日志中的实际汇总重新统计。types/build 各记一项完整检查；poster-psd 记一个包含层序/文字/字体/DPI/拒绝路径的综合回读组。原始命令、退出码和输出在 [before](before/commands.json)、[after](after/commands.json) 及各同名 log。

新增用例已先复现旧实现缺少三角入口、外框遮内框；另有合并字段为空的红测，见 [red](red/commands.json)。原全部断言保留，仅将原运行时测试的操作入口迁到侧窗。P4 对比度曾因侧窗过高遮住步骤条而失败，已修生产 CSS 限高，原像素/对比度断言无放宽。

## 截图与边界

[36 张截图完整矩阵](screenshots.md)：清单行、②构件侧窗、③结果检查、总体批量设置、内框命中、Shift 多选；每项都有 light/dark/black × 1280/1440。另验证 24 件长清单末行、1280×720、滚动/缩放后的视口收拢与 Tab 循环。布局测量、无浏览器异常记录见 [弹窗运行时](after/popover/results.json)；海报八项行为见 [海报框选](after/poster-overlay/results.json)。

验收为隔离浏览器真实组件及本地协议/像素回归。绘画输出使用确定性本地桩，未验证真实收费模型生成质量、原生 Tauri GUI 或 Photoshop；前端 build 不代表发行版已更新。本轮无 Rust 变更，不需要为本轮改动重建原生宿主。
`);
console.log(JSON.stringify({changed:changed.length,commands:verified.length,screenshots:shots.shots.length,checks:shots.passed+poster.passed}));

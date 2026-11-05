# T1 快捷键、删除与撤销验收（2026-11-02）

本轮在主工作区直接修复，未委派、未提交/推送、未新建分支/工作树，未启动/重启 MOMO 桌面软件。复用 `http://[::1]:1430`，未关闭该 Vite。所有任务临时文件、浏览器临时目录和构建缓存沿用 G 盘路径。工作区没有找到单独的 `20261102-common-constraints.md`，按任务消息中完整粘贴的通用约束执行。

最终结果：**200/200 项通过，页面错误 0，快捷键核对表 72 条；类型检查退出 0；前端构建退出 0。** 下方单列两个既有测试宿主失败与 pnpm 环境缺失，不计为通过。

## 已证实的根因与复现

| 问题 | 任务前复现步骤、证据 | 修复位置 |
|---|---|---|
| 隐藏扩图会话锁住全部画布快捷键 | 导入图片 → 编辑 → 扩图，无须生成。任务前 `NodeShell.tsx:218` 在 `editing` 改变时把 `NodeEditMenu` 从 Fragment 子级换到直接子级，旧菜单卸载，新菜单的 `open/view` 重置。扩图浮层消失，`ui.mediaEdit.mode` 却仍为 `outpaint`。再次点编辑会打开普通菜单；旧热键处理器继续因 `mediaEdit` 让位。见 `outpaint-red.log`（状态断言已通过，关闭等待却看到 `ne-menu-pop`）。 | `src/modules/canvas/NodeShell.tsx:220` 保持同一带 key 的菜单实例；`NodeEditMenu.tsx:86` 卸载清所属扩图会话，`:92` 触发钮关闭也走完整 close。 |
| 切画布后留下不可见编辑锁 | 图片进入裁剪 → 新建/切换画布。任务前没有清理原 `mediaEdit`，新画布没有对应编辑器却继续阻塞全部热键。见 `board-edit-red.log`，直接记录残留的 crop 会话。 | `src/core/stores/boardStore.ts:674` 在切换会话历史时关闭原节点编辑器。新建、切板、活动画布归档共用该入口。 |
| 快速删除没有独立撤销边界 | 新增节点后立即 Delete → Ctrl+Z，任务前 300ms 节流跳过删除快照，恢复成更早状态。删除后立即添加也会合并到删除记录。见 `red.log` 的删除失败、`delete-followed-by-add-red.log`。 | `boardStore.ts:1661` 原子删除强制快照，删除完成重置节流边界。 |
| 切画布丢撤销历史、较老历史丢结果 | 任务前 `newBoard/switchBoard` 直接 `clearHistory()`；30 步以上的快照还会主动清掉 results/src/textOut/videoResults。切板复现见 `red.log`。 | `boardStore.ts:674` 按画布保存会话历史；`:690` 起保留完整不可变数据引用，仍保留原有每板 60 步上限。 |
| 文本 Ctrl+Z 被图上编辑抢走 | inpaint/mark 等模式中，`EditSurface` 的 window 捕获监听在 textarea 的文本撤销前就消费 Ctrl+Z，增加蒙版 undoTick。 | `src/modules/canvas/EditSurface.tsx:39` 文本焦点/事件目标让位，Shift+Z 不误当蒙版撤销。 |
| 已删除节点仍可被旧板记录写入 | 切走再回原板 → 删除节点 → 调用迟到 updateData。任务前会搜索 `boards[activeId]` 的旧快照，把结果写进已删除节点的陈旧记录。见 `red.log` 的迟到结果失败。 | `boardStore.ts:1594` 先验证实际存在的目标；查非活动板时排除活动板旧记录，缺目标不入历史、不记配置、不保存。 |
| 撤销恢复永久 running、旧任务覆盖恢复节点 | 删除运行节点 → 撤销。任务前原样恢复 running，原任务已经不存在；同 ID 还可能接收旧请求。见 `red.log`。 | `boardStore.ts:690` 恢复时无有效任务则 idle，矢量草稿则 canceled；`:1661` 删除中止对应任务；`runner.ts:425`、`:2978` 将写回固定到发起板，首次删除后本次写回永久失效。 |
| 导演项目在重做删除后仍留活动区 | 删除导演节点 → 撤销 → 重做。节点消失，项目没有重新归档。见 `director-red.log`。 | `boardStore.ts:847` 在恢复快照前双向对账项目归档。 |
| 已标注的监看器快捷键没有消费者、长按锚点切换重复执行 | 检索 72 个默认动作与设置分组，发现 10 个 dir* 动作仅在类型/设置存在，没有监看器消费者。锚点切换真实处理器长按会执行两次，见 `anchor-repeat-red.log`。 | `src/modules/studio/h3/H3Station.tsx:639` 接入监看器自身作用域；`src/modules/canvas/VectorDirectSelection.tsx:30` 拦 repeat；`src/core/utils.ts:183` 统一空格键名。 |

未把任意 dialog 判定直接删除。`src/core/hotkeys.ts:37` 检查可见弹层，隐藏/inert/aria-hidden 元素不锁画布；可见设置、元素/矢量编辑、ErrorDialog、PopLayer、右键菜单、报错中心仍让位。`SmartCanvas.tsx:1449` 在真正点击画布非控件时显式交还编辑焦点，并补齐 EdgeBoxSelect 的 blur 监听解绑。

早期 `red.log` 中“移动画布拖动后释放文本焦点”一项误落进了备注 textarea，**不作为根因证据**；改为先断言命中 `.react-flow__pane` 的空白拖动后，任务前基线通过，见 `focus-red.log`。本轮没有确认“矢量面板关闭后残留 dialog”这一最初猜测，三轮真实开关验证通过。

## 删除与历史矩阵

所有入口最终进入 `useBoard.removeElements(nodeIds, edgeIds)`；`removeNode`、React Flow remove 回调、右键多删、键盘和左侧清空均复用它。左侧原有垃圾桶仍是两次确认清空整个画布，保持原有产品语义。

| 场景 | Delete/按钮 | 一次 Ctrl+Z | Ctrl+Y / Ctrl+Shift+Z |
|---|---|---|---|
| 单节点、带参数/结果/历史版本/参考图 | 通过 | 完整恢复，恰好一条记录 | 均通过 |
| 多节点批量删除 | 通过 | 同一步恢复全部 | 均通过 |
| 仅选连线 | 通过 | 恢复连线与端口 | 均通过 |
| 节点及与未删除节点相连的边 | 通过 | 两端、端口、所有相连边恢复 | 均通过 |
| 组内成员 | 通过 | parentId、extent、相对位置与 data 恢复 | 均通过 |
| 删除组（既有语义为解组） | 未选成员保留，转回绝对坐标，成员连线保留 | 恢复组与成员关系 | 均通过 |
| 右键批删、节点工具条删除、左侧两次清空 | 均通过 | 完整恢复；无多余删除记录 | 共享同一事务 |
| 两次快速删除、删除后立刻添加 | 通过 | 各自独立分步 | 通过 |
| 导演节点 | 项目同步归档 | 同步恢复项目 | 重做重新归档 |

Backspace 沿用现有约定：默认不删除画布节点；显式改绑后才生效。改绑/解绑后旧 Delete/Backspace 无隐藏旁路，节点、便签、撤销/重做、清空确认与组模板提示随实际键更新。

历史在本次进程/页面会话中按板保留。persist、被动尺寸测量和 sanitize 不清历史；冷启动仍使用既有中断清洗，**未新增跨重启的撤销历史持久化**。

## 快捷键、面板和输入覆盖

完整 72 条表（动作、默认键、逐项结果）见 [hotkey-inventory.md](hotkey-inventory.md)，机器版见 [hotkey-inventory.json](hotkey-inventory.json)。`charLib/addChat/addLlmText` 为已退役兼容项，保持解绑；`addSceneComposite` 默认未绑定，测试临时改绑后验证，不修改用户默认配置。

真实 App 以 StrictMode 装载，面板循环三轮：设置、资产库、生成记录、助手、矢量重建、元素快速拆件、海报精修、灯箱、搜索、Spotlight、模板、同步、报错中心、ErrorNotice 对话框、PopLayer、右键菜单。每轮验证打开时让位、实际关闭后 Delete/Ctrl+Z 恢复。另测真实图片编辑菜单和 crop/inpaint/mark/gridsplit/outpaint 五种会话。

input、textarea、contenteditable 实测输入、退格、文本撤销、全选、复制、粘贴和删除的文本结果，同时确认画布不变化；点击空白/节点后立即可再添加。Playwright 使用独立无头浏览器，剪贴板只读写测试先写入的字符串。

全部画布动作执行真实浏览器行为或原生产事件函数的独立接线验证，检查单次调用和 repeat 抑制。真实文本 runner 通过隔离 HTTP 验证 Enter/Ctrl+Enter 各只请求一次。导演台实际浏览器验证片段前后、数字 Take、采用、P 焦点、文本作用域及关闭出口；其余播放/逐帧/入出点/J-K-L 使用真实处理器和隔离媒体对象验证。

设置页额外标注的固定操作也已覆盖：Ctrl 点击多选、Alt 拖动复制（原件位置不变）、Space 临时平移/松开恢复、画布 Ctrl+V，以及监看器数字 Take 与 J/K/L。

人工复核方式：在原生 GUI 的支持结构化候选上测试 Shift+V/Shift+A/Shift+H/M、选中锚点 Ctrl+Alt+C；在含真实视频的导演台监看器测试 Space、箭头、I/O、J/K/L、R 与 P。ComfyUI 启动和语音通话只验证接线，未自动启动服务或申请真实麦克风。所有费用相关验证都使用隔离服务/回调，未新增付费生成。

## 异步写回守卫

- 普通任务：删除时 abort 该节点信号；真实 gated runner 的写回范围绑定发起 boardId，订阅首次删除并永久作废该次任务，撤销同 ID 也不能重新认领。finally 解绑订阅，并按原信号结束任务，避免清掉新任务。
- 视频：专用局部 upd、帧上传诊断回调和最终 inputSig 也检查同一写回范围，防止绕过普通 upd。
- 矢量：沿用原 `requireActiveDraft/assertDraftCas/assertHostSnapshot` 与取消信号守卫；删除额外 abort `vectorRebuild:<nodeId>`，恢复快照时把无有效任务的 running 草稿改 canceled，保留候选和源信息。
- 真实 runner＋延迟隔离 HTTP：删除 → 撤销 → 切板 → 迟到响应，旧结果不落到恢复节点或新板；正常切板时结果仅回原发起节点，任务登记回收。视频专用写回边界独立验证；矢量验证真实任务登记中止、已删节点保存拒绝与撤销 canceled。

## 改动文件与范围说明

生产文件：

- `src/core/hotkeys.ts`、`src/core/stores/boardStore.ts`、`src/core/runner.ts`、`src/modules/canvas/SmartCanvas.tsx`：可见阻塞、删除事务、板历史和任务写回。
- `src/modules/canvas/EditSurface.tsx`、`src/modules/canvas/VectorDirectSelection.tsx`：文本键盘优先与重复键保护。
- **范围外最小必要修改**：`src/modules/canvas/NodeShell.tsx`、`NodeEditMenu.tsx` 是已复现扩图隐藏锁的根源，必须修复其菜单实例与退出状态；`nodes/NoteNode.tsx`、`nodes/GroupNode.tsx` 同步实际快捷键提示；`src/core/utils.ts` 修复共用匹配器的 Space；`src/modules/studio/h3/H3Station.tsx` 给设置中已列出的监看器快捷键补真实作用域消费者，复用原按钮命令，不新增独立生成路径。

测试：新增 `scripts/qa/canvas-hotkeys.mjs/.html/.tsx`；配套 `canvas-hotkeys-scopes.mjs` 用于独立执行生产处理器、隔离服务启动/媒体对象，避免测试真的启动服务或生成。范围外的 `scripts/test-hotkeys.mjs` 仅同步删除事务/DOM 边界双，`scripts/test-board-passive-measurement-persistence.mjs` 仅更新源码提取边界名称；保留原业务断言。所有原有未提交改动均保留，尤其 NodeEditMenu、runner 及原本未跟踪的 VectorDirectSelection 没有整文件回退。18 个代码/测试文件及最终 SHA256 见 [changed-files.json](changed-files.json)。

## 命令与结果

| 命令 | 结果 |
|---|---|
| `node scripts/qa/canvas-hotkeys.mjs` | 200/200 通过，页面错误 0；逐项日志 `final-browser.log`，计数见 `results.json`，逐键表 72 条 |
| `node scripts/test-hotkeys.mjs` | 通过；迁移/默认冲突/改绑/解绑/输入阻塞和生产路由断言保留，`hotkeys-unit.log` |
| `node scripts/qa/settings-organization.mjs` | 基线、最终均通过；`baseline-settings.log` / `final-settings.log` |
| `node scripts/test-board-explicit-revision.mjs` | 6/6，`explicit-revision.log` |
| `node scripts/test-board-passive-measurement-persistence.mjs --main` | 8/8，`passive-measurement.log` |
| `node scripts/test-board-empty-video-slot.mjs --out=work/build-cache/canvas-hotkeys/empty-video-final` | 5/5，`empty-video.log`；使用独立 G 盘输出，避免脚本原默认输出文件已存在 |
| `node scripts/test-poster-products.mjs` | 通过，`poster-products.log` |
| `node scripts/test-runner-nested-groups.mjs` | 4/4，`nested-runner.log` |
| `npx tsc --noEmit` | 退出 0；`tsc.log`（只有既有 npm 环境选项警告，无 TS 错误） |
| `npm run build` | 退出 0；实际执行原 package.json 的 `tsc && vite build`，`build.log`；保留既有分包/体积提示 |
| `pnpm build` | **环境未执行成功**：`pnpm` 不在 PATH，PowerShell 报 `The term 'pnpm' is not recognized`；使用上行同一 build 脚本验证，未安装或伪造 pnpm |
| `node scripts/test-agent-routing.mjs` | **基线/最终均失败**：`No loader is configured for ".md" files: .../SKILL.md?raw`；见 `baseline-agent-routing.log` / `final-agent-routing.log`，未改断言/业务以掩盖 |
| `node scripts/test-canvas-task-runner.mjs` | **基线宿主失败**：`TypeError: window.addEventListener is not a function`（proxyCore 初始化）；任务前 runner 源码回放也同样失败，见 `baseline-canvas-runner.log`。新浏览器 QA 已独立覆盖真实 runner 的本次关键写回路径 |

## 未验证

未做原生 GUI、真实付费图/视频生成、真实 ComfyUI 启动、麦克风、真实视频监看播放/逐帧和矢量引擎生成验收。浏览器/生产处理器隔离验证不等于桌面全流程验收。软件保持原运行状态，无桌面启动或重启。

# P12x-W1 拆件框选手感

状态：框选与历史改动完成；指定命令均退出 0，既有 4K 预览切换性能限制见末尾。工作区 `G:/Project/momo-wt/p12x-select`，QA 端口 1441；无模型付费请求、无原生 MOMO 启停、无提交或推送。

## 操作规则

| 操作 | 规则 |
| --- | --- |
| 单击 | 独选最小命中框；空白清空 |
| Shift 点击 | 优先追加光标下最小未选框；全部已选时移出最小框 |
| Ctrl/Cmd 点击或拖动 | 严格切换最小命中框一次；不移动或塌缩集合 |
| Alt 点击 | 沿重叠框循环，沿用原顺序 |
| 带 Shift/Ctrl/Cmd 的位移 | 6 CSS px 内按点击；Shift 超过才追加框选 |
| 普通拖动 | 保留 3 CSS px 阈值，移动全部未锁定选择；只在松手提交 |
| 框选 | 相交命中，排除完全包住选区的框；Shift 保留起始选择 |
| 缩放 | 只调整主选中的本件，未增加多框缩放 |
| 手势中 Esc | 取消临时移动/缩放/框选，恢复起始选择；松手不写回 |
| 空闲 Esc | 沿用清选择/提示等既有行为 |
| 步骤② Ctrl/Cmd+Z | 撤销；Ctrl/Cmd+Shift+Z 或 Ctrl/Cmd+Y 重做，阻止穿透画布 |
| 历史 | 内存最多 50 步；移动、缩放、方向键、合并、删除、添加；500ms 内连续方向键合并 |
| 历史守卫 | 只恢复操作涉及字段/条目；目标状态、结果、OCR/矢量产物变化时跳过并提示；无关件结果原样保留 |
| 删除提示 | 5 秒撤销与快捷键共用同一差量；不得重复恢复 |
| 历史生命周期 | 换图、换画布、换 job、确认清空时清除；忙碌/报价不响应，输入框不接管，其他步骤沿用原行为 |

## 修复前后

- 修复前：Ctrl/Cmd 抖动跨过 3px 会错误进入普通拖动分支，选择被重设，③还会丢失点击。现在修饰键使用命名 6px 常量，Ctrl/Cmd 无论超过多少都在松手只切换一次。
- 修复前：Shift 按下就预置框选，轻微位移触发追加所有相交框。现在超过 6px 才开始橡皮筋，点击支持嵌套逐层加选。
- 修复前：Esc 清选择后手势仍继续提交。现在先发送可取消的手势事件，活动手势只取消临时稿和恢复起始选择。
- 修复前：②只有删除提示撤销。现在保存字段差量与必要的被移除条目，不保存整表快照，不改变 quickElementFingerprint。

## 测试与旧断言

- `red.log`：新增真实鼠标 Ctrl 4px 抖动测试在修复前失败（保留错误选择），证明原脚本的零位移点击遗漏了该问题。
- 首次 Vite 冷启动仅对首次 waitForFunction 放宽到 180s；普通交互仍为原时限。
- 原“Shift 从框内拖动”期望 A/B/D 改为 A/B：D 完全包住选框矩形，按新规则必须排除。
- 原“Shift 点击移出已选内框”改用 Ctrl 严格切换：Shift 在未选外框存在时先添加外框；新增专门嵌套连续点击测试。
- 删除 `scripts/test-parts-selection-baseline.mjs`，已搜索 scripts/package.json，无调用方；不再临时覆盖业务源码。
- 相邻旧回归通过 selection-regressions 驱动生成独立测试副本，端口/缓存/证据与冷启动等待可调整；业务源码从不替换。若行为断言确需更新，须在此逐条记录。

## 验收结果

| 命令/脚本 | 退出码 | 结果 |
| --- | --- | --- |
| test-parts-selection-runtime.mjs | 0 | 30 项，476 个交互帧，P95 5.3ms，最大 10.3ms |
| test-parts-popover-runtime.mjs | 0 | 27 项 |
| test-parts-p9a-runtime.mjs | 0 | 18 项 |
| test-parts-box-lock-runtime.mjs | 0 | 6 项；③解锁数值编辑保持原行为 |
| test-parts-panel-perf-runtime.mjs | 0 | 五个既有 targets 为 true；单次只提交一行、秒级进度不提交父面板/行 |
| test-poster-overlay-runtime.mjs | 0 | 8 项，海报旧路径未改 |
| test-quick-elements-runtime.mjs | 0 | 主体 67 项；自带 P4 文字/矢量、P3 TIF、P6b 识图子回归也均通过 |
| node node_modules/typescript/bin/tsc --noEmit | 0 | 最终源码无类型错误 |
| npm run build -- --configLoader runner --outDir work/build-cache/p12x-select/dist | 0 | 产物在 G 盘；保留现有大 chunk/npm 环境配置警告 |

命令退出码、性能与源码 SHA256 汇总在 [verification.json](verification.json)。所有检查均使用本地桩，不发真实收费模型请求；未操作原生 MOMO、AppData、账户、依赖或 Git 索引。现有行尾保持不变；任务差异相对 a42e4cb2 独立保存在 [task.diff](task.diff)，没有暂存、提交或推送。

本轮框选性能的主线程指标：真实 move/down/move/up 到 React 提交及强制布局的同显示帧工作量，不含 vsync 空闲。面板既有门禁三项 P95：弹窗开合 11.5ms、单行勾选 6.0ms、拖动勾选 7.6ms；全选/反选 9.5ms、Shift 范围选择 6.2ms。初次测量弹窗 P95 17.7ms 的证据也保留在 parts-panel-perf-initial.json，未删掉超标样本；最终测量源码 SHA256 与交付一致。

**重要剩余限制：** 重绘中切换 4K 原图/素材预览 P95 35.2ms，仍超过 16ms。该限制在 [P10c2 历史记录](../p10c2/README.md) 已记为 32.2ms；旧脚本 interactionP95 明确只检查弹窗/单行勾选/拖动勾选三项，并未纳入这条预览路径。本轮没有改变该门槛或宣称所有预览操作均低于 16ms。不能将命令退出 0 等同于这一项也已修复。

### 测试环境修复与诊断保留

- 测试驱动始终生成独立执行副本，不覆盖源码。六项相邻回归使用 MOMO_QA_PORT=1441，构建、Vite 缓存、TEMP/TMP/TMPDIR、下载和测试副本均在当前工作区的 work/build-cache/p12x-select 下。
- 早期 P9a 的下载等待中断和快速拆件首次初始化超时保留原始日志。后续加载诊断确证 Vite 在动态导入时返回 504 Outdated Optimize Dep（含 JSZip）；驱动预先列出所需优化依赖、关闭中途发现并等待初次扫描，业务断言/模型桩均不变。最终完整快速拆件与 P9a 已实际退出 0。
- 首次加载等待只定位到 page.goto 之后的第一个 waitForFunction，保持 reset/交互等待的原时限。诊断时曾有一次性能驱动运行被中止，不计为通过；后续运行完整退出并产出 JSON。
- 开发中发现③解锁后数值编辑被误限制为②，已恢复③原有 patch 路径，并由完整锁框回归验证；②的移动/缩放/数字输入才写入新历史。
- 不新增选择截图；旧回归脚本原有截图仍在隔离缓存内。无可见布局/样式改动。

### 复现

先将 TEMP/TMP/TMPDIR 设为本工作区 work/build-cache/p12x-select，MOMO_QA_PORT=1441，MOMO_QA_NODE_MODULES 与 MOMO_QA_PYTHON 使用任务给定值：

~~~powershell
node scripts/test-parts-selection-runtime.mjs
node scripts/test-parts-selection-regressions.mjs
node node_modules/typescript/bin/tsc --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p12x-select/dist
~~~

驱动逐项保留日志、退出码及实际结果 JSON。检查差异仅触及允许的两个源码文件、两个 selection 测试脚本、删除的危险 baseline 脚本和本证据目录。

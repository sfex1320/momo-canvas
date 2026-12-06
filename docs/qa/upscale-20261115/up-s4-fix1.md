# up-s4-fix1 逐块背景修复返修

工作区 `G:/Project/momo-wt/up-s1`。基于 up-s1 / up-s4 全部未提交改动继续；没有提交、推送、启动或重启用户应用、外部编码服务、媒体模型或 GPU 调用。实际 UI 端口 1564；所有子进程 TEMP / TMP / TMPDIR 显式为本工作区 `work/build-cache/up-s4/tmp`。上轮 README 的黑块保留限制是历史记录，本次已补齐人工逐块选择。

## 本次改变的源文件

| 文件 | 改动及理由 |
| --- | --- |
| `src/core/backgroundFit.ts` | 保留原建议规则；拆分自动保护 / 待确认连通块，面积降序、32项显示上限、小块合并；单色矩形疑似脏块提示；会话锚点以代表点 / 外框 / 面积 / 来源归一化保存，原尺寸保守匹配；未定位的原框锁住原像素；修掉核心按背景场重建并抖动，避免邻块扩张留下黑边和低强度接缝；实际块数统计；4096成员安全上限，超额块保护并报告 |
| `src/core/backgroundRepair.ts` | 序列化块列表、命中编号和无色保护预览蒙版的合同 |
| `src/core/backgroundRepairWorker.ts` | 在 Worker 分块、重定位及编码无色 Alpha 蒙版，颜色 / 纹理由界面主题令牌控制；正式输出不生成无用预览蒙版 |
| `src/core/backgroundRepairRuntime.ts` | 摘要与悬停详情写修掉 / 保留块数、未定位 / 未列出说明；方向1位、径向参数3位小数，兼容缺统计的旧成品 |
| `src/modules/canvas/BackgroundRepairCard.tsx` | 三色半透明着色、斜纹 / 十字 / 圆点与图例；图上和列表均可切换；全部修掉 / 保留；选择后自动更新预览并终止旧请求，取消 / 失败不能提交旧预览；会话保存选择；方向显示 / 提交1位小数，各下拉选项独立图标 |
| `src/modules/canvas/backgroundRepair.css` | 仅卡片作用域的主题令牌、图例、紧凑可滚动列表及焦点样式 |
| `scripts/test-background-fit.mjs` | 新增两黑块误差、保留块零变化、全选、自动块覆盖 / 恢复、预览与原尺定位、失配原框保护、小块合并 / 排序 / 上限、邻块与低强度接缝、极端点阵安全断言 |
| `scripts/test-background-repair-runtime.mjs` | 新统计 / 旧统计摘要兼容、失配提示、小数格式、运行桥与客户端归一化选择透传；其余原位替换 / 撤销 / 所有权守卫保留 |
| `scripts/test-background-repair-ui.mjs` | 真实图上点击两黑块、自动保护切换、批量选择、快速连续点击、取消旧预览、方向提交、三主题 / 窄窗、960→480→960重定位、未定位框保护及原有流程 |
| `scripts/qa/background-repair.tsx` | 保留原海报夹具；新增含文字抗锯齿的精确前景掩码、两脏块与其余背景分别测量 |
| `scripts/run-task-coverage.json` | 无色蒙版编码新增的一个内部 async 入口归属审计；保留 up-s1 / up-s4 原有条目，只调整 Worker计数与本卡片审计说明 |
| `docs/使用说明/背景修复.md` | 使用步骤、图例、批量范围、失配回退、数值格式和细碎块安全上限 |

其余开始时已存在的改动均保留，没有改 Rust、Agent / MCP、其他高清方式或入口。

## 最终验收

| 实际命令 | 结果 | 退出码 / 日志 |
| --- | --- | --- |
| `npx tsc --noEmit` | 通过 | 0；`fix1-tsc-final.log`，仅现有 npm `store-dir` 提示 |
| `node scripts/test-background-fit.mjs` | 13组指标及全部断言通过 | 0；`fix1-fit-final.log`、`fix1-fit/metrics.json` |
| `node scripts/test-background-repair-runtime.mjs` | 21/21通过，主代理独立执行 | 0；`fix1-runtime-final.log`、`fix1-runtime/runtime.json` |
| `node scripts/test-background-repair-ui.mjs` | 7/7通过，真实前端 Worker | 0；`ui/evidence/fix1-full-second.log`、`ui/evidence/result.json` |
| `node --check scripts/test-background-repair-ui.mjs` | 语法通过 | 0；实施子代理执行 |
| `node scripts/test-run-task-coverage.mjs` | 2164异步入口、277标记/账本、38个beginTask、8类重开映射通过 | 0；`fix1-task-coverage.log`、`fix1-task-coverage/` |

核心 / 类型 / 运行桥 / 审计最终检查由主代理执行。UI结果经主代理审查实际测试源码、日志、产物与核心SHA256后复用；主代理独立目视检查三主题、窄窗上下两段、两块已修掉保护预览及最终海报。UI最终受测核心 SHA256 为 `0857A7C1133F15C58775E57DC996991EACB12F3927152F9E8EB88D1BCFECC4B4`，与交付文件一致。

开发期间的新断言首先在旧功能下失败（没有可选块列表 / 没有块数摘要）；边界用例暴露的低强度缺少局部明暗外推也已修正。UI测试曾把卡片内容高度当成可滚动弹窗高度、以及读取 resize 前旧坐标，已改为检查真实弹窗边界及等待定位稳定。异步审计初次发现新增蒙版编码入口未登记，已补审计。以上均已解决，最终没有剩余失败；没有把跳过或缓存命中算作通过。

## 黑块恢复实测

RGB MAE均以0–255级计算；前景按绘制前后差异形成掩码，包含文字抗锯齿，比较所有RGBA通道。

| 验证层 | 左脏块MAE | 右脏块MAE | 其余背景MAE | 文字与主体 |
| --- | ---: | ---: | ---: | --- |
| 480×320 UI正式新图片 | 0.349206 | 0.316017 | 0.400947 | 19309像素，0通道变化；Alpha变化0 |
| 960×640原尺寸、480×320预览锚点 | 0.310464 | 0.335092 | 0.358449 | 77236像素，0通道变化 |
| 320×240纯核心合成海报 | 两块合计0.252119 | — | 0.263549 | 已知前景逐字节不变 |

原尺寸两块定位2/2，`unmatchedChoices=0`。模拟旧外框在原图中不再识别为前景：`unmatchedChoices=1`，旧框0通道变化；去掉回退保护的对照输出在同框有9576通道变化。没有用全层修复代替两块选择。

## 证据

- `ui/evidence/red-poster-after.png`：真实点掉两块后的最终新图片；`red-poster-before.png`为原图。
- `ui/evidence/background-protection-{light,dark,black}.png`：三色及纹理、图例、列表、方向270.0与独立下拉图标。
- `ui/evidence/background-protection-two-repaired.png`：修掉2块 / 保留17块，指定两块为将修复色。
- `ui/evidence/background-protection-narrow.png` / `background-protection-narrow-actions.png`：390×844窄窗口、可滚动到操作区、无横向溢出。
- `ui/evidence/result.json`：全部统计、截图清单、受测核心哈希、命令和退出码；无页面异常、无外网请求。

## 兼容与范围

默认仍保留全部建议块；没有用户选择时沿原有建议、扩缩、羽化和强度路径。旧画布 / 旧成品不迁移，原位替换 / 一步撤销 / posterJob同步仍沿原流程；新增统计为可选字段，旧统计不会编造块数。普通图片仍默认生成有来源连线的新图并入库。Agent / MCP继续未接入。

验证包括真实浏览器 Worker及菜单 / store / 资产 / PSD取层；运行桥的Worker / 原生边界为替身。未运行整套回归、真实用户素材 / GPU / ComfyUI、付费服务或Photoshop / Illustrator回开。方案 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 在本工作区仍缺失，本次以任务brief和现有实现为规格。

## 清理

尝试仅清理本轮 `fix1-fit/backgroundFit.mjs`、`fix1-runtime/background-client.mjs` 与任务临时目录的Node编译缓存；命令在创建进程前被执行策略拒绝，返回 `blocked by policy`。没有清理实际执行，释放0字节，没有换工具或命令绕过。G盘任务缓存与全部证据保留；没有触碰共享node_modules、上轮dist、主仓缓存或用户数据。测试Vite / Chromium已关闭。

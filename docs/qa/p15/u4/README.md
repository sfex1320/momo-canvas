# P15-U4 本地放大可见性验收

本次由 Codex 在 `G:/Project/momo-wt/p15-u4` 直接完成。遵循工作区 AGENTS.md 与任务附带的 P15 通用约定，没有派发其他 Agent、修改 Rust、启动或重启 MOMO，也没有提交或推送。

## 实现与文件

| 文件 | 改动 |
| --- | --- |
| `src/core/runner.ts` | 仅本地放大结果映射：兼容可选 steps、stageTimings、modelInput；生成短摘要及完整报告，保存中文类型所用的判断枚举，重新运行清除旧报告与判断。 |
| `src/core/types.ts` | EnhanceLocalData 增加可选 detectedContentType，兼容旧节点。 |
| `src/modules/canvas/nodes/EnhanceLocalNode.tsx` | 结果下显示单行摘要，悬停 title 展示 reportDetail，保留分辨率与保真角标。旧稿仅有详情时给出悬停入口。 |
| `src/modules/canvas/EditPanels.tsx` | 仅放大部分：自动选项显示最近判断，仍可直接切换；档位 InfoTip、四项参数灰字说明，补齐下拉触发器图标。控件次序和位置保留。 |
| `src/modules/canvas/canvas.css` | 仅新增放大摘要单行样式与档位说明定位，颜色使用主题令牌。 |
| `docs/使用说明/MOMO超清增强-使用说明.md` | 重写当前四档、参数、自动处理、报告入口及限制，删除过时阶段说明。 |
| `scripts/test-enhance-visibility.mjs` | 真实 React 节点、参数面板、Zustand 与 runEnhanceLocal；以离线 invoke 和模型定位桩返回新旧结果，输出截图及汇总 JSON。 |

## 验证结果

| 检查 | 退出码 | 结果与证据 |
| --- | --- | --- |
| 修改前测试（红灯） | 1（预期） | 原始生产代码返回的 report 为 undefined，未满足摘要断言；见 visibility-red.json，含当时源码哈希。 |
| `node scripts/test-enhance-visibility.mjs` | 0 | 10 项检查通过；见 visibility.log、visibility-summary.json。 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p15-u4/dist` | 0 | 包含 tsc 与前端打包，Vite 构建阶段 17.32 秒；见 build.log、build-summary.json。存在 npm 环境配置、动态/静态导入及大包体警告，无构建错误。 |
| `git diff --check -- src scripts docs` | 0 | 已跟踪改动无空白错误。 |

测试覆盖：新字段的实际步骤优先、分步耗时和模型输入；旧 pipeline 提取；自动海报/插画判断及手动切换；去 JPEG 成功、关闭与失败跳过；人脸返回报告；单纯缩放不虚报模型运行；回退说明；重新运行失败清除旧结果；无新增字段的已完成与未运行旧节点；角标保留；三主题、窄窗口和 InfoTip；没有页面异常、控制台错误或外网请求。

## 前后对照（桩值，非性能测量）

| 项目 | 修改前 | 修改后 |
| --- | --- | --- |
| 节点摘要 | 无，report 为 undefined | `去纹理 · 防振铃 · 12.4 秒`，单行 |
| 自动内容类型 | 只有「自动」 | `自动 · 判断为海报`，可直接改选照片等类型 |
| 报告入口 | 详情仅存在数据中 | 图下摘要可悬停，title 与 reportDetail 一致 |
| 新返回报告 | 不读取新增字段 | 6 个实际步骤、3 条分步耗时、3000×1800 模型输入、JPEG 与人脸结果 |
| 旧返回报告 | 无可见摘要 | 从 pipeline 提取步骤与输入；缺失分步计时/去 JPEG 成败时明确未提供，不推定已执行 |
| 重跑失败 | 保留此前的 reportDetail | 清除旧详情与旧判断，不显示过期处理结论 |

上表 12.4 秒、0.24 秒、10.00 秒、0.88 秒和保真 94 均为测试桩返回值，不代表 GPU 实测。

## 截图

- [云白，1440×960](enhance-light.png)
- [深空蓝，1440×960](enhance-dark.png)
- [深邃黑，1440×960](enhance-black.png)
- [760×780 参数浮层](enhance-narrow.png)
- [760×780 结果与底栏](enhance-narrow-result.png)
- [档位说明](enhance-preset-help.png)

已逐张查看三主题和窄窗口图。760px 视口下参数浮层宽 452px，左右边界约 25.52 / 477.52px，内容 scrollWidth/clientWidth 均为 450px；摘要单行且没有横向溢出。布局精确值见 visibility-summary.json。

## 复现与边界

```powershell
$env:TEMP='G:/Project/momo-wt/p15-u4/work/build-cache/p15-u4'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_PORT='1610'
node scripts/test-enhance-visibility.mjs
npm run build -- --configLoader runner --outDir work/build-cache/p15-u4/dist
```

测试服务器使用 1610，忽略 work、docs、src-tauri 的文件监听。Vite 缓存、浏览器临时目录和构建均在本 worktree 的 G 盘 work/build-cache/p15-u4；使用现有依赖，没有安装依赖。Playwright 从既有工具运行时加载，可通过 MOMO_QA_NODE_MODULES 指定已有安装目录。

未运行真实 GPU、真实本地模型、ComfyUI、整套回归或原生桌面 GUI 验收。本次截图是隔离浏览器组件验收，不能充当真实推理效果或原生桌面全流程证明。真实旧引擎无法从返回值确认去 JPEG 成功与否时仍显示「旧引擎未报告执行状态」；新增 Rust 字段由其他任务负责，本次仅验证兼容映射。

工作区原有 AGENTS.md 和 .cargo/config.toml 修改未触碰。docs/qa 属于仓库忽略范围，证据实物保留于本目录；构建产物位于 work/build-cache/p15-u4/dist，不纳入提交。

# P19-uiint2 审查修正

成果区不再常驻自动对准说明；说明移入任务卡默认收起的「详细记录」，原使用说明和自动对准逻辑保持不变。移除成果网格中不再使用的提示样式。截图：[云白](review/review-light.png)、[深空蓝](review/review-dark.png)、[深邃黑](review/review-black.png)、[390px 窄窗口](review/review-narrow.png)。

新增离线浏览器检查先在原界面上以“任务卡默认不显示自动对准说明”失败，调整后通过：说明默认隐藏、展开详细记录后可见、重新收起后隐藏；保留灰色小字、完整宽度检查。实际视口第一次对准后为 `(116, 84, 1)`，重复回执前后动画次数均为 1；真实滚轮缩放后视口在排版完成前后保持 `(-278.49, -232.07, 0.6063)`。证据见 [浏览器汇总](review/summary.json) 和 [红测记录](red/failure.json)。

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| `test-agent-p19-uiint2-review.mjs` | 0 | 说明隐藏/展开、单次自动对准、手动缩放、三主题及窄窗 |
| `test-agent-p19-uiint.mjs` | 0 | 10 组自动对准条件及测量边界 |
| `test-agent-user-status.mjs` | 0 | 68 项 |
| `test-agent-p19-design-ui.mjs` | 0 | 10 组 |
| `test-agent-p19-layout-ui.mjs` | 0 | 排版组件及三主题/窄窗 |
| `test-agent-p18-g2-ui.mjs` | 0 | 旧版定位、三主题/窄窗及一次撤销 |
| `test-agent-p19-uiint-browser.mjs` | 1 | 旧断言仍要求说明默认可见；现已移动到折叠区，等待恢复该文件写权限后同步断言 |
| `npx --no-install tsc --noEmit` | 0 | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-uiint2/dist` | 0 | 通过，保留既有 chunk 提示 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 496 通过、0 失败、181 未覆盖、82 部分覆盖；详见 [汇总](bundle-check/summary.json) |

本次产品改动：`src/modules/agent/AgentRunFeed.tsx`、`src/modules/agent/autonomous.css`；新增测试：`scripts/test-agent-p19-uiint2-review.mjs`。没有修改排版核心、回执、使用说明、Rust 或共享测试策略；未运行整套回归、真实模型或原生 MOMO，未提交或推送。

原测试 `scripts/test-agent-p19-uiint-browser.mjs` 的修改受到操作系统访问拒绝；原目录 `docs/qa/p19/uiint/README.md` 本轮追加章节时也受到访问拒绝。没有更改权限、替换文件或换权限模式绕过。旧测试原断言要求提示在成果区常显，与本次明确要求冲突；新测试增加默认隐藏、详情展开和收起的断言，同时保留灰色小字、单次自动对准及用户手动移动后保留视口的保护。需恢复原文件写权限后将这些断言并回旧测试、在原 README 追加「审查修正」，再重跑旧浏览器测试。PNG 与 JSON 按项目 `.gitignore` 默认忽略，合入时需显式带入。

## 缓存清理

预检确认本轮缓存位于工作区内的 `work/build-cache/p19-uiint2`，拟清理 10 个项目、合计 67,538,163 字节，均在任务目录内且没有链接点；测试脚本引用的默认浏览器目录不列入清理。PowerShell 原生删除在创建进程前被自动审批拒绝，给出原因 `blocked by policy`。未换命令、工具或权限模式绕过；缓存保留，释放空间 0。

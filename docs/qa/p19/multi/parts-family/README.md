# Parts 家族失败审计

原家族实际退出 1：41 通过、25 失败、3 未执行。已按 `summary.json` 的实际日志路径逐项审查全部 25 项及必要的子日志；完整路径、错误、日志 SHA 和分类见 `failure-audit.json`。本次审计没有修改生产代码、测试、断言、驱动或排除登记，没有重跑整个家族，也没有访问工作区外文件。

| 失败类别 | 项数 | 实际原因 |
|---|---:|---|
| 直接缺夹具/历史源码 | 17 | 明确 ENOENT，逐项记录真实缺失路径 |
| 缺夹具的浏览器错误响应 | 2 | perf-real/rendered-cache 的 `/qa/board` 读取缺失 `real-20261106/board.fixture.json`，返回 ENOENT 文本，JSON 解析后等待超时；该路径由真实 harness 路由与当前缺失状态交叉核对 |
| 子套件缺夹具 | 2 | P6b、selection-regressions 的子测试缺 `real-sheet-fWN2EE.png`，随后原套件断言报告子项退出 1 |
| 子套件环境错误 | 1 | P5b 两个浏览器子项创建 Playwright 临时目录时 ENOENT；planar-ui 强制使用主仓临时目录，被 EPERM 拒绝 |
| 子套件同时缺夹具与环境错误 | 1 | P6c 的 quick-elements 子项缺真实海报，planar-ui 强写主仓临时目录被拒绝 |
| 测试入口路径不匹配 | 1 | mask-runtime 将测试页写到本次 `MOMO_QA_CACHE`，却导航旧固定 `work/build-cache/qa/p10b/index.html`；生成文件存在、被请求文件不存在 |
| 共享服务启动超时 | 1 | popover 在原 120 秒期限内未被驱动认定为就绪；本次按原断言/时限做一次单项隔离复验，结果如下 |

mask-runtime、planar-ui、perf-real harness 及共用 Vite helper 均与 HEAD 原文件一致。没有发现这 25 个实际错误是新增导入缺导出或新增符号未注入造成；但缺素材时相应产品断言没有完成，不能据此宣称已全面排除回归。

缺失输入包括 P9b 历史 `partsClean.ts` 快照、拆件作业/画布 JSON、字体清单、P8 四张真实总稿、秋日裁图、重绘素材清单、文字多样本目录和 P16 沙发原图。准确的每项路径和调用点均在 JSON 中；没有建立替代素材或放宽标准。日志中的主仓路径仅作错误字符串记录，审计没有读取或创建该目录。

三个未执行项保持原结果：PDF layers 和 text groups 未启用真实 Rust；text-quality-runtime 的前置 text-color-real 生产者失败。

独立执行比对：assemble 与 fingerprint 的家族最终结果和此前直接执行均退出 0。detect 家族和直接配置 QA runtime 的执行均退出 1，分别先报告不同 P8 文件缺失；并行读取时首个 ENOENT 路径可能不同，17 项打印通过不是整脚本通过。完整直接执行证据仍在 `../stub-fixes-parts/parts-extra/`。

popover 仅隔离重跑一次，使用当前工作区 G 盘临时目录和 2085 端口，保留原 7 秒控件、120 秒导航/共享服务启动及 300 秒叶子时限。共享服务 1607ms 就绪，原 27 项全部通过，实际退出 0；真实三主题和视口截图完成。该段 `src` 摘要前后一致，见 `popover-isolated/command.json`、stdout/stderr 和截图。原家族失败记录没有覆盖。此次证明当前源码上的原业务断言能够通过，不能唯一证明原服务启动超时就是并发导致。

**结论的范围：** 日志中没有已确认的新增产品回归；原家族 `productUnchanged=false`，且多项真实素材缺失，所以不能把本批当成最终同一源码版本的完整家族验收。Claude 应在主仓补齐原夹具、保持源码稳定后补跑未完成范围。此处没有把超时、准备失败或缺夹具算作通过。

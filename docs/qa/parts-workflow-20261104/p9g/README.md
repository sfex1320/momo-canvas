# P9g 两处小修正

已按授权恢复初始化清理 `live=false;preparation.abort();`，接缝校正条件改为 `!replace`。两份生产文件各仅替换一行；AGENTS.md 仅在 P9f 原行追加指定说明，未新增行。接缝脚本新增缺省 operation 与 replace 两项生产调用回归，默认缓存及截图目录更新至 G 盘 p9g。精确替换及文件哈希见 [scope-results.json](scope-results.json)。

改后 **7/8 命令退出 0**。节点提示脚本退出 0、36 项通过；接缝脚本 9/9 通过。唯一未通过的是旧模型修补测试第 21 行：缺省操作的蒙版内像素期望为原始红色 `[255,0,0,255]`，实际按新要求校正为 `[191,34,51,255]`。该文件不在允许修改范围内，保留失败，详情见 [model-repair-failure.json](model-repair-failure.json) 与原始日志。

| 指定命令 | 改前退出码 / 通过数 | 改后退出码 / 通过数 |
|---|---|---|
| `node scripts/test-poster-repair-seam.mjs` | 0 / 7项 | 0 / 9项 |
| `node scripts/test-poster-model-repair.mjs` | 0 / 5完整检查组 | 1 / 0完整检查组（中断） |
| `node scripts/test-node-feedback-ui.mjs` | 1 / 10项（中断） | 0 / 36项 |
| `node scripts/test-poster-p9e-runtime.mjs` | 0 / 24项 | 0 / 24项 |
| `node scripts/qa/poster-manual-flow.mjs` | 0 / 138项 | 0 / 138项 |
| `node scripts/test-poster-overlay-runtime.mjs` | 0 / 8项 | 0 / 8项 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / — | 0 / — |
| `npm run build` | 0 / — | 0 / — |

通过数采用脚本实际检查项或完整检查组，不按 assert 调用次数计数；类型与构建无断言计数。模型修补改后在首组日志前中断，0 组不代表没有执行任何断言。完整机器记录、耗时与日志链接见 [command-comparison.json](command-comparison.json)。

先加测试再改生产：新增缺省 operation 检查在旧实现上确实失败（8 通过 / 1 失败、退出 1），修正后 9/9、退出 0，见 [seam-red-results.json](seam-red-results.json) 与 [seam-results.json](seam-results.json)。新增检查同时验证诊断文字、蒙版外逐字节不变与接缝跳变≤3；replace 保留原始整层候选且无校正诊断，已有 regenerate 回归保留。既有 T6 离线接缝均差 5.5299→0.2415，降低 95.63%；4K 校正 1066.3ms，原性能门槛 <1500ms 通过。

本轮变更仅为上述两个生产文件、接缝测试、AGENTS.md 原行及本目录证据；大图、截图、运行脚本与快照在 `work/build-cache/qa/p9g/`。TEMP/TMP/TMPDIR 固定 G 盘，复用已有依赖，无新增依赖；隔离 Vite 1430 已正常关闭并核对无监听。未委派、未提交或推送、未发送真实模型请求，未自动打开、强杀或重启 MOMO，未改 Rust/Python worker。

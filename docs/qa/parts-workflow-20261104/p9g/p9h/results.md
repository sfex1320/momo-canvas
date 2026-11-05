已完成 P9h 测试期望修正。仅修改 scripts/test-poster-model-repair.mjs 并新增本目录结果与日志。

测试用同一个 #112233 原图、位于 (10,10) 的 6×6 白色蒙版和纯红模型返回图，通过导出的 harmonizeRepairPatch 与 mergeRepairPixels 精确计算期望值。保留蒙版外 [17,34,51,255] 断言，比较蒙版内像素，并增加全图逐字节比较。diagnostic.notice 同时核验请求/实际尺寸提示和「已按边界色调校正」。

| PowerShell 中运行的命令 | 改前退出码 | 改后退出码 | 实际检查结果 |
|---|---:|---:|---|
| node scripts/test-poster-model-repair.mjs | 1 | 0 | 改前旧断言红色与实际 [191,34,51,255] 不符；改后 5 个完整检查组通过 |
| node scripts/test-poster-repair-seam.mjs | 0 | 0 | 改前、改后均 9/9 |
| node scripts/test-poster-pipeline.mjs | 0 | 0 | 改前、改后均通过 |
| node scripts/qa/poster-complete-deliver.mjs --export-only | 0 | 0 | 两轮均导出已有 36–40 五组夹具；使用临时副本及输出目录，不生成新候选 |
| node scripts/qa/poster-products-repair.mjs check | 0 | 0 | 两轮内部均 0/21，21 项失败完全一致：当前生产提示词与实际任务请求不符。脚本不会据此返回非零，不能当作通过 |

最后一项使用 operation=replace，与本次缺省修补接缝校正无关，按要求仅报告，未修改。明细见 before-product-check-results.json 与 after-product-check-results.json。

指定 rg 检索共命中上述 5 个可执行脚本，以及 scripts/run-task-coverage.json 覆盖清单数据；覆盖清单不是脚本，未作为程序执行。原始检索结果见 logs/discovery.log。

TEMP/TMP/TMPDIR 均为 G:/Project/momo智能画布/work/build-cache/tmp；MOMO_QA_NODE_MODULES 已设置为现有依赖目录。历史输入从原 .codex 目录只读复制到 work/build-cache/qa/p9h/fixtures，交付文件仅落在 work/build-cache/qa/p9h，不写回原夹具或旧交付证据。本目录只保存结果和日志。

已设置指定 MOMO_QA_PYTHON。其启动器存在，但 --version 退出 103：绑定的 uv 基础解释器缺失，无法运行。见 logs/python-preflight.log。本轮交付脚本复用已有 effects-refined 输入，未进入 Python 执行路径；未修复环境或切换 Python。

git diff --check 退出 0。相关生产文件、AGENTS.md、Python 文件及其余命中脚本哈希未变，详见 scope-results.json。未修改 Rust，未发真实模型请求，未启动或重启 MOMO，未委派、提交或推送。

完整环境、耗时、日志路径和逐命令对比见 command-comparison.json。大型运行产物与临时副本保留于 work/build-cache/qa/p9h。

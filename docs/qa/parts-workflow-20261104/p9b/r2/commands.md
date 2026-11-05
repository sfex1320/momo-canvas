| 命令 | 改前退出码 / 通过数 | 改后退出码 / 通过数 |
|---|---:|---:|
| `node scripts/test-parts-clean.mjs` | 1 / 9 | 0 / 35 |
| `node scripts/test-quick-elements.mjs` | 0 / 49 | 0 / 49 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 146 | 0 / 146 |
| `node scripts/test-parts-popover-runtime.mjs` | 0 / 27 | 0 / 27 |
| `node scripts/test-node-edit-chroma-runtime.mjs` | 0 / 4 | 0 / 4 |
| `node scripts/test-parts-cross-origin.mjs` | 0 / 17 | 0 / 17 |
| `node scripts/test-parts-assemble.mjs` | 0 / 13 | 0 / 13 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 0 | 0 / 0 |
| `npm run build` | 0 / 0 | 0 / 0 |

通过数按日志“通过：”断言组统计；类型检查和构建为0组，退出码0表示命令通过。改前为本轮起始生产严格版；改后默认测试固定生产，无MOMO_QA_CLEAN_SOURCE旁路。抠底35组=原25组（8纯像素、16真实图、1旧算法红测）+10新增夹具。九条命令都在PowerShell中运行，实际日志、耗时见 [command-comparison.json](command-comparison.json)。

冻结候选的宽断口红测为 `node scripts/test-parts-clean.mjs --replay-candidate --units-only`，退出1，13组通过、4个对抗夹具失败（12条断言错误）；日志 [red-candidate/command.log](red-candidate/command.log)。初次加核心后的全量抠底退出1，32组通过、p01双底色两组失败；日志 [green/command.log](green/command.log)。修正邻件对位后34/34通过；增加整行近底色回归后最终35/35通过。失败日志均保留，不用后续成功覆盖。

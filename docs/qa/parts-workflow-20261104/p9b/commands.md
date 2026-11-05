| 命令 | 改前退出码 / 通过数 | 改后退出码 / 通过数 |
|---|---:|---:|
| `node scripts/test-parts-clean.mjs` | 1 / 16 | 1 / 9 |
| `node scripts/test-quick-elements.mjs` | 0 / 49 | 0 / 49 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 140 | 0 / 146 |
| `node scripts/test-parts-popover-runtime.mjs` | 0 / 26 | 0 / 27 |
| `node scripts/test-parts-cross-origin.mjs` | 0 / 17 | 0 / 17 |
| `node scripts/test-parts-assemble.mjs` | 0 / 13 | 0 / 13 |
| `node scripts/test-parts-detect.mjs` | 0 / 33 | 0 / 33 |
| `node scripts/test-poster-repair-versions.mjs` | 0 / 1 | 0 / 1 |
| `node scripts/test-poster-model-repair.mjs` | 0 / 5 | 0 / 5 |
| `node scripts/test-node-edit-chroma-runtime.mjs` | 0 / 4 | 0 / 4 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 0 | 0 / 0 |
| `npm run build` | 0 / 0 | 0 / 0 |

通过数按日志中的“通过：”断言组计数。类型与构建通过数为 0，退出 0 表示通过。快速拆件运行时包括原有文字/矢量、分层 TIF、识图子套件；不把重复运行累计为新增覆盖。新真值命令改前为实际旧算法，新增纯函数断言改后才存在。旧元素调用方的补充基线单列在 before-callers/。完整输出与耗时见 command-comparison.json。

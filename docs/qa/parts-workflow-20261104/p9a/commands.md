| 命令（node 前缀省略） | 改动前：退出码 / 通过数 | 改动后：退出码 / 通过数 |
|---|---:|---:|
| `test-quick-elements.mjs` | 0 / 47 | 0 / 49 |
| `test-image-size.mjs` | 0 / 7 | 0 / 11 |
| `test-quick-elements-runtime.mjs` | 0 / 151 | 0 / 151 |
| `test-parts-popover-runtime.mjs` | 0 / 26 | 0 / 26 |
| `test-planar-step-runtime.mjs` | 1 / 10 | 0 / 14 |
| `test-parts-export.mjs` | 0 / 34 | 0 / 34 |
| `test-parts-text-vector-runtime.mjs` | 0 / 54 | 0 / 54 |
| `test-parts-cross-origin.mjs` | 0 / 17 | 0 / 17 |
| `test-poster-overlay-runtime.mjs` | 0 / 8 | 0 / 8 |
| `test-codex-generation-confirm.mjs` | 0 / 9 | 0 / 9 |
| `qa/planar-ui.mjs` | 0 / 163 | 0 / 163 |
| `node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / — | 0 / — |
| `npm run build` | 0 / — | 0 / — |

通过数按真实结果 JSON 汇总，包含脚本串行调用的子套件；类型检查和构建不虚构用例数。完整日志链接见 command-comparison.json。

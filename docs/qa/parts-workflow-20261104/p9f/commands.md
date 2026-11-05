每行通过数为脚本记录的检查项/检查组；运行时包含显式启动的子回归，跨命令重复项不去重或汇总。编译与构建只报告退出码。

| 命令 | 改前退出码 | 改前通过数 | 最终退出码 | 最终通过数 |
|---|---:|---:|---:|---:|
| `node scripts/test-parts-text-sheet.mjs` | 0 | 23 | 0 | 31 |
| `node scripts/test-parts-text-sheet-runtime.mjs` | 0 | 26 | 0 | 30 |
| `node scripts/test-parts-text-vector.mjs` | 0 | 12 | 0 | 12 |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 | 92 | 0 | 96 |
| `node scripts/test-parts-text-color.mjs` | 0 | 8 | 0 | 8 |
| `node scripts/test-poster-original-split.mjs` | 0 | 1组 | 0 | 6组 |
| `node scripts/test-poster-repair-seam.mjs` | 1 | 0（脚本未建） | 0 | 7 |
| `node scripts/test-poster-psd.mjs` | 0 | 1组 | 0 | 1组 |
| `node scripts/test-poster-product-psd.mjs` | 0 | 1组 | 0 | 1组 |
| `node scripts/test-poster-overlay-runtime.mjs` | 0 | 8 | 0 | 8 |
| `node scripts/test-quick-elements.mjs` | 0 | 49 | 0 | 49 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 | 195（67＋子回归128） | 0 | 199（67＋子回归132） |
| `node scripts/test-parts-popover-runtime.mjs` | 0 | 27 | 0 | 27 |
| `node scripts/test-parts-assemble.mjs` | 0 | 13 | 0 | 13 |
| `node scripts/test-poster-mask-pipeline.mjs` | 1 | 0 | 1 | 0 |
| `node scripts/test-poster-model-repair.mjs` | 0 | 5组 | 0 | 5组 |
| `node scripts/test-poster-p9e-runtime.mjs` | 0 | 24 | 0 | 24 |
| `node scripts/qa/poster-manual-flow.mjs` | 0 | 138 | 0 | 138 |
| `node scripts/test-node-feedback-ui.mjs` | 1 | 4（提前中断） | 1 | 10（提前中断） |
| `node scripts/qa/canvas-hotkeys.mjs` | 1 | 203 | 0 | 206 |
| `node scripts/test-poster-pipeline.mjs` | 0 | 1组 | 0 | 1组 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 | — | 0 | — |
| `npm run build` | 0 | — | 0 | — |

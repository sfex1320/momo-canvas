| 命令 | 改动前：退出码 / 通过数 | 最终：退出码 / 通过数 | 最终证据 |
|---|---|---|---|
| node scripts/test-parts-detect.mjs | 0 / 20 | 0 / 33 | [日志](after-fixture-metadata/test-parts-detect.log) |
| node scripts/qa/parts-detect.mjs | 0 / 5 | 0 / 16 | [日志](after-fixture-metadata/parts-detect.log) |
| node scripts/test-quick-elements.mjs | 0 / 24 | 0 / 47 | [日志](after/test-quick-elements.log) |
| node scripts/test-quick-elements-runtime.mjs | 0 / 146 | 0 / 151 | [日志](after-request-fix/test-quick-elements-runtime.log) |
| node scripts/test-parts-popover-runtime.mjs | 0 / 26 | 0 / 26 | [日志](after/test-parts-popover-runtime.log) |
| node scripts/test-parts-cross-origin.mjs | 0 / 17 | 0 / 17 | [日志](after-cross-origin.log) |
| node scripts/test-parts-assemble.mjs | 0 / 13 | 0 / 13 | [日志](after/test-parts-assemble.log) |
| node scripts/test-image-size.mjs | 0 / 7 | 0 / 7 | [日志](after/test-image-size.log) |
| node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json | 0 / 检查通过 | 0 / 检查通过 | [日志](after-request-fix/tsc.log) |
| npm run build | 0 / 检查通过 | 0 / 检查通过 | [日志](after-request-fix/build.log) |

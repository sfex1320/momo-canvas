| 命令 | 改动前：退出码 / 通过数 | 改动后：退出码 / 通过数 |
|---|---:|---:|
| `node scripts/test-parts-text-sheet.mjs` | 1 / 0 | 0 / 23 |
| `node scripts/test-parts-text-vector.mjs` | 0 / 12 | 0 / 12 |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 / 54 | 0 / 92 |
| `node scripts/test-quick-elements.mjs` | 0 / 49 | 0 / 49 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 146 | 0 / 184 |
| `node scripts/test-parts-popover-runtime.mjs` | 0 / 27 | 0 / 27 |
| `node scripts/test-parts-export.mjs` | 0 / 34 | 0 / 34 |
| `node scripts/test-parts-assemble.mjs` | 0 / 13 | 0 / 13 |
| `node scripts/test-poster-psd.mjs` | 0 / 1 | 0 / 1 |
| `node scripts/test-poster-product-psd.mjs` | 0 / 1 | 0 / 1 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / — | 0 / — |
| `npm run build` | 0 / — | 0 / — |
| `cargo test --manifest-path src-tauri/Cargo.toml export` | 101 / 0 | 101 / 0 |

原配置 Cargo 在运行测试前因 DLL 被占用退出 101。仅测试进程设置 `TAURI_CONFIG={"bundle":{"resources":[]}}`、跳过打包资源复制后，同一 G 盘 target 的基线为 **0 / 31（忽略 2）**，改动后为 **0 / 32（忽略 2）**。新增中文竖排 PDF 专项另以 `--nocapture` 验证 **0 / 1，未跳过**。未修改 Tauri 配置文件或 Rust 生产代码。

通过数按日志中“通过：”标记统计，含子脚本；Rust 按 test result。类型检查与构建没有用例数。基线新增 sheet 脚本尚不存在，因此退出 1 / 0。

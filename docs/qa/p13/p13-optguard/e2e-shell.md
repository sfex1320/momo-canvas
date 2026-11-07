# P13-W22：真实 e2e 原生 PDF 测试壳

基线树：`2f0fe88e854ed3755b57cf9e203bc6def209b466`。只修改测试脚本和本证据；产品代码与已有断言不变。

旧 `p12-text-real-native.mjs` 抽取了产品 PDF 转换函数，却未声明直接依赖 `pdf-writer`。修复前实际离线构建退出 101，复现 `E0432: unresolved import pdf_writer`（另有 E0433）。旧自定义 ExportResult 和主函数也未跟随产品新增的 warning / 返回元组，改为复用完整壳避免继续漂移。

改动：

- `scripts/p12-text-real-native.mjs`：复用 P13 同源完整导出壳，保留原 IPC 尺寸、开关、离线构建及 pdftotext 边界。
- `scripts/p13-pdf-native.mjs`：共用清单生成器从产品 Cargo.toml 的 dependencies 段读取 `pdf-writer`（当前 `=0.12.1`）；prepare 支持显式缓存目录。
- `scripts/p13-multisample.mjs`：复用同一个清单生成器，删除重复依赖版本表。

已搜索 scripts/ 中所有 Cargo.toml 生成点及 export.rs 引用。`p12-native-pdf.mjs` 和 `test-parts-pdf-layers.mjs` 已复用 P13 壳，无需另改；`test-media-process.mjs` 仅编译 media_process.rs，`test-build-app-dist.mjs` 仅创建包名夹具，均不含 PDF 转换代码。其余引用用于源码摘要或产品构建入口。

构建、Cargo 缓存、临时文件和运行产物均放 `work/build-cache/p13-optguard/e2e-shell/`，离线复用已有工具缓存中的 103 个 crate（约 16.9 MB 归档及索引），未下载或更改全局缓存。首次目录源预检因工具缓存缺少 checksum 而未进入编译；改用工作区本地归档和索引后复现上述 E0432。

## 命令与退出码

统一缓存前缀为 `work/build-cache/p13-optguard/e2e-shell`（下文记为 QA）。TEMP/TMP/TMPDIR、CARGO_HOME 及 target 均显式指向该目录。Cargo 全部使用 `--offline`；pdftotext 使用 `C:/Program Files/Git/mingw64/bin/pdftotext.exe`。浏览器端口为 `MOMO_QA_PORT=1492`，MOMO_QA_CACHE/MOMO_QA_OUT 也指向 QA 子目录，MOMO_QA_NODE_MODULES 使用任务给定路径。

| 命令 | 退出码 | 实测结果 |
| --- | --- | --- |
| 修复前 `node QA/native-check.mjs before` | Node 1 / Cargo 101 | 复现 E0432 / E0433；日志 `QA/before-build.log` |
| `node --check scripts/p12-text-real-native.mjs`（另两个修改脚本同样检查） | 各 0 | 三个模块语法通过 |
| `node scripts/p12-text-real-e2e.mjs --dry-run` | 0 | single / merged / mixed / text-only 全部 simulated，无失败、浏览器错误或阻断请求；dryRunHarnessPassed=true |
| `node QA/native-check.mjs after` | Node 0 / Cargo 0 | 调用真实 nativePdfRunner，离线编译、生成 2518 字节带 OCG 的 PDF、pdftotext 读取完成；日志 `QA/after-build.log` |
| `cargo test --offline --manifest-path native/Cargo.toml --target-dir QA/native-run/native-pdf/target --lib export_parts_pdf_`（cwd=`QA/native-run/native-pdf`） | 0 | 18 passed，0 failed，2 个原有样例生成测试 ignored，15 个不相关测试 filtered out；日志 `QA/pdf-unit.log` |
| `node --input-type=module`（内联清单、换行及文字 PDF 冒烟） | 0 | 两个完整清单的所有依赖/版本与修复前一致；仅 pdf-writer 声明改由产品读取；完整 export.rs 未被替换；实际文字 PDF 12956 字节，pdftotext 返回 PDF E2E |
| `node --input-type=module`（给定基线与结果复核） | 0 | 产品 Cargo.toml/Cargo.lock/export.rs、AGENTS、worker.py、原 e2e/浏览器脚本及旧 PDF 测试断言均与基线一致 |

原生构建的实际 Cargo 参数为 `cargo build --offline --manifest-path QA/native-run/native-pdf/native/Cargo.toml --target-dir QA/native-run/native-pdf/target`。修改脚本原有换行类型保持：p12-text-real-native 为 LF，另两个为 CRLF。

运行汇总与源文件 SHA-256 在 `QA/summary.json`；详细 dry-run 报告在 `QA/dry-run/report.json`；原生 PDF、清单及文字抽取结果保留在 QA 缓存，没有放进证据目录。

## 验证边界

原 dry-run 明确跳过 Rust / pdftotext，`acceptancePassed=false`，因此另外实际编译并调用原生壳；没有把模拟 PDF 算作真实通过。两个 ignored 是既有的样例清单驱动入口，本轮没有作为通过项计数。真实 Python OCR/LaMa 未运行（沙箱无 Python，按任务交由主仓侧执行）；未发付费模型请求，未启动/重启 MOMO，未提交或推送。当前已执行检查无未解决失败。


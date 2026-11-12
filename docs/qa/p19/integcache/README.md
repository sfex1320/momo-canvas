# P19 integcache：回归结果缓存容量修复

基线：`6c14c6539d9aecb8a0726b50515a3d5d2011093d`（snap15）。仅修改回归驱动、其新增测试及本目录证据；无产品或界面改动，未修改策略/排除登记、Rust、依赖，未提交或推送。

## 改动

- `scripts/run-p13-integ.mjs`：持久化的 `cacheDecision` 保留原有 `hit/reasons`。每个带 `files` 的分项保存 `counts`（按原始 change 类型计数）、`fileCount`、前 20 条 `{path,change}` 及 `truncated`；无文件列表的分项保持原样。恰好 20 条或空列表不标记截断，重复保存保留原始总数。
- 读取旧完整格式时立即精简说明，新执行的结果也立即精简，避免旧记录命中后又把完整清单带入缩进的 summary。
- `runtimeDependencies.files` 的完整数组按 SHA-256 存入顶层 `dependencyFiles`，各记录用 `filesRef` 引用。三个读取入口统一还原完整数组，校验共享内容哈希；引用缺失或损坏时沿用原有保守回退。其它依赖字段、指纹组成和命中判断保持原样。
- `fingerprintEvidence` 原本已按分项哈希共享，本次仍完整保留所有记录引用的证据，继续沿用原有未引用项裁剪。其路径/值用于逐文件解释，不能截断。
- 只有结果缓存写紧凑 JSON；summary、带时间的运行报告仍缩进。写入前逐项计数 JSON 字符（含转义及孤立代理项），默认安全上限为 **200,000,000 字符**；超限或序列化 `RangeError` 会给出中文错误，保留旧文件，继续回归并正常输出 summary。`summary.cacheWriteError` 记录错误，后续成功写入即清除；不把真实文件系统错误当作容量问题吞掉。仍使用同一个串行、原子写盘队列及原有 Windows 文件占用重试。
- `scripts/test-p19-integ-cache-size.mjs`：短合成项目覆盖以上行为；只有显式传 `--large-cache=...` 才读取大型副本。新测试接受驱动提供的合法端口，不固定 worker 端口段。

`--explain-cache` 一直通过本次实时重算的指纹及完整分项证据解释，不读取持久化的 `cacheDecision`，本次未改变这条路径。默认 CLI 仍是每分项前 10 条、总数和省略数；`--explain-cache --verbose` 仍列全部变化。没有改变测试选择、指纹计算、并发和端口逻辑。

## 真实副本实测

输入为本工作区只读副本 `work/build-cache/p19-integcache/results-534mb.json`，从未拷回主仓，也未写入此文件。

| 项目 | 原缓存 | 精简后 |
| --- | ---: | ---: |
| 文件大小（字节） | 533,714,700 | 119,890,713 |
| `cacheDecision` 合计（JSON 字符） | 217,299,262 | 864,336 |
| 测试记录 | 802 | 802 |
| `fingerprintEvidence` 项数 | 899 | 899 |
| `fingerprintEvidence`（JSON 字符） | 63,350,549 | 63,350,549 |

文件减少 **77.5366%**，精简后的实际 JSON 长度为 **119,669,799 字符**，低于安全上限。781 条记录含运行依赖，完整文件数组有 680 种不同内容，共享表占 38,775,206 个 JSON 字符。原始 `runtimeDependencies` 总计 64,313,078 字符（包含其它元数据）；完整文件数组本身去重后为 38,728,965 字符。没有丢弃判断命中所需的任何依赖。

转换后重读，802 条记录的完整依赖、指纹和分项指纹逐项无损还原。用同一个 plan 对原副本和新缓存执行 `explainCache`，**808 项**的命中、理由和完整文件变化一致。另从 `git show 6c14c653:scripts/run-p13-integ.mjs` 载入旧判定代码，只调整其模块位置和 `import.meta.url`，让两版使用相同的当前驱动摘要与环境：808 项判断、理由及 **4,031,875 条文件变化**也完全一致。此处两边均为 0 命中/808 未命中：驱动文件变化、旧日志/夹具路径差异会使复制缓存冷跑；这不代表真实主仓暖缓存验证。短合成测试另验证了旧格式两项命中、写回新格式后仍两项命中，以及改一个源码后两项均正确失效。

大副本转换与新旧格式比较耗时 68,308ms。详细数据见 [large-cache-results.json](large-cache-results.json)、[baseline-explain-results.json](baseline-explain-results.json)、[size-breakdown.json](size-breakdown.json)。大型转换产物位于 G 盘任务临时目录，不计入本目录。收尾时尝试只清理本轮生成的目录，保留原始只读副本；命令启动前被执行策略以 `blocked by policy` 拒绝，因此没有执行删除，也没有更换命令、工具或权限绕过。生成的转换副本、构建产物和测试临时目录仍保留在 `work/build-cache/p19-integcache/`，需要宿主后续清理；不要删除原始 `results-534mb.json`。见 [cleanup.json](cleanup.json)。

可复现命令（先按任务约定设置 `TEMP/TMP/TMPDIR`、`MOMO_QA_CACHE/MOMO_QA_EVIDENCE` 及端口环境变量）：

```powershell
node --max-old-space-size=12288 scripts/test-p19-integ-cache-size.mjs --large-cache=work/build-cache/p19-integcache/results-534mb.json
```

## 验收与范围

检查结果汇总到 [verification.json](verification.json)。所有测试证据先写各自 `MOMO_QA_EVIDENCE`，仅把摘要和关键日志复制到本目录，不写其它 `docs/qa` 子目录。QA 运行使用 2720–2739，所有新建缓存、临时文件与构建产物均在 G 盘本任务目录。

| 检查 | 退出码 / 结果 |
| --- | --- |
| `test-p19-integ-cache-size.mjs` | 0，含超限恢复场景 |
| 大副本转换及同一 plan 比较 | 0，802 条记录/808 项判断无损 |
| snap15 旧驱动解释对照 | 0，完整文件差异一致 |
| `test-p14-integ-runner.mjs` | 0 |
| `test-p13-integ-driver.mjs` | 0 |
| `test-p16-integ-runner.mjs` | 0 |
| `test-p16-integ-output.mjs` | 0，实际 80,000 个文件压力测试 |
| `test-p18-integ-deps.mjs` | 0，完整执行 8 个采集入口/8 个边界，不是仅 `--probe-only` |
| `test-p18-integ-outside.mjs` | 0 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0；566 passed、0 failed、182 unsupported、90 partial，605,381ms |
| `npx tsc --noEmit` | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-integcache/dist` | 0 |
| `git diff --check` | 0 |

静态预检只保证其能检查到的打包入口，182 项 unsupported 和 90 项 partial 的具体限制保存在 [bundle-check-summary.json](bundle-check-summary.json)，不能视作相应业务测试通过。构建有现有大 chunk 提示，npm 提示继承环境中的 `store-dir` 配置，均未造成非零退出，未调整配置压掉提示。

新增断言没有降低现有标准：123 条变化必须精确保留 20 条并校验四种 change 的完整计数；20/0 条边界不得误标截断；共享引用必须无损且坏引用不得冒充精确依赖；容量按实际转义字符验证等于上限可写、少一个字符拒绝；超限时旧文件字节不变、summary 仍保留真实通过结果；从超限恢复时不得残留错误。旧实现先在“123 条未截为 20 条”失败（退出 1），补充恢复场景又先在“旧错误未清除”失败（退出 1），随后修复并通过。

按任务要求未运行整套业务回归，未执行真实 GPU、ComfyUI、OCR/Python、网络或付费模型测试，未启动或重启 MOMO。无需调整 `p13-integ-policy.mjs` 或 `p18-integ-outside.json`。主仓整合后需要按原有发布门禁执行一次整套回归；驱动文件本来参与所有指纹，因此这次合并后首次冷跑属于既有规则。

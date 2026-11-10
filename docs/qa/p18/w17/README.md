# P18-W17 统一回归驱动

基线树 `c741ae934b812920fcd7e2f186d7f67d31022969`。本人完成，未调用其他 Agent/外部编码服务，未提交或推送。产品与原生界面无变化；本轮改动仅涉及测试驱动、测试基础设施、证据路径和文档。

默认发现 **660 个文件**（645 个 scripts 测试、15 个 src TS 测试），逐项排除 4 个 scripts 测试，并单列旧真实 OCR 入口；完整计划 **658 项逻辑测试 / 717 个执行项**，其中新收录 474 项。前置生产者、native 变体及原有分片继续保留。当前 JSON 有 5 条真实环境排除、15 条预期失败登记；清单和原因见 [list.json](list.json)。

改动文件见 [changed-files.md](changed-files.md)。主要是 run-p13-integ、p13-integ-policy、新 discovery/JSON/build helper、bundle-check，以及旧测试/辅助脚本的输出与 Vite 采集入口。未放宽业务断言；只补两处 Agent 边界桩缺失导出、还原一个历史夹具输入路径。旧真实环境聚合入口继续明确排除；普通聚合入口完整收录并独占共享资源，构建复用驱动本轮产物。AGENTS 修改建议仅在 [agents-draft.md](agents-draft.md)。

## 验证

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| --list / --estimate / --estimate --quick | 0 / 0 / 0 | 全收录审计无漏项；预估随新规模变化，快档静态预算不再固定 180 秒 |
| board 冷跑 / 热跑 | 0 / 0 | 6/6；热跑命中 5 项，性能项按策略重跑；5.77s → 4.77s |
| onboarding | 0 | 3/3，独立来源与证据目录；[三主题及窄窗口截图](onboarding/) |
| core（src TS） | 0 | 15/15；命令实际包含 --experimental-strip-types 和既有解析钩子 |
| 驱动相关合成自测 | 0 | P13 / P14 / P16 / W17；覆盖筛选、调度、缓存、分片、TS、分类、恢复提示、生产构建失败与生产者接力 |
| 统一生产构建 + Worker/W4 三项 | 0 | Vite 构建一次 49.52s，两个正式 Worker 和 W4 包体/报告一致性均通过 |
| 预期失败分类定向复核 | 0 | 1 passed + 6 expected-failure，六项真实退出码仍为 1；不当作通过 |
| tsc --noEmit | 0 | 使用已安装的 node_modules/typescript/bin/tsc；产品源码后续未变 |
| 最终脚本语法 / diff --check | 0 / 0 | 135 个修改/新增 mjs 逐项检查；AGENTS 与产品源码未改 |

W17 自测另外用同一 MOMO_QA_CACHE 连续执行两次，均退出 0（repeat-green-1/2.log）；每轮合成工作区独立，避免旧用例和构建计数污染后续冷跑。

原始日志和精简执行记录见 [reports/](reports/) 与 [summary.json](summary.json)。完整回归、真实 Python/OCR/SAM、真实 ComfyUI/显卡、MOMO 原生程序和收费模型均未运行。

## 完整静态预检及后续复核

完整 `--bundle-check` **只运行一次**，覆盖 657 个唯一入口（native 变体不重复链接），534.40s：**473 passed / 28 failed / 156 unsupported / 27 partial，退出 1**。保留 [首轮完整报告](bundle-full.json) 和 [原始控制台](bundle-check.log)。

首轮暴露的 28 项逐项处理后，仅定向复核这些入口：**8 passed / 0 failed / 20 unsupported，退出 0**，见 [定向报告](bundle-focused.json)。状态型桩在初始化后补字段、运行时创建的入口不能完整静态还原时，现明确报未覆盖，避免拿旧桩虚报缺导出；新增自测也确认 TS 缺导出仍会失败，原测试本体不执行。两处真正缺少边界导出的桩已补齐。没有把 unsupported 算成通过，也没有把两次不同范围拼成“最终整套通过”。合并后仍由主仓验证完整结果。

W16b 的 canvas-job-recovery 在当前基线已通过；驱动实际提示“预期失败已通过，请清除登记”，随后已清除此项，日志留在 beforeRegistration 报告。另定向发现两个历史夹具缺失，以及 content-persistence 的字段保护契约冲突，均保留原断言和非零码并登记；其余 W16a 最终结论尚未提供，待主仓补齐。

## 使用与交接

命令和 JSON 结构见 [scripts/qa/README.md](../../../../scripts/qa/README.md)。`--family=board|agent|canvas|onboarding|core|…` 可与 `--outside-only` 组合；筛选不追加其他家族冒烟。缓存固定在 G 盘，证据每次独立写 MOMO_QA_EVIDENCE；Vite 统一采集 moduleGraph，端口仅用 1970–1999，保留段在计划阶段拒绝。旧历史输入和生产者共享目录保持读取契约。

需要 Claude 在主仓补做：完整回归及合并后的完整静态预检、5 项明确排除的真实环境检查、缺失历史夹具与待定契约复核，以及 W16a 最终预期失败清单。15 条登记可逐项补充或清除，缺省为空也可运行。

本轮证据已复制及核验；递归清理在进程启动前被自动审批审查拦截，返回 blocked by policy，未执行删除。临时目录 work/build-cache/p18-w17/ 保留，释放空间 0；详细数量见 [cleanup.json](cleanup.json)，交由主仓后续处理。

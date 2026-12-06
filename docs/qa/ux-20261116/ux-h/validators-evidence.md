# ux-h 校验器独立验证记录

全部在本工作区执行；TEMP/TMP/TMPDIR 均指向 `work/build-cache/ux-h/tmp`。未读 AppData、未调用真实模型、未执行 Skill Python 脚本。

| 命令 | 退出码 | 观察结果 |
| --- | --- | --- |
| `node --experimental-strip-types scripts/test-ux-h-validators.mjs` | 0 | 七个校验器的正反例、官方 ref-en 完整正例、开关/必需声明/未知名称、围栏、具体行定位、事实时间线对白及说话人对照、可独立提取纯函数通过 |
| `node --experimental-strip-types src/core/studio/h3Bilingual.test.ts` | 0 | 双语解析、配对、对白和规格一致性断言通过，末行「全部通过」 |
| `node --experimental-strip-types scripts/qa/h3Authoring.test.ts` | 0 | H3 写作合同 13 项通过 |
| `node scripts/test-agent-director-bridge.mjs` | 0 | 真实绑定模块幂等、资产归属、单镜返工、旧 Take 保留等隔离宿主检查通过 |
| `node scripts/test-director-p1-timeline.mjs` | 0 | 38 项通过、0 项失败；真实时间线/渲染模块，模型/原生边界隔离 |

时间线测试首次退出 1：新的 h3Validation 动态导入使旧宿主桩覆盖不足，间接导入 .md 失败。已只补齐 Skill 编译 API、路由 API 与参考校验边界桩，38 个原断言全部保留，再次运行 exit 0。

新校验测试先运行 RED（模块尚未实现，exit 1）；后续对白所在小节、说话人与事实时间线匹配、行号定位及纯函数独立调用均先添加反例观察失败后修正。

来源：测试夹具 `scripts/qa/fixtures/ux-h-validators/ref-en.txt` 是只读副本中的 h3-prompt-writing 原文，测试直接抽取其中完整 Ref2VA 正例。该官方通用正例没有项目包要求的完整时间区间，正例检查仅关闭 h3-timeline，其余六项通过。

规则边界：复用 `isOfficialH3Prompt`（提取为纯模块，原函数判断不变）、`validateZhAgainstEn` 与 `validateMediaPrompt`；官方 H3 完整六段稿不套用摘要 600 字上限。Subject 定义仅取定义小节每行起始的 `<Subject N>`，允许 Audio 定义引用既有 Subject；Python 参考脚本对所有出现进行重复计数会误拒官方正例，故此处按实际定义语义处理。

不包含项目目录、manifest schema、资产物理文件/哈希、资产册、汇总稿、跨段首尾状态一致性的整包校验；也不证明真实模型遵守提示词或实际视频质量。


## 最终基础模式兼容修复

新增 `promptMode`（缺省 r2v，旧调用保持 Ref2VA）。t2v/i2v/fl2v/l2v 使用同源 `isOfficialH3BasePrompt` 判定三段结构，时间线与对白定位到 `integrated_multimodal_description`；中文对白继续复用 `validateZhAgainstEn`，只将其六段结构缺项检查替换为同源 Base 三段判定。Base 图片数量包含具名首尾帧，Ref2VA 仍按普通 Picture 参考计数。

先添加有效 T2VA/I2VA 夹具观察纯校验测试 exit 1（原先误报六段结构、缺时间线、对白小节、中文六段缺项），修复后：

- `node --experimental-strip-types scripts/test-ux-h-validators.mjs`：exit 0（新增 Base 正例、错误终点、改对白、私有前言反例；既有全部 Ref2VA 断言保留）。
- `node scripts/test-ux-h-validation-adapter.mjs`：exit 0，8 组通过（保留原 7 组 Ref2VA/槽位/配方检查，新增实际 T2VA 与 I2VA 首帧模式）。结果见 `validation-adapter/result.json`。

本修复只改 `validators/index.ts`、`h3Validation.ts` 及对应两份测试。未再跑全量回归，最终 TSC/build 交由 root 统一执行。

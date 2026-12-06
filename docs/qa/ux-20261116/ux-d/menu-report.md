# 高清菜单与手动收录子任务

## 改动

- `src/modules/canvas/NodeEditMenu.tsx`：五项固定为本地放大 / VOSR 超分 / 模型重绘 / 本地去噪 / 背景修复；按「放大」「清理」分组。五项各用不同图标，说明统一为「做什么，结果去哪」。模型重绘卡片名称不再带付费括号，计费仍写说明。VOSR 快捷创建的 toast、错误提示统一新名称。
- `src/ui/icons.tsx`：新增手绘 `IcSuperResolution`（像素网格与星芒），VOSR 不再复用本地放大的图标。
- `src/core/types.ts`：只改 `ENHANCE_ENGINES` 中 VOSR / model 的显示名与 VOSR 图标键；不改 engine 值和签名。
- `src/modules/canvas/EditPanels.tsx`：方式下拉接入新图标，下架提示指向当前名称。
- `src/modules/canvas/nodes/EnhanceLocalNode.tsx`：当前由代码生成的 VOSR 角标名称统一；已有成品的 report、reportDetail 和资产 model 不迁移。
- `src/core/comfyVosr2.ts`：内置模板的显示名称统一，ID / 工作流 / 运行参数不变。
- `src/core/agentRuntime/derivedCapabilities/enhanceLocal.ts`、`capabilityCoverage.ts`：同步菜单动作键，登记手动收录不属于派生运行。这两处是菜单改名和新增入口必要的覆盖守卫接线，未改变执行能力。
- 菜单手动收录调用根协调方实现的 `saveNodeImageToAssets(id)`。一般图片在「编辑 → 更多工具 → 存入资产库」；智能合成、SVG 矢量、导演台图片封面等只开放该项，不开放通用位图编辑。读取主图时传完整 nodes / edges，遵守智能合成的成品新鲜度检查。
- 说明更新：`docs/使用说明/MOMO超清增强-使用说明.md`、`背景修复.md`。
- 测试更新：`test-enhance-model`、`test-enhance-engines`、`test-background-repair-ui`、`test-enhance-batch-ui` 的新名称/UI行为；`test-g26-edit-ui`、`test-image-caption-ui` 拒绝执行替身补齐新导出；新增 `test-enhance-menu-names.mjs`。配字测试另加启动失败诊断，未放宽业务门槛。

## 五项功能核查（生产代码 + 实际替身 UI 流程）

| 入口 | 创建或打开 | 初始方式与目标 | 是否自动执行 | 禁用/限制及提示时机 | 结果 |
| --- | --- | --- | --- | --- | --- |
| 本地放大 | 新建并连线 enhanceLocal | 默认 local，原有默认目标 | 否 | 浏览器可以建节点；执行时说明需要桌面版 | 与方案一致；新节点方式可改 |
| VOSR 超分 | 新建并连线同一种 enhanceLocal | vosr；原图长边 4×，精确映射档位或自定义 | 否 | 源图解码失败或正在创建时禁用；点击只检查原图与尺寸，创建提示说明 ComfyUI/插件/权重；方式面板显示准备状态，增强前再次检查 | 与方案一致；缺 ComfyUI 仍允许先创建，未自动调用服务；新节点方式可改 |
| 模型重绘 | 先打开倍率/侧重卡，再新建并连线 enhanceLocal | model；2×/4×精确尺寸，保留侧重 | 否 | 读取不到尺寸时创建按钮禁用；节点增强时沿用预算闸和计费说明 | 与方案一致；零付费自动执行；新节点方式可改 |
| 本地去噪 | 打开 NAFNet 强度卡，手动执行后创建原尺寸新图片 | 不属于放大方式 | 否 | 浏览器菜单禁用，原因是仅桌面版；透明图限制在卡片说明且运行时校验，不靠猜测图像URL提前禁用 | 清理工具，独立于放大节点 |
| 背景修复 | 打开本地 Worker 背景卡，预览后创建新图片或替换普通位图图层 | 不属于放大方式 | 否 | 无有效图时禁用；桌面和浏览器均可；原位替换保留原有成员资格约束 | 清理工具，独立于放大节点 |

没有发现需改变产品执行行为的新矛盾。SeedVR2 图片方式继续下架，历史节点仍显示旧成品和已下架说明，视频入口保持原行为。VOSR 2.0 是实现版本/历史资产标签，当前入口名称为「VOSR 超分」；用户指定的拉丁品牌名保留，其他四项均为四汉字。

## 手动入口位置限制

普通 image 已有右键「保存到资产库」。现有 imageGen / enhance / Comfy 的「保存」是各节点专属直接保存本地按钮，没有公共保存下拉；SmartCanvas 右键仅给普通媒体类型提供收录。按本任务禁止修改 SmartCanvas / NodeShell 的约束，在已有编辑菜单补齐通用手动入口，未改工具条结构。若后续必须统一为所有节点的右键或「保存」下拉位置，需主协调方修改被本任务禁止的接线文件；本轮交付位置已在使用说明明确。

## 验证

所有 TEMP/TMP/TMPDIR 和 MOMO_QA_CACHE / MOMO_QA_EVIDENCE 均显式指向本 worktree 的 `work/build-cache/ux-d/` 子目录；没有真实模型、真实付费请求或真实 ComfyUI/GPU 请求。以下浏览器均为后台 headless，没有进入电脑控制。

| 命令 | 最终结果与退出码 | 证据 |
| --- | --- | --- |
| `node scripts/test-enhance-menu-names.mjs` | 0；先在旧代码观察预期失败，再实施后通过 | 新测试断言指定名称/顺序、四字规则例外、五独立图标、分组及显示清单 |
| `node scripts/test-enhance-engines.mjs --no-listen`（1762） | 0；45 项，自动接续 model 28 项，全部通过 | `menu-engines-final.log`；`menu-engines-final/evidence/{engines-summary,model-summary}.json` |
| `node scripts/test-enhance-model.mjs --no-listen` | 0；28 项 | `menu-model.log`；最终完整命令也重复覆盖并刷新截图 |
| `node scripts/test-enhance-visibility.mjs --no-listen`（1763） | 0；10 项 | `menu-visibility.log` |
| `node scripts/test-enhance-vosr.mjs`（1764，纯路由替身） | 0；9 项 | `menu-vosr.log`；`menu-vosr/evidence/vosr-summary.json` |
| `node scripts/test-background-repair-ui.mjs`（1760） | 0；7 项，真实浏览器 Worker | `menu-background.log`；`menu-background/evidence/result.json` |
| `node scripts/test-enhance-batch-ui.mjs`（1760） | 0 | `menu-enhance-batch-ui.log` |
| `node scripts/test-g26-edit-ui.mjs`（1760） | 0；6 项 | `menu-g26-edit-ui.log`；对应 evidence/results.json |
| `node scripts/test-image-caption-ui.mjs`（1760） | 0；15 项 | `menu-image-caption-ui.log`；对应 evidence/results.json |
| `node scripts/test-agent-capability-coverage.mjs` | 0；16 可运行种类、22 编辑动作 | 控制台 PASS |
| `node scripts/test-agent-task-display-title.mjs` | 0 | 控制台 PASS |

初轮失败及处理：新菜单静态测试在旧代码按预期失败；新增手动UI用例首次选中测试夹具里隐藏的同名编辑按钮，改为固定源菜单容器选择器后 7 类节点全部通过；新 VOSR 角标/标题/方式同名使旧截图用例的全页文字选择器变为三重匹配，收紧到角标后定向通过，随后最终完整 engines 45 + model 28 也全部退出 0。配字UI首轮冷启动等待 window.captionUi 超时，0业务用例、0页面异常，增加启动诊断后在同一缓存和端口复跑15项通过，未更改生产代码或门槛。

`npx tsc --noEmit` 由根协调方统一执行，避免与其正在写入的资产代码争用或记录中间状态。

## 截图

最终最新：`menu-engines-final/evidence/quality-menu-{light,dark,black,narrow}.png`、`model-engines-{light,dark,black,narrow}.png`。同时保留参数、结果和 VOSR/皮肤质感相关截图。已实际查看 light/black 菜单与 dark 下拉，布局和主题令牌正常；三主题与760px窄窗无横向溢出的程序检查已通过。资产库成组切图截图由根协调方完成。

未提交、未推送，未修改 SmartCanvas / GenConfigPanel / Workspace / NodeShell 工具条结构；没有启动或重启用户应用。

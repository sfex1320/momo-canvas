# G26-ui 验收记录

工作区：`G:/Project/momo-wt/g26-ui`；基线：`591dd01918ecd8eae2c5b47e478f11ee9ea8108d`。仅修改界面、样式、使用说明和界面测试，未改核心层、Rust、依赖、全局设置及排除登记。未提交或推送，未启动/重启 MOMO，未读写用户 AppData，无真实模型请求。

## 实现与文件

| 范围 | 文件 | 行为 |
| --- | --- | --- |
| 参数浮层 | `src/modules/canvas/GenConfigPanel.tsx`、`src/ui/GptImage26Controls.tsx`、`src/ui/gptImage26Controls.css` | 依照既有能力函数显示输出、GIF 帧数/时长/总时长、复杂度及说明；GIF/SVG 禁用透明，SVG 单路单张；不支持的型号隐藏控件、保留数据并提示不发送 |
| 结果与预览 | `src/ui/Thumb.tsx`、`src/ui/imageMedia.tsx`、`src/ui/imageMedia.css`、`src/ui/ZoomPanImage.tsx`、`src/modules/assets/AssetLibrary.tsx` | GIF 静态首帧与单实例悬停播放，按真实 GIF 内容数帧；SVG 角标与矢量说明，始终通过 img 显示；资产 MIME 识别和下载名修正 |
| 编辑与设置 | `src/modules/canvas/NodeEditMenu.tsx`、`src/modules/canvas/nodeEditMarkup.css`、`src/modules/settings/ModelCatalogTools.tsx`、`src/ui/ModelPicker.tsx` | 标注引导入口、画笔说明、不支持时提示后回退自动；型号维护说明与下拉型号副标题 |
| 图标与说明 | `src/ui/icons.tsx`、`docs/使用说明/GPT Image 2.6.md` | 新增原创动图/标注图标，介绍参数、权限、组合限制、预览和费用 |
| 新测试 | `scripts/test-g26-gen-ui.mjs`、`scripts/test-g26-media-ui.mjs`、`scripts/test-g26-edit-ui.mjs`、`scripts/qa/g26-media.{html,tsx}`、`scripts/qa/g26-edit.{html,tsx}` | 请求边界替身、离线浏览器、真实组件交互、三主题与窄窗截图 |
| 既有测试替身 | `scripts/test-thumb-main-eager.mjs`、`scripts/test-thumb-main-intrinsic.mjs` | 仅补既有 `fetchBytes` 的只读导出，业务断言未变 |

图片节点、生成主图和结果条已经共享 Thumb，因此无需改各节点文件。`AspectSelector` 服务于角色卡/电商长图，这些节点未约定本轮的新生成字段，保留原有参数范围；新参数只接 ImageGenData 的生图节点。

实测：旧节点输出/复杂度字段缺省仍为静态/自动；GIF 默认 9×200ms=1.8 秒，帧数限制 2–16、帧时长至少 20ms；SVG 将 3 张/2 路改为 1 张/1 路；真实 2 帧 GIF 角标读取为 2 帧。重复资产指向同一无后缀 GIF 的回归先失败再修复，MIME 识别与尺寸记录唯一性分开，原有尺寸与缓存断言全部保留。

## 验证

所有临时、浏览器、Vite 和构建文件均使用本工作区 `work/build-cache/g26-ui`；本轮运行端口在 2820–2839，新增测试只验证 `MOMO_QA_PORT` 合法性，不固定端口段。截图/结果由 `MOMO_QA_EVIDENCE` 指向本目录各子目录。

| 命令/验证 | 退出码 | 结果与证据 |
| --- | --- | --- |
| `node scripts/test-g26-gen-ui.mjs` | 0 | 10/10；根任务端口 2831；`params/results.json`、`params/integration.log` |
| `node scripts/test-g26-media-ui.mjs` | 0 | 最终 9/9；`media/results.json`、`media/test.log`；根任务修复前的 8/8 集成日志另保留 |
| `node scripts/test-g26-edit-ui.mjs` | 0 | 6/6；根任务端口 2833；`edit/results.json`、`edit/integration.log` |
| `node scripts/test-thumb-main-eager.mjs` | 0 | 6/6；`media/thumb-eager/result.json`、对应日志 |
| `node scripts/test-thumb-main-intrinsic.mjs` | 0 | 8/8；`media/thumb-intrinsic/result.json`、对应日志 |
| `node scripts/test-node-controls.mjs` | 0 | 全部媒体预览/当前选图/尺寸计算断言通过 |
| `node scripts/test-node-image-editing.mjs` | 0 | 展示、编辑和引用同源断言通过 |
| `node scripts/test-asset-preview-runtime.mjs` | 0 | 6/6；`existing/asset-preview/` |
| `node scripts/test-p19-narrow.mjs` | 0 | 17/17；`existing/p19-narrow/` |
| `node scripts/test-chat-vision-ui.mjs` | 0 | 7/7；ModelPicker 三态、分组与三主题/窄窗通过；`existing/chat-vision/` |
| `node scripts/test-codex-default-toggle.mjs` | 0 | 21/21；默认、失效型号与服务商分组未回归 |
| `node scripts/test-generation-controls.mjs` | 0 | 协议档位、自动比例与 Codex 旧数量归一化通过 |
| `node scripts/qa/planar-ui.mjs`（完整模式） | 1 | 缺少历史 `docs/qa/dock-center-20261104/r2/u2-baseline/results.json`，在首次 U2 比较读取时中断；`existing/planar/full-run.log` |
| 同脚本 `U2_DROPDOWNS_ONLY=1` | 0 | 9/9；仅脚本自带的下拉专项，不能替代完整模式；`existing/planar/dropdowns/` |
| `npx tsc --noEmit` | 0 | 无 TypeScript 错误；`tsc.log` |
| `npm run build -- --configLoader runner --outDir work/build-cache/g26-ui/dist` | 0 | 前端构建成功；Vite 40.84 秒；`build.log`。保留既有的大包体积提示，未进行无关拆包 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 全速 12 槽，571 通过、0 失败、184 无法静态预检；92 项为部分覆盖（含于通过项）。耗时 1692.502 秒；`bundle/bundle-check/summary.json` |
| `git diff --check` | 0 | 未发现空白错误 |

未发现专门的 `test-gen-config*`、`test-node-preview*`、`test-*inpaint*` 脚本；本轮新增参数/编辑浏览器测试与既有 node-controls、node-image-editing 覆盖对应入口。未因 `agent` 名称包含 `gen` 而执行无关 Agent 全家族业务回归。

没有放宽既有断言。两项 Thumb 仅增补新增 UI 读取依赖的只读替身；完整 planar 脚本未改，未伪造/生成缺失的历史基线，失败原样报告。不修改 `p18-integ-outside.json` 或 `p13-integ-policy.mjs`。

打包预检只链接可静态还原的入口，不能等同业务回归通过。新编辑/媒体测试入口各静态链接 1 次通过；新参数测试加载真实 App，预检器不能静态还原其入口，但已实际运行浏览器测试 10/10 通过。完整原始预检报告无损压缩为 `bundle/bundle-check/summary.full.json.gz`，普通汇总保留所有项的状态、错误和限制，仅把输入路径清单替换为数量；原始字节的 SHA256 写在汇总 `archive` 字段。证据合计约 12.94MB，低于 20MB；执行汇总与最终 UI 源码哈希见 `verification.json`。

## 截图

- `params/params-{light,dark,black}-{static,gif,svg}.png`：三主题参数；`params/params-narrow-{static,gif,svg}.png`：1014×551 窄窗。
- `media/nodes-{light,dark,black}-{1280,820}.png`、`media/assets-{light,dark,black}-{1280,820}.png`：GIF/SVG 节点、角标与资产卡。
- `edit/markup-{channel,settings}-{light,dark,black}-{1280,760}.png`：标注通道与设置卡。
- 子目录 README 记录各自 red/green、截图和模型边界。根任务人工检查云白 GIF 参数、黑色窄窗 SVG 参数、黑色窄窗节点、云白资产库及深空蓝窄窗标注菜单；未发现横向溢出或节点重叠。

## 主仓集成后补验

1. `imageSaver.ts` 基线仍按 PNG/JPEG/WebP 保存并转换图片。节点与灯箱继续传原 src，资产库按 MIME 下载/复制正确扩展名且打开位置仍用原 `item.path`；请 g26-core 在 `saveImageAs/autoSaveImage` 保留 GIF/SVG 后补验原生保存、自动保存及打开文件夹。此轮未越界修改核心。
2. 基线 `gptImageVariant` 尚未覆盖 2.6，ModelPicker 已统一消费该函数；合 core 后核对 Flare/Sunburst 的快速/复杂创作副标题。基线透明能力表仅认 2.5，本轮不在 UI 中私自扩展该表。
3. 恢复上述 U2 历史基线后补跑完整 planar-ui；无新增排除/预期失败登记建议。
4. 主仓或沙箱外按授权补做真实 GIF 权限与生成、SVG 单张、标注透明层与蒙版互斥、费用/请求合同、原生保存链路。此轮未跑真实网络、付费模型、GPU、ComfyUI、OCR/Python、Rust 或整套业务回归。

## 临时目录

本轮曾请求清理已完成的构建及浏览器缓存；命令计划先核对当前工作区绝对路径、目录链接与依赖条目数，但执行策略在进程启动前拒绝，原因仅为 `blocked by policy`，前置检查和清理均未执行。因此未清理任何目录，释放空间为 0；未换工具、命令或权限模式重试。`work/build-cache/g26-ui` 保留，后续由主仓按环境权限清理；记录见 `cleanup.json`。

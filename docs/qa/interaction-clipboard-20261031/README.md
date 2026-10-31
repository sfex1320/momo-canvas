# 多角度、打光与资产复制交互修复

日期：2026-10-31。仅修改本轮需求涉及的前端路径，保留工作区原有未提交改动；未启动、重启或刷新原生 MOMO，未打包发行版。

## 修复结果

- 球面编辑器标记为真实交互区域，隔离节点拖动、画布平移与 Shift 框选。按下不跳变，从当前角度连续拖动；Shift 精调，移出后松手和取消均结束手势。
- 前面/背面状态常显，背面标记置顶并使用虚线圈，提供前后切换。多角度预设同步球面、滑杆，旧稿只存背面预设时也正确显示；转为手调保留所见机位。
- 打光实际请求原本已包含亮度和颜色，问题在于图库只保存了方向那一行。现将完整提示词用于本轮入库，并为出图模式增加可展开的实时提示词预览。多角度入库同样保存全文，不改写旧资产历史。
- 资产卡、资产放大预览、生成记录卡和共享大图预览使用同一原图 PNG 剪贴板服务；非 PNG 按原尺寸转换，保留 Alpha，失败明确报错。预览右侧“复制图片”位于“另存为”上方；右键菜单增加复制图片、提示词等适用操作，桌面本地文件还可复制路径。
- 指针留在整个资产面板内时保留快捷栏投放；移出后整个面板含快捷栏隐藏并让出画布落点。拖影使用卡片大小的 PNG 封面、名称及多选数量。
- 异步拖影采用每轮独立身份：取消、关闭、准备期松手或被新轮替代后，迟到回调不得启动原生拖拽；启动后保留资产标识至落点消费。封面读取失败后清理在途缓存，允许重试。

## Codex 独立验收

| 检查 | 结果 | 证据目录（本项目 work/agent-runs/20261031-interaction-clipboard/ 下） |
|---|---|---|
| 球面、预设、参数提示词、画布与节点手势 | 25/25，退出 0 | qa/sphere-complete-final/ |
| 资产/生成记录复制、预览菜单、Alpha、拖出隐藏、实际 runner 请求与完整提示词入库 | 23/23，退出 0 | qa/asset-complete-final/ |
| 原生协议准备阶段取消/松手、失败重试 | 5/5，退出 0 | qa/native-final-source/ |
| pnpm build（tsc && vite build） | 退出 0 | root-build-final.log |

三组独立检查共 53 项，页面未处理异常均为 0。球面保留浅色、深蓝、深黑截图。前端构建有 chunk 体积警告，无构建错误。

复现命令（先在独立 IPv6 环回端口 14431 提供 Vite 页面）：

```powershell
$env:TEMP='G:/Project/momo智能画布/work/agent-runs/20261031-interaction-clipboard/tmp'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_PORT='14431'
node scripts/qa/sphere-interaction.mjs sphere-review
node scripts/qa/asset-clipboard-review.mjs asset-review
node scripts/qa/asset-native-cancel-review.mjs native-review
pnpm build
```

## 验收边界与历史

上述检查使用真实 React 组件和执行代码。系统剪贴板写入与原生拖拽 IPC 在隔离边界记录；提示词链使用受控图像响应，未调用真实收费出图。此首轮未做原生跨软件粘贴。随后用户授权的 Tauri → Photoshop 实机复制、原生起拖优化和仍未验完的持续拖动边界，见 [实机验收补充](../interaction-native-20261031/README.md)，不将隔离测试宣称为原生拖拽完整通过。

最初的球面问题、两项异步拖拽失败、类型检查失败均保留原始记录；修复后分别重验。worker 综合脚本草稿的首图断言错误地假定输入顺序等于“最新在前”的展示顺序，该套未完成脚本不作通过证据，已连同草稿归档至 worker-draft-tests/，正式回归采用上表 Codex 独立脚本。

本轮源码前像、实际差异、最终 SHA-256 清单、Kimi 允许模型会话记录与 Codex 审查结果均保存在同一任务目录。代码实施使用原生 Kimi Provider 的 kimi-code/k3.1-pro；Codex 负责交互设计、独立复现、集成与审查。账户、全局默认模型和认证未改动。临时文件、构建产物及测试资料均位于 G 盘。

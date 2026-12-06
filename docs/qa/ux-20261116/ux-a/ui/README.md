# 多选真实界面验收

脚本：`scripts/test-multiselect-ui.mjs`。在端口 1705 挂载真实 SmartCanvas、React Flow、节点、多选工具条和创作助手；仅持久化和对话服务使用内存替身。独立无界面浏览器不读取用户应用会话，非本地请求全部阻断。

最终命令：`node scripts/test-multiselect-ui.mjs`，退出码 **0**，**20/20 通过**。`node --check scripts/test-multiselect-ui.mjs` 退出码 **0**。

最终结果为 `results.json`：`passed: true`、20 项断言、19 张截图、页面异常 0、控制台错误 0、外部网络请求 0。执行后浏览器和 Vite server 均由 finally 关闭。

覆盖：

- 多选仅一条工具条，单节点工具条隐藏；恢复单选后原工具条可用。
- 云白、深空蓝、深邃黑各 5 张截图：工具条、对齐下拉、已有正文反推卡片、排列前、排列后。
- 6 类组合的实际按钮和菜单出现/不出现断言：全图片、图片与提示词、双提示词、提示词与生成节点、图片与文本结果、组与图片。
- 已有正文追加反推，实际写回及一步撤销；对话服务为替身，没有模型调用。
- 多选真实拖动保持相对位置，工具条跟随；上方无空间时翻至选区下方。
- 默认 Ctrl+Alt+A 智能排列快捷键；减少动效设置取消位移过渡。
- 输出多连、输入反向多连、未选起点单连、拖空白快速添加及一步撤销；拖动预览显示「连接 2 个节点」。
- 980×820 窄窗口打开真实助手，工具条溢出收进「更多」；根框、scrollWidth 和更多按钮右缘均验证不超出可见画布。

截图命名：`{light,dark,black}-{toolbar,align,reverse,arrange-before,arrange-after}.png`；另有 `toolbar-below-selection.png`、`connect-preview.png`、`narrow-agent-toolbar.png`、`narrow-agent-more.png`。已独立查看云白工具条、深空蓝反推卡、深邃黑排列后、多连预览、工具条下翻及窄窗口截图。

调试记录：前两次夹具启动退出 1，分别为 Vite 依赖动态发现 504、缺少 jsx-dev-runtime 预编译，已固定显式依赖及 noDiscovery。首次完整交互退出 1，因测试使用错误端口类名，以及助手账本 init 重置手工夹具；均已纠正。随后一次退出 1 的输出拖线是拍摄预览时测试移动鼠标引起，已使拖线截图保留鼠标位置。上述旧 `failure-*.png` / `harness-failure.png` 按审查要求保留，不代表最终产品失败。收窄工具条预算与反推卡片后，最终完整相关 UI 验收退出 0。

未运行真实媒体服务、用户应用、真实模型或原生桌面；没有产品文件改动、提交或推送。Vite 缓存位于本工作区 `work/build-cache/ux-a/cache/ui`，临时目录为 `work/build-cache/ux-a/tmp`。

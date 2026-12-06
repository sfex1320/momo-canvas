# ux-h 受影响既有测试复核

最终工作区源代码，隔离宿主；无真实模型、无用户 AppData 读写。

| 命令 | 退出码 | 结果/证据 |
| --- | --- | --- |
| `node scripts/test-b3-ui.mjs` | 0 | 真实 Skill 管理器与保存面板组件；分类/收藏/启停/编辑/删除、宽窄布局和文件夹成功/错误桩；`b3-ui/output.log`、`exit-code.txt`、4 张截图 |
| `node scripts/test-ux-f-director-recipes.mjs` | 0 | 7 项，清理死配方、预检准备、H3 真节点与 3/4/5 个入口、首尾帧与图像模式；`ux-f-recipes/output.log`、`result.json`、`exit-code.txt` |
| `node scripts/test-director-prompt-review.mjs` | 0 | 29 项，0 模型调用；`prompt-review/output.log`、`exit-code.txt`。CJS 测试打包存在 import.meta 警告，不影响断言；未把警告作为失败或通过依据 |
| `node scripts/test-director-p1-timeline.mjs` | 0 | 最新引擎 API 下 38 项；`p1-timeline/output.log`、`exit-code.txt`。仅更新此前新增 Skill 编译/路由/参考校验的未使用边界桩，原断言保留 |

B3 使用隔离无头 Chromium 与 about:blank 内存页面，不启动 Vite/用户软件，无监听端口；进程仍设置 QA 端口变量 1966。每项 TEMP/TMP/TMPDIR 与 MOMO_QA_EVIDENCE 分别为本目录对应子目录。

新增适配器测试另见 `../validation-adapter/`：真实 h3Validation、effectiveSlots/constrainPictureCapacity、Skill 路由与统一视频规格组装共 7 组；未用一套重复算法替代生产实现。

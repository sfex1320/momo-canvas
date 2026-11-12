# APIMart 视频输入契约复核

结论：保留已有显式首尾帧转发并补充可读说明；多参考图实际仅首图，第二张及后续不发送，自主预检继续拒绝参考图模式；本轮零 APIMart 请求，后端接受情况仍未验证。

## 历史依据

- 主线 `git log -S image_with_roles` 首次定位到 `3292f9e8bed3f92e4f59e38913bcf5a1ef5d8292`（2026-11-01 的集中源码检查点）。
- 进一步 `git log --all --reverse -S image_with_roles` 找到更早独立检查点 `73a0055d97e315f4cefa548e627bb0871a91dae5`（2026-10-20 20:23 +08），其中已有与当前同形的 `image_with_roles` 适配，以及官方字段/上传回执于 2026-10-20 核对的注释。
- `eca304a4`（2026-10-20 19:33 +08）保留的进度文档记载“APIMart官方公开支持首尾帧，本地模板/守卫/上传生命周期继续隔离适配；旧模型别名和最终后端接受未验”。当前 docs/implementation-progress.md:356 仍保留该说明。
- 这里核的是仓库保存的历史依据，没有访问或重新验证文档 URL。当前首尾帧构造、角色/顺序提交守卫、上传生命周期测试相互吻合；没有证据表明本项目曾全部转发多参考图。w16b 的相关概括不准确，w16e 离线观察与当前实际一致。

## 最窄变更

- `src/core/videoInputPreflight.ts`：仅在完整匹配的 APIMart 内置协议返回可读 note，说明双帧顺序、第二及后续参考图不发、自主预检拒绝参考模式，以及后端未验。其他协议的 note 不变，转发和拒绝逻辑不变。
- `scripts/test-video-preset-preflight.mjs`：改正旧尾帧 dropped 期望；用实际变量构造器、局部参数适配和 render 逐值检查实际 payload，并保留和加强所有拒绝路径。两个候选均保持原 CRLF。
- 精确补丁：`apimart-contract.patch`；目标和原/候选 SHA256：`files.json`。`git apply --check` 退出 0。未写根 src/scripts/docs。

## 断言变更理由

- 尾帧的旧拒绝断言已与历史确认的角色双帧路线冲突；改为断言 first_frame/last_frame 的 URL、角色、数量和输入顺序完整相等，而非仅搜 URL 字符串。反向两图与 URL 输入同时覆盖，防固定顺序或丢图。
- 多参考图仍期望 first-only，并按正反两组参考图逐值检查实际 body 仅含首图；单图和双图 reference 模式都必须拒绝；关闭尾帧时的第二图、双帧时的第三图均必须拒绝静默截取。
- 参考视频/音频的拒绝不变，并补双帧混用视频/音频的拒绝。未知 custom、完整模板篡改/错配拒绝仍保留。
- 明确能力 note 的语义断言确保用户可见说明不能再次只剩 generic forwarded 提示；backendVerification 仍必须为 not-verified。

## 实际验证

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 原基线单测 | 1 PASS / 2 FAIL，exit 1 | baseline/result.json |
| 新断言对原源码 | 4 PASS / 1 FAIL，exit 1；唯一失败为缺少可读 note | test-first/result.json |
| 隔离候选单测 | 5 PASS / 0 FAIL，exit 0 | candidate-verification/result.json |
| 精确补丁检查 | exit 0 | files.json |

隔离执行只在 esbuild 的 onLoad 将预检模块内容替换为候选文件；其依赖仍解析真实根 src/core，未使用生产 mock。测试脚本候选本身仍是标准根目录执行形式。命令、环境和退出码在 commands.json，离线实际请求和拒绝结果在 apimart-contract.json，历史来源在 history.json。无 HTTP/上传/查询/模型调用。

## 界面接线提示

当前全 src 搜索没有前端展示 cap.note 的路径；agentRuntime/models.ts:47 还未传 proto，custom 会显示 unknown-custom。根代理负责在当前视频配置界面用匹配的实际 proto 展示该 note 并做截图；本子任务未修改界面。

本目录仍属于本轮进行中的交付隔离区；根代理应用并归档必要证据后，应按项目清理要求移除 source.mjs 打包产物与临时 runner，保留正式证据所需记录。

## 根端最终整合

已将 note 接入真实 VideoConfigPanel 参数弹层；三主题与 420px 窄窗已通过，见 ui-result.json、screenshots/。本报告的 baseline/candidate 等相对路径是执行时隔离目录；正式交付的退出码和原测试日志见 summary.json、logs/final-current-video-preset-preflight.log。

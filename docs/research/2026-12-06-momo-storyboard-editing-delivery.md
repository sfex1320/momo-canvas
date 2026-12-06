# MOMO 故事板与剪辑时间线

2026-12-06。本轮接续项目与故事板第一阶段。设计依据为用户提供的项目素材与故事板截图、MOMO 普通导演台的选片和初剪流程，以及上一轮 [LibTV 调研与阶段计划](./2026-12-05-momo-project-storyboard-implementation.md)。

## 创作流程

1. 打开项目的任意一张画布，进入故事板并新建分镜。填写剧本和各镜的描述、台词、计划时长。点击时长栏可定位镜头，移动或删除镜头后连续重算计划时间码。旧分镜通过原时间范围恢复时长，使用同一画布数据在两种视图中编辑。
2. 从项目素材中选择参考图和剪辑选片。同项目的其他画布导入的图片与视频也可选。为单个或全部镜头创建生图、视频节点时自动连线，并把每镜的参考图交给对应节点。重复操作复用已有连接，切换或移除素材后按当前项目范围取图。
3. 选片后点击「送入剪辑时间线」。画布生成一个可独立打开的节点。首次按故事板顺序送入，已有可用视频按解码后的实际时长采用，缺片显示待补。回到故事板可增加镜头及补选。再次送剪辑保留已采用版本、顺序和入出点。删除镜头会移除对应的输出连线，已生成的节点和已有剪辑片段仍可以独立打开。
4. 剪辑节点默认打开「初剪交付」。通过现有导演台时间线裁切、调整顺序和顺序预演，可在「生成选片」查看已送入的片段。桌面正式 MP4 继续使用现有 FFmpeg 渲染。NAS 浏览器可导出保留顺序、入出点、画幅及原声的 WebM 粗剪，最长边为 1280 像素。字幕、额外音轨、转场、变速或画面效果需要桌面正式导出。浏览器遇到这些编辑会提示明确的导出方式。[MediaStream Recording](https://www.w3.org/TR/mediastream-recording/)

计划时长属于故事板。成片时长由剪辑采用的素材及实际裁切决定。故事板与剪辑各自保存编辑结果，两个入口通过稳定的镜头身份关联。项目内共享素材仍走本地或 NAS 的工作区存储及权限校验。

## 审查与验收

| 检查 | 验收行为 |
| --- | --- |
| 数据兼容 | 旧画布打开后原剧本、生成节点和端口有效。异长镜头调序、移除后剩余连线仍指向原镜头。 |
| 完整制作流程 | 项目两张画布共享图片与带原声的视频。故事板绑参考、创建生图和视频节点、送剪辑、裁切、片段调序、预演、导出、保存和重开。 |
| 失败恢复 | 移出项目的素材给出明确提示，撤销后重新送入。双击或重复送入只有一个剪辑项目，已剪部分持续保留。 |
| 平台验证 | 本地浏览器预览、Windows 隔离原生工作区、NAS 隔离服务分别验收。用 FFprobe 核对输出画面和裁切后时长，再解码确认音轨含原声。 |
| 持久化和权限 | 从 NAS API 与本地持久化读回故事板和剪辑。用不同 NAS 账户验证访问拒绝。 |

GLM 5.4 通过 Claude Code 编写镜头计时模块。Codex 审查实际文件、完成集成并独立验收。Kimi K3.1 Pro 独立运行首批五项用例并审查旧镜头调序、素材范围、并发交接和裁切保持。针对其提出的旧版与混合镜头时长问题，增加了真实重排再计算时间码的回归，验证正常入口会在交换槽位前固定各镜时长。实际回执与日志存于 G 盘。 [GLM 5.4 回执](../../work/agent-runs/storyboard-delivery/glm/run.log) · [Kimi K3.1 Pro 回执](../../work/agent-runs/storyboard-delivery/kimi/run.jsonl)

## 验收记录

- 本地浏览器预览 2 项、隔离 NAS 3 项通过。实际点击分镜和剪辑页面，验证跨画布参考图进入生成节点、选片被移出后的恢复、重复送入、独立剪辑节点、裁切、换序、预演、导出及重开。NAS 额外通过跨账户访问拒绝。样片保留两段视频及可解码原声。[本地流程](../../work/agent-runs/storyboard-delivery/browser-delivery.log) · [NAS 流程](../../work/agent-runs/storyboard-delivery/nas-clean.log) · [NAS 粗剪样片](../../work/agent-runs/storyboard-delivery/nas-clean/粗剪验收.webm)
- Windows 隔离 WebView2 实测通过。通过本地素材导入、分镜交接、裁切写入、重复同步和正式 FFmpeg 交付链路，导出 1920 × 1080、6.48 秒、含原声的 MP4，成片标为当前版本。两段素材原长均为 5 秒，第二段的 0.25–1.70 秒入出点在重交后仍可读回。Windows 此项验证原生执行和存储，整套界面回归使用本地浏览器预览与隔离 NAS。[原生流程](../../work/agent-runs/storyboard-delivery/native-flow-final.log) · [桌面 MP4 样片](../../work/agent-runs/storyboard-delivery/native-flow/正式成片.mp4)
- 项目、镜头计时与剪辑交接 8 项通过。NAS 存储 3 项、算力桥 46 项、桌面原生渲染内核 7 项通过。TypeScript 检查通过，NAS 主包 1,972,634 字节，符合 2,000,000 字节的项目门槛。[项目测试](../../work/agent-runs/storyboard-delivery/core-final.log) · [NAS 存储](../../work/agent-runs/storyboard-delivery/nas-storage.log) · [算力桥](../../work/agent-runs/storyboard-delivery/bridge.log) · [桌面渲染](../../work/agent-runs/storyboard-delivery/native-render-tests.log)

生产发布继续沿用项目门禁。用户桌面上机确认后构建安装包和便携包，再发布 NAS。生产发布前的独立工作区只使用测试素材和测试账户。

## 正式发布

用户确认上机验收通过后，按项目现有版本 `0.8.2` 生成本轮 MSI、EXE 和便携 ZIP。两份安装器的 Tauri 更新签名用项目公钥复验，便携 ZIP 内的主程序和三种内置模型与本轮输出逐项对照。桌面「MOMO 智能画布」快捷方式已指向本轮便携版。Windows x64 算力桥单独打包并核对二进制指纹。 [Windows 发布包](../../work/app-dist/2026-12-06T08-45-16-411Z-337db75a/APP/) · [四个发布文件的 SHA-256](../../work/production-release/storyboard-20261206-004502/desktop-artifacts.json)

生产 NAS 已切换到 `momo-canvas-nas:storyboard-20261206-004502`。候选镜像在独立容器核验后才切换。切换前将生产 SQLite 一致性备份及其密钥保存在 NAS 的受限发布目录，并保留上一版镜像。发布后，从 HTTPS 公网入口核对健康检查、首页和主包指纹，匿名访问镜像清单返回 401。模型镜像加入 FFDNet，算力桥镜像同步到本轮版本。 [生产核验](../../work/production-release/storyboard-20261206-004502/production-https.json) · [生产发布日志](../../work/production-release/storyboard-20261206-004502/nas-production.log)

| 发布指纹 | SHA-256 |
| --- | --- |
| NAS Docker 镜像 ID | `00e077f1c940ee213253478d0110df2d057b57d5759f811bec3230dc216689a9` |
| HTTPS 主包 | `d06a6833dcb688cea3d6847457a4d951e4083bf8fd181c2fc988dc44909b303c` |
| NAS 算力桥程序 | `64aa4cbf77ceed5a904c1bbf5ca6cb9fc403394c3623563068e46ff9f6ff5aa7` |
| NAS FFDNet 模型 | `cf0045292fb3b1ba5fd2ce6a01afb338b6bcb4388c33a0d1abd02a5de7feecb0` |

本轮发布验证含桌面原生回归 385 项通过、41 项沿用测试默认跳过，算力桥 46 项通过，NAS 服务 27 项通过，隔离 NAS 界面 3 项通过。发布前清理了上轮留在会话中的三个 Windows 界面测试进程 `native-final`、`native-verified` 和 `native-qa`，测试日志及后续通过的原生渲染证据均已保留。

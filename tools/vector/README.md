# 矢量专项原生worker

用于现有MOMO任务执行器的受控子进程，不是独立软件/图库/服务。原图、任务和输出路径由Tauri在本任务隔离目录中提供。进程正常运行不联网，不需要GPU/Python或模型权重。

准备：在项目PowerShell执行 `./tools/vector/prepare.ps1`；缓存齐全可加 `-Offline`。先运行固定Cargo.lock构建和真实版本启动，再复制项目资源并记录本机SHA256。Rust 1.89以上，开发机已安装1.95；不改变全局环境、PATH或驱动。依赖固定官方Inkvec v0.3.1 commit063398552190e9e8a1077338d6cbc4e902c387ed，Apache-2.0；资源目录随附上游许可证及其依赖清单。Cargo.lock的Git commit和registry checksum用于可追溯构建。

输入保持原尺度，由Inkvec内部标签/PlanarMap构造共享边界权威文档。重新从标签测量边界并省略强制对称阶段；直线/kurbo曲线候选要经过双向采样及采样上界补偿，失败自适应分段。保护点保留为端点，保护区采用更严容差；局部只更新被选区域关联边，邻面由同一有向引用更新，未关联边和所有填充保持不变。SVG由该文档派生，不从SVG反推拓扑。

当前仍处于开发与根端独立复核，测量轮廓约束不等于原设计真值。分区、原图小结构、交叉检测、真实业务素材、目标设计软件、产品接入及保存重启未全部通过；输出质量保持NEEDS_REVIEW，不能冒充flat_strict_v1 PASS。禁止仅凭此目录单测通过宣布专项完成。


2026-10-21准备补全：`prepare-inkvec.ps1`负责原版Quality CLI，锁官方origin与063398552190e9e8a1077338d6cbc4e902c387ed；可传`-SourcePath`复用既有只读缓存，`-Offline`禁止下载。脚本不移动已有源码/分支，拒绝已跟踪修改，locked/no-default-features构建后实际执行-V并核验资源复制；随资源保留LICENSE、NOTICE与docs/THIRD_PARTY.md。本机已用W/inkvec-source离线实际重建，SHA与原固定CLI一致，未新增模型。

开发质量探针新增Python包仅装在W/qa-env，复用既有numpy/scipy/Pillow。qa-requirements.txt锁四份新wheel版本与官方PyPI SHA（对应本机CPython3.14 Windows）；已读取默认镜像的原pip缓存逐份比对官方PyPI元数据，4/4一致，详W/qa-dependency-provenance.json，未重复下载wheel。它们不是产品运行依赖。

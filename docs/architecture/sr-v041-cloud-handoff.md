# 1K→4K 去噪去波纹（v0.4.1 黄金版）主仓合入与上云交接清单

- **交接日期**：2026-12-03
- **适用契约**：严格遵循 [cloud-sync-and-runtime-spec.md](file:///G:/Project/momo%E6%99%BA%E8%83%BD%E7%94%BB%E5%B8%83/docs/architecture/cloud-sync-and-runtime-spec.md)（本地版与 NAS 云上版单仓同源、功能同步）
- **实测与终审证据根**：[work/agent-runs/long-sr-20261202/](file:///G:/Project/momo%E6%99%BA%E8%83%BD%E7%94%BB%E5%B8%83/work/agent-runs/long-sr-20261202)
- **Git 状态声明**：按纪律**未执行 `git commit` / `git push`、未启动桌面端 GUI**，待用户验收后统一处理。

---

## 一、已合入 MOMO 主仓的文件清单（均通过 Agent 3 终审签字与主仓实测）

| 文件 | 作用 | 上云 / `crates/momo-core` 迁移说明 |
| :--- | :--- | :--- |
| `src-tauri/src/sr/periodic.rs` | `v0.4.1` 方向对称 8×8 非等距周期抑纹 + 孤立 `peaks` 护盾 | 纯 Rust，0 行 Tauri/GUI 耦合，可直接平迁 `crates/momo-core` |
| `src-tauri/src/sr/noise_gate.rs` | 5×5 邻域 12 点平坦采样 + `lag=2/3` 自相关 + 两档高置信色噪门控（111/111 干净原图零变动） | 纯 Rust，仅依赖 `image`，零桌面耦合 |
| `src-tauri/src/sr/ffdnet.rs` | 噪声门控 FFDNet 推理（`1.98*sigma`、12px 低频漂移扣除、结构张量 + 引导细节回注、用后即放） | 纯 Rust，依赖 `ort`、`ndarray`、`crate::model_cache`、`crate::enhance2::for_rows`，零桌面耦合 |
| `src-tauri/src/sr/deband.rs` | 4K 双半径（`r=4/9px`）对称 Bayer 4×4 有序抖动防色带 | 纯 Rust，仅依赖 `image`，零桌面耦合 |
| `src-tauri/src/sr.rs` | 在 `run_core` 默认 `4xLocalSRPhoto_PULSE-64x8.onnx` 路径自动串联以上 4 模块；**未修改 `EnhanceResult` IPC 契约** | 前端 TypeScript / 云端协议 100% 向后兼容 |
| `models/sr/ffdnet-color.onnx` | 可选源图结构保护去噪权重（KAIR MIT，3,414,709 B） | SHA-256 `cf0045292fb3b1ba5fd2ce6a01afb338b6bcb4388c33a0d1abd02a5de7feecb0` |
| `models/THIRD_PARTY_MODELS.txt` | 补充 FFDNet Color (MIT License) 第三方署名与哈希 | 随模型一同分发 |

> **正式舍弃项（未合入）**：无参考单图低频背景色偏均衡（`bg_chroma::clean` / `clean_v4`）经两轮 111 幅实测证明激进会造成多色场景严重反偏、保守则对背景和 RGB 几乎零收益，已正式舍弃；上云侧无需实现或同步此项。

---

## 二、运行机制、优雅降级与硬件表现

1. **自动发现规则**：当 `sr::run_core` 使用默认主模型 `4xLocalSRPhoto_PULSE-64x8.onnx`（且未启用矢量参考 `dejpeg_model_path`）时：
   - 抑纹前执行 `noise_gate::NoiseMap::measure(&rgba)`；若为未加扰干净原图（`active() == false`），自动零跳过 FFDNet 与 4K 去色带，保持原 `PULSE` 输出与 111/111 逐字节一致；
   - 若 `active() == true`，自动在 `model_path` **同级目录**查找 `ffdnet-color.onnx`：
     - **存在且加载成功**：执行 `ffdnet::apply`（用后即调 `model_cache::release` 释放显存）→ 跳过重复的 `smooth_flat_areas` → `PULSE 4×` → 8-bit 4K 输出前执行 `deband::apply`；
     - **缺失或损坏**：安全记录步骤（`"跳过缺失的 FFDNet 模型"` / `"跳过不可用的 FFDNet：..."`）并优雅回退为「对称抑纹 + `PULSE 4×` + 原 `smooth_flat_areas`」，**绝不中断或报错阻断主超分**。
2. **双核低配 CPU 实测（`--cpu --threads 2`）**：单张 1K→4K 墙钟中位 **10.99 秒**（P90 `12.74s`，比旧版 `16.43s` 更快 5.4s），进程峰值工作集 **306.5 MB**（优于 `≤15s / ≤360 MB` 红线）。

---

## 三、双端同步完成状态与待触发打包推云清单

> **已于 2026-12-03 同轮完成三端全部代码与配置同步**（严格满足 [cloud-sync-and-runtime-spec.md](file:///G:/Project/momo%E6%99%BA%E8%83%BD%E7%94%BB%E5%B8%83/docs/architecture/cloud-sync-and-runtime-spec.md) 第六节硬性同步指标 M1–M6）：

1. **本地桌面端（`src-tauri` + `src/core`）— 已 100% 就位**：
   - `src-tauri/src/sr/{periodic,noise_gate,ffdnet,deband}.rs` 与 `src-tauri/src/sr.rs`（三路自动查找 `ffdnet-color.onnx`：主模型同级 → `exe/models/` → 开发期 `models/sr/`，缺失/损坏安全降级）；
   - `src-tauri/tauri.conf.json` 已内嵌 `models/ffdnet-color.onnx`（安装版与 `collect-app.mjs` 便携版自动同带）；
   - `src/core/localModelRegistry.ts` 已登记 `ffdnet-color`（3,414,709 B / SHA-256 `cf004529...` / NAS 镜像路径）；
   - `src/core/runner.ts` 结果摘要已支持 `抑纹 · 结构去噪 · 防色带` 实时展示。
2. **云上算力桥（`apps/local-bridge`）— 已 100% 同步**：
   - `apps/local-bridge/src/processor_image.rs` 已同步共享引入 `noise_gate.rs`、`periodic.rs` 与 `deband.rs`，并在 `local_upscale` 接入方向对称抑纹（干净图零改动）与确认污染图防色带。
3. **NAS 云端后端（`apps/nas-server`）— 已 100% 同步**：
   - `apps/nas-server/storage/mirrors.mjs` 已补充 `ffdnet-color.onnx` 中文镜像目录项；待发版推云时将 `models/sr/ffdnet-color.onnx` 同步上传至群晖 NAS `/volume1/docker/momo-canvas/mirrors/models/ffdnet-color.onnx` 即可全员满速拉取。
4. **打包并推云触发条件（严格遵守双轨闭环 M5）**：
   - 待用户本地上机测试满意并发出打包指令后，固定执行：**本机创建最新桌面安装包/便携包与算力桥包 + 同步推送最新 Docker 镜像与 `ffdnet-color.onnx` 权重至群晖 NAS（`PengNas` `192.168.2.30`）**。

---

## 四、验收与复核命令

- 主仓 Rust 单元测试：
  ```powershell
  cargo test --manifest-path "G:\Project\momo智能画布\src-tauri\Cargo.toml" sr::
  ```
- 主仓生产入口 `sr::run_core` 与离线测试脚本对照结果：
  [verify/v41-momo-entry-comparison.json](file:///G:/Project/momo%E6%99%BA%E8%83%BD%E7%94%BB%E5%B8%83/work/agent-runs/long-sr-20261202/verify/v41-momo-entry-comparison.json)
- 111 幅全量实测、终审报告与 100% 原尺寸对照页：
  - [eval/round4-v41/visuals/compare.html](file:///G:/Project/momo%E6%99%BA%E8%83%BD%E7%94%BB%E5%B8%83/work/agent-runs/long-sr-20261202/eval/round4-v41/visuals/compare.html)
  - [audit/round4-v41-final-audit.md](file:///G:/Project/momo%E6%99%BA%E8%83%BD%E7%94%BB%E5%B8%83/work/agent-runs/long-sr-20261202/audit/round4-v41-final-audit.md)

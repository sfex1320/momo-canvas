# ux-w 交付记录

> 原交付说明写在已清理的 worktree `ux-i` 中；本文件由 cx 任务记录整理：下方为 worker 自述（未经改写）与实际补丁。Claude 复核结论见上级 README。

## worker 自述

MOMO 已从 `0.8.1` 升至 `0.8.2`，同步更新四处版本字段。[package.json](G:/Project/momo-wt/ux-i/package.json:4)、[tauri.conf.json](G:/Project/momo-wt/ux-i/src-tauri/tauri.conf.json:4)、[Cargo.toml](G:/Project/momo-wt/ux-i/src-tauri/Cargo.toml:3)、[Cargo.lock](G:/Project/momo-wt/ux-i/src-tauri/Cargo.lock:2766)

新增 `v0.8.2（2026-11-19）` 发行说明，记录多步 Agent 的媒体限制修复和内部测试稳定性改进。[CHANGELOG.md](G:/Project/momo-wt/ux-i/CHANGELOG.md:5)

三项指定核验均以退出码 `0` 通过。字节核对确认本轮改动仅包含四处版本值和新增的发行说明。按要求仅执行静态核验。[改动前后对照与验证输出](G:/Project/momo-wt/ux-i/work/build-cache/ux-w/README.md)
## 实际补丁

```diff
diff --git a/CHANGELOG.md b/CHANGELOG.md
index f126fcff..ef354d42 100644
--- a/CHANGELOG.md
+++ b/CHANGELOG.md
@@ -2,6 +2,11 @@
 
 记录每个版本的功能变化与重要修复。未发布的改动记在「未发布」一节，打版时整段挪到新版本号下。
 
+## v0.8.2（2026-11-19）
+
+- **修复** 多步 Agent 任务中的「不要生成图片」同时约束生图和直接绘制 SVG，即使禁止生成图片、视频或音频也能把已有成果导出为分层 PSD，规划列出的可选任务与执行时实际允许的任务完全一致。
+- **测试稳定性（内部）** 浏览器测试首次打开页面时统一采用 120 秒等待上限并加上守卫，Agent 测试复用实际的媒体限制规则，导演台 Skill 界面测试通过取消全工作区监听提速，助手面板视频测试在高负载下偶发失败的问题已定位并修复，以上改动仅涉及测试。
+
 ## v0.8.1（2026-11-17）
 
 - **修复**：创作助手任务卡的「详细记录」遇到尚未运行、或旧版本留下的任务时，可能让整张画布渲染失败；现在这类任务正常显示为空步骤。
diff --git a/package.json b/package.json
index c8c3c899..4ca79183 100644
--- a/package.json
+++ b/package.json
@@ -1,7 +1,7 @@
 {
   "name": "momo-canvas",
   "private": true,
-  "version": "0.8.1",
+  "version": "0.8.2",
   "type": "module",
   "scripts": {
     "dev": "vite",
diff --git a/src-tauri/Cargo.lock b/src-tauri/Cargo.lock
index cd625ebf..474f5a79 100644
--- a/src-tauri/Cargo.lock
+++ b/src-tauri/Cargo.lock
@@ -2763,7 +2763,7 @@ dependencies = [
 
 [[package]]
 name = "momo-canvas"
-version = "0.8.1"
+version = "0.8.2"
 dependencies = [
  "anyhow",
  "base64 0.22.1",
diff --git a/src-tauri/Cargo.toml b/src-tauri/Cargo.toml
index 25509b97..96634bfd 100644
--- a/src-tauri/Cargo.toml
+++ b/src-tauri/Cargo.toml
@@ -1,6 +1,6 @@
 [package]
 name = "momo-canvas"
-version = "0.8.1"
+version = "0.8.2"
 description = "MOMO 智能画布 - AI 创作智能画布工作站"
 authors = ["PENG"]
 edition = "2021"
diff --git a/src-tauri/tauri.conf.json b/src-tauri/tauri.conf.json
index 20d97bcc..f80810ba 100644
--- a/src-tauri/tauri.conf.json
+++ b/src-tauri/tauri.conf.json
@@ -1,7 +1,7 @@
 {
   "$schema": "https://schema.tauri.app/config/2",
   "productName": "MOMO-Canvas",
-  "version": "0.8.1",
+  "version": "0.8.2",
   "identifier": "site.jinpengi.momo",
   "build": {
     "beforeDevCommand": "pnpm dev",
```

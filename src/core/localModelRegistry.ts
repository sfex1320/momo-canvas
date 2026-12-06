/** 本地模型清单，供独立画布放大、矢量参考和皮肤质感使用。 */
import { isTauri } from "./utils";
import { cloudApiBaseUrl, isWebCloudApp } from "../platform/env";
import { loadMirrorConfig, mirrorDownloadPolicy, resolveMirrorUrls, type MirrorKind } from "./mirrorConfig";

export type LocalModelTask = "super-resolution" | "repair" | "face-upscale" | "face-restore" | "face-detect";

export type LocalModel = {
  id: string;
  displayName: string;
  task: LocalModelTask;
  scale: number;
  architecture: string;
  format: "onnx";
  fileName: string;
  /** 期望字节数（下载后校验） */
  size: number;
  /** 期望 SHA-256（下载后校验，防损坏/篡改） */
  sha256: string;
  /** 下载源，由镜像配置中心解析候选地址。 */
  url: string;
  /** 旧调用方自建的模型对象可以省略镜像元数据。 */
  mirrorRelativePath?: string;
  sourceKind?: MirrorKind;
  recommendedTile: number;
  tags: string[];
  license: string;
  licenseUrl: string;
  commercialUse: "allowed" | "non-commercial" | "review";
  /** 公开发行包默认携带；必须同时满足可再分发与体积预算 */
  bundleByDefault?: boolean;
  /** 可选模型：仅用户显式开启对应功能时才下载（如生成式人脸修复 ~350MB） */
  optional?: boolean;
};

export const LOCAL_MODELS: LocalModel[] = [
  {
    id: "localsr-photo-s",
    displayName: "LocalSR Photo S",
    task: "super-resolution",
    scale: 4,
    architecture: "PULSE",
    format: "onnx",
    fileName: "4xLocalSRPhoto_PULSE-64x8.onnx",
    mirrorRelativePath: "models/4xLocalSRPhoto_PULSE-64x8.onnx",
    sourceKind: "githubRelease",
    size: 2490785,
    sha256: "ad4a2484e61f08298ac02838134fffabceb369932111ead60ed29837a0d11cd9",
    url: "https://github.com/HerRei/localsr-models/releases/download/v1/4xLocalSRPhoto_PULSE-64x8.onnx",
    recommendedTile: 256,
    tags: ["照片", "自动放大"],
    license: "CC-BY-4.0",
    licenseUrl: "https://github.com/HerRei/localsr-models/blob/main/LICENSE-WEIGHTS",
    commercialUse: "allowed",
    bundleByDefault: true,
  },
  {
    // 可选源图结构保护去噪（v0.4.1）：仅噪声门控确认污染时在 1K 阶段自动启用，干净原图零触发，缺失时优雅降级。
    id: "ffdnet-color",
    displayName: "FFDNet Color · 1x (结构保护去噪)",
    task: "repair",
    scale: 1,
    architecture: "FFDNet",
    format: "onnx",
    fileName: "ffdnet-color.onnx",
    mirrorRelativePath: "models/ffdnet-color.onnx",
    size: 3414709,
    sha256: "cf0045292fb3b1ba5fd2ce6a01afb338b6bcb4388c33a0d1abd02a5de7feecb0",
    url: "https://canvas.jinpengi.site:8118/api/mirrors/models/ffdnet-color.onnx",
    recommendedTile: 224,
    tags: ["去噪", "结构保护", "自动门控"],
    license: "MIT",
    licenseUrl: "https://github.com/cszn/KAIR/blob/master/LICENSE",
    commercialUse: "allowed",
    bundleByDefault: true,
    optional: true,
  },
  {
    // 条件去压缩预处理（1x，不变尺寸）：jpegScore>0.3 时在主超分前跑一遍去 JPEG 块效应。
    id: "dejpg-realplksr-1x",
    displayName: "DeJPG · 1x (fp32, 去压缩)",
    task: "repair",
    scale: 1,
    architecture: "RealPLKSR",
    format: "onnx",
    fileName: "1xDeJPG_realplksr_otf_60_fp32_opset17.onnx",
    mirrorRelativePath: "models/1xDeJPG_realplksr_otf_60_fp32_opset17.onnx",
    sourceKind: "huggingface",
    size: 29613083,
    sha256: "6e445abdd309346fa930d26205ff5d61af1ddbe6cb43609301c5d5bb60368dc1",
    url: "https://hf-mirror.com/nesaorg/1xDeJPG_realplksr_otf_60_fp32_opset17/resolve/main/1xDeJPG_realplksr_otf_60_fp32_opset17.onnx",
    recommendedTile: 512,
    tags: ["去JPEG", "去块", "预处理"],
    license: "CC-BY-4.0",
    licenseUrl: "https://openmodeldb.info/models/1x-DeJPG-realplksr-otf",
    commercialUse: "allowed",
    bundleByDefault: true,
  },
  {
    // 人脸 ROI 可选增强（人像档显式开启）：128–256px 人脸裁剪 4x 增强后羽化贴回。
    id: "faceupdat-4x-fp32",
    displayName: "FaceUpDAT · 4x (fp32, 人脸增强)",
    task: "face-upscale",
    scale: 4,
    architecture: "DAT",
    format: "onnx",
    fileName: "4xFaceUpDAT_fp32_opset17.onnx",
    mirrorRelativePath: "models/4xFaceUpDAT_fp32_opset17.onnx",
    sourceKind: "huggingface",
    size: 64531231,
    sha256: "e02a5ac062cc5bee619a3b01bd294064063e090fbdab7dede98cf32cd353a05f",
    url: "https://hf-mirror.com/nesaorg/4xFaceUpDAT_fp32_opset17/resolve/main/4xFaceUpDAT_fp32_opset17.onnx",
    recommendedTile: 256,
    tags: ["人脸", "保真", "ROI"],
    license: "CC-BY-4.0",
    licenseUrl: "https://huggingface.co/Phips/4xFaceUpDAT",
    commercialUse: "allowed",
    optional: true,
  },
  {
    // 人脸检测：SCRFD 2.5G 轻量检测器（640 输入，3 stride 输出 + 关键点），人像档路由依据。
    id: "scrfd-2.5g",
    displayName: "SCRFD 2.5G (人脸检测)",
    task: "face-detect",
    scale: 1,
    architecture: "SCRFD",
    format: "onnx",
    fileName: "scrfd_2.5g_bnkps.onnx",
    mirrorRelativePath: "models/scrfd_2.5g_bnkps.onnx",
    sourceKind: "huggingface",
    size: 3290207,
    sha256: "bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce",
    url: "https://hf-mirror.com/hsuyabc/scrfd_2.5g_bnkps.onnx/resolve/main/scrfd_2.5g_bnkps.onnx",
    recommendedTile: 640,
    tags: ["人脸检测"],
    license: "InsightFace 模型条款",
    licenseUrl: "https://github.com/deepinsight/insightface/tree/master/model_zoo",
    commercialUse: "review",
    optional: true,
  },
];

/** 某模型的磁盘绝对路径（AppData/models/<fileName>）——语义是「AppData 副本路径/下载目标」，
 *  不代表实际生效路径（生效路径可能在内嵌目录，见 resolveLocalModel） */
export async function modelFilePath(id: string): Promise<string | null> {
  if (!isTauri) return null;
  const m = LOCAL_MODELS.find((x) => x.id === id);
  if (!m) return null;
  const { join } = await import("@tauri-apps/api/path");
  return join(await localModelsDir(), m.fileName);
}

let bundledDirCache: string | null = null;
/** 安装包内嵌模型目录（resourceDir/models）；NSIS 安装版在 exe 同级，便携版同理（打包脚本塞入） */
export async function bundledModelsDir(): Promise<string> {
  if (bundledDirCache) return bundledDirCache;
  const { resourceDir, join } = await import("@tauri-apps/api/path");
  bundledDirCache = await join(await resourceDir(), "models");
  return bundledDirCache;
}

/** 内嵌模型绝对路径；不存在（如 dev 环境未铺 models/）返回 null */
export async function bundledModelPath(id: string): Promise<string | null> {
  if (!isTauri) return null;
  const m = LOCAL_MODELS.find((x) => x.id === id);
  if (!m) return null;
  const { join } = await import("@tauri-apps/api/path");
  const { exists } = await import("@tauri-apps/plugin-fs");
  const p = await join(await bundledModelsDir(), m.fileName);
  return (await exists(p)) ? p : null;
}

/** 模型在位状态 —— 模型管理 UI 用。downloaded=AppData 副本（可删）；bundled=安装包内嵌（只读不可删） */
type ModelStatus = { downloaded: boolean; bytes: number; bundled: boolean; bundledBytes: number; bridgeOffline?: boolean; path?: string | null };

export async function modelStatus(id: string): Promise<ModelStatus> {
  const out = { downloaded: false, bytes: 0, bundled: false, bundledBytes: 0 };
  if (isWebCloudApp && !isTauri) {
    const model = LOCAL_MODELS.find(m => m.id === id);
    if (!model) return out;
    const { invokeLocalBridge, getLocalBridgeStatus } = await import("../platform/localBridgeClient");
    try {
      const result = await invokeLocalBridge<Record<string, ModelStatus>>("local_models_status", {
        models: [{ id, filename: model.fileName, size: model.size }],
      });
      if (!result[id]) throw new Error("本机引擎未返回模型状态，请更新桥接器。");
      return result[id];
    } catch (error) {
      if (await getLocalBridgeStatus() !== "paired") return { ...out, bridgeOffline: true };
      throw error;
    }
  }
  if (!isTauri) return out;
  const { exists, stat } = await import("@tauri-apps/plugin-fs");
  const p = await modelFilePath(id);
  if (p && (await exists(p))) {
    out.downloaded = true;
    out.bytes = await stat(p).then((s) => s.size).catch(() => 0);
  }
  const bp = await bundledModelPath(id);
  if (bp) {
    out.bundled = true;
    out.bundledBytes = await stat(bp).then((s) => s.size).catch(() => 0);
  }
  return out;
}

/** 删除模型文件（只删 AppData 副本；内嵌副本随安装包只读分发，删了会回落到内嵌版） */
export async function deleteModelFile(id: string): Promise<void> {
  if (isWebCloudApp && !isTauri) {
    const model = LOCAL_MODELS.find(m => m.id === id);
    if (model) await (await import("../platform/localBridgeClient")).invokeLocalBridge("local_model_delete", { filename: model.fileName });
    return;
  }
  const p = await modelFilePath(id);
  if (!p) return;
  const { exists, remove } = await import("@tauri-apps/plugin-fs");
  if (await exists(p)) await remove(p);
}

/** 强制重新下载到 AppData（覆盖内嵌版——不能只调 resolveLocalModel，它会命中内嵌而不下载） */
export async function redownloadModel(id: string): Promise<void> {
  const m = LOCAL_MODELS.find((x) => x.id === id);
  if (!m) return;
  if (isWebCloudApp && !isTauri) {
    const nas = new URL(cloudApiBaseUrl() + "/api/mirrors/models/" + encodeURIComponent(m.fileName), location.href);
    const { downloadAuthenticatedNasModel, invokeLocalBridge } = await import("../platform/localBridgeClient");
    try {
      await downloadAuthenticatedNasModel(m, nas.href);
      return;
    } catch {
      // 缓存缺项或传输中断时由本机继续尝试登记的镜像。
    }
    const mirrors = resolveMirrorUrls(m.url, m.sourceKind!, await loadMirrorConfig());
    const urls = [...new Set([nas.href, ...mirrors.filter(row => row.region !== "nas").map(row => row.url)])];
    await invokeLocalBridge("local_model_download", {
      id, filename: m.fileName, sha256: m.sha256, size: m.size, urls,
    });
    return;
  }
  await deleteModelFile(id);
  const { join } = await import("@tauri-apps/api/path");
  await downloadModel(m, await join(await localModelsDir(), m.fileName));
}

let dirCache: string | null = null;
export async function localModelsDir(): Promise<string> {
  if (dirCache) return dirCache;
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  const { mkdir, exists } = await import("@tauri-apps/plugin-fs");
  const dir = await join(await appDataDir(), "models");
  if (!(await exists(dir))) await mkdir(dir, { recursive: true });
  dirCache = dir;
  return dir;
}

async function sha256Hex(buf: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * 解析本地模型：确保文件在位；缺失则自动下载。
 * 解析顺序：AppData 副本 > 安装包内嵌（resourceDir/models）> 下载到 AppData。
 * 已在位的文件跳过重算 hash（启动/导入快）；下载来的强制校验大小 + SHA-256。
 */
export async function resolveLocalModel(id?: string): Promise<{ model: LocalModel; path: string }> {
  if (!isTauri) throw new Error("本地超分仅桌面版支持（浏览器预览无本地推理）");
  const model = id === undefined ? LOCAL_MODELS[0] : LOCAL_MODELS.find((m) => m.id === id);
  if (!model) throw new Error("此本地模型已停用");
  const { join } = await import("@tauri-apps/api/path");
  const { exists } = await import("@tauri-apps/plugin-fs");
  const dir = await localModelsDir();
  const path = await join(dir, model.fileName);
  if (await exists(path)) return { model, path };
  const bundled = await bundledModelPath(model.id);
  if (bundled) return { model, path: bundled };
  await downloadModel(model, path);
  return { model, path };
}

const activeDownloads = new Map<string, Promise<void>>();

function downloadModel(model: LocalModel, path: string): Promise<void> {
  const existing = activeDownloads.get(path);
  if (existing) return existing;
  const task = downloadFromMirrors(model, path).finally(() => activeDownloads.delete(path));
  activeDownloads.set(path, task);
  return task;
}

async function downloadFromMirrors(model: LocalModel, path: string): Promise<void> {
  const { xfetch } = await import("./services/http");
  const { writeFile, remove } = await import("@tauri-apps/plugin-fs");
  const candidates = model.sourceKind
    ? resolveMirrorUrls(model.url, model.sourceKind, await loadMirrorConfig(), { nasRelativePath: model.mirrorRelativePath })
    : [{ name: "原下载源", url: model.url }];
  const failures: string[] = [];
  for (const mirror of candidates) {
    let buf: Uint8Array;
    try {
      const resp = await xfetch(mirror.url, {
        signal: AbortSignal.timeout(mirrorDownloadPolicy.readTimeoutSec * 1000),
      }, { timeoutMs: null, metadataOnly: true });
      if (!resp.ok) {
        await resp.body?.cancel().catch(() => undefined);
        failures.push(`${mirror.name}（HTTP ${resp.status}）`);
        continue;
      }
      buf = new Uint8Array(await resp.arrayBuffer());
    } catch {
      failures.push(`${mirror.name}（连接失败或下载中断）`);
      continue;
    }
    if (buf.length !== model.size) {
      failures.push(`${mirror.name}（大小不符，期望 ${model.size} 字节，实际 ${buf.length} 字节）`);
      continue;
    }
    if (await sha256Hex(buf) !== model.sha256) {
      failures.push(`${mirror.name}（SHA-256 校验失败）`);
      continue;
    }
    try {
      await writeFile(path, buf);
    } catch {
      await remove(path).catch(() => undefined);
      throw new Error(`模型“${model.displayName}”已通过校验，但保存失败，请检查磁盘空间和目录权限。`);
    }
    return;
  }
  const detail = failures.length ? failures.join("、") : "没有可用的镜像地址";
  throw new Error(`模型“${model.displayName}”下载失败：${detail}。请检查网络或镜像设置后重试。`);
}

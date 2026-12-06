/**
 * 双端同源宿主自动化排版平台桥（Photoshop / CorelDRAW / Illustrator）。
 *
 * 严格遵守双端同步契约（M3）：
 * - 桌面端（Tauri）通过动态导入 `@tauri-apps/api/core` 调用 `host_layout_detect` / `host_layout_execute` / `import_cdr_preview`；
 * - 线上版（Web / NAS）经 `localBridgeClient` 转发至已配对的本机算力引擎；
 * - 无原生且无算力桥环境优雅返回未安装状态或直白中文提示，供上层编排器自动回退离线增强智能对象 PSD。
 */
import { isWebCloudApp } from './env.ts';

/** 支持的目标设计宿主软件标识 */
export type HostTargetAppId = 'photoshop' | 'coreldraw' | 'illustrator';

/** 本机三大设计宿主软件安装可用状态 */
export interface HostAppsStatus {
  photoshop: boolean;
  coreldraw: boolean;
  illustrator: boolean;
}

/** 宿主渐变填充色标定义 */
export interface HostGradientStop {
  offset: number;
  colorHex: string;
}

/** 宿主页面印刷物理尺寸与出血/安全边距规格（原点位于 Trim Box 左上角） */
export interface HostPageSpec {
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  safeMm: number;
  dpi: number;
  colorMode?: 'RGB' | 'CMYK';
}

/** 宿主单层排版元素描述（对齐 Rust `HostElementSpec` camelCase 序列化字段） */
export interface HostElementSpec {
  id: string;
  name: string;
  kind: 'parametric-vector' | 'svg-vector' | 'smart-bitmap' | 'editable-text';
  role: string;
  zIndex: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  opacity?: number;
  shape?: string;
  cornerRadiusMm?: number;
  fillHex?: string;
  gradientStops?: HostGradientStop[];
  strokeHex?: string;
  strokeWidthMm?: number;
  assetPath?: string;
  text?: string;
  fontPostScriptName?: string;
  fontFamily?: string;
  fontSizePt?: number;
  lineHeightRatio?: number;
  letterSpacingEm?: number;
  colorHex?: string;
  align?: string;
  rotationDeg?: number;
}

/** 宿主无损分层排版任务请求 */
export interface HostLayoutJob {
  targetApp: HostTargetAppId;
  title?: string;
  page: HostPageSpec;
  elements: HostElementSpec[];
  outputDocumentPath: string;
  previewPngPath?: string;
  keepOpenInHost?: boolean;
}

/** 宿主无损分层排版交付结果 */
export interface HostLayoutResult {
  targetApp: string;
  documentPath: string;
  previewPngPath?: string;
  bytes: number;
  warnings: string[];
}

const EMPTY_HOST_STATUS: Readonly<HostAppsStatus> = {
  photoshop: false,
  coreldraw: false,
  illustrator: false,
};

function isNativeTauriWindow(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function normalizeHostAppsStatus(raw: unknown): HostAppsStatus {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_HOST_STATUS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    photoshop: obj.photoshop === true,
    coreldraw: obj.coreldraw === true,
    illustrator: obj.illustrator === true,
  };
}

/**
 * 无创探测本机是否已安装 Photoshop / CorelDRAW / Illustrator：
 * - 桌面原生端调用 `host_layout_detect`（仅读 HKCR 注册表，绝不启动 GUI 进程）；
 * - 线上云端若本机算力桥已配对（`paired`），转发 `invokeLocalBridge('host_layout_detect', {})`；
 * - 未配对或离线预览环境安全返回全 `false`，绝不抛异常阻断 UI。
 */
export async function detectHostLayoutApps(): Promise<HostAppsStatus> {
  if (isNativeTauriWindow()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<HostAppsStatus>('host_layout_detect');
      return normalizeHostAppsStatus(res);
    } catch {
      return { ...EMPTY_HOST_STATUS };
    }
  }

  if (isWebCloudApp) {
    try {
      const { getLocalBridgeStatus, invokeLocalBridge } = await import('./localBridgeClient.ts');
      const status = await getLocalBridgeStatus();
      if (status === 'paired') {
        const res = await invokeLocalBridge<HostAppsStatus>('host_layout_detect', {});
        return normalizeHostAppsStatus(res);
      }
    } catch {
      // 算力桥未启动或网络瞬断时静默回退全 false，不干扰界面渲染
    }
    return { ...EMPTY_HOST_STATUS };
  }

  return { ...EMPTY_HOST_STATUS };
}

/**
 * 执行宿主 1:1 无损分层排版任务：
 * - 桌面原生端调用 `invoke('host_layout_execute', { job })`；
 * - 线上云端经已配对本机算力桥调用 `invokeLocalBridge('host_layout_execute', job)`；
 * - 无原生与无算力桥时抛出直白中文提示，供上层编排器在 `'auto'` 模式下自动降级离线增强 PSD。
 */
export async function executeHostLayoutJob(job: HostLayoutJob): Promise<HostLayoutResult> {
  if (isNativeTauriWindow()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<HostLayoutResult>('host_layout_execute', { job });
  }

  if (isWebCloudApp) {
    const { getLocalBridgeStatus, invokeLocalBridge } = await import('./localBridgeClient.ts');
    const status = await getLocalBridgeStatus();
    if (status !== 'paired') {
      throw new Error(
        '当前尚未连接或配对本机算力引擎，无法直接调用本机设计软件排版；请先配对本机算力桥或改用离线增强 PSD 导出。',
      );
    }
    return await invokeLocalBridge<HostLayoutResult>('host_layout_execute', job);
  }

  throw new Error(
    '当前运行环境未连接桌面宿主排版桥，无法直接驱动本机设计软件；请使用桌面版或改用离线增强 PSD 导出。',
  );
}


export type HostLayoutAsset = { id: string; fileName: string; bytes: Uint8Array };
export type StagedHostLayoutAsset = { id: string; assetPath: string; bytes: number };

function asBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

async function pairedBridge() {
  if (!isWebCloudApp) return undefined;
  const bridge = await import('./localBridgeClient.ts');
  return await bridge.getLocalBridgeStatus() === 'paired' ? bridge : undefined;
}

export async function stageHostLayoutAssets(items: HostLayoutAsset[]): Promise<StagedHostLayoutAsset[]> {
  if (!items.length) return [];
  const native = isNativeTauriWindow();
  const bridge = native ? undefined : await pairedBridge();
  if (!native && !bridge) return [];
  for (const { fileName } of items) {
    if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,119}\.(?:svg|png|psd)$/iu.test(fileName)) {
      throw Error('宿主临时素材文件名无效');
    }
  }
  const payload = { items: items.map(({ id, fileName, bytes }) => ({ id, fileName, bytesBase64: asBase64(bytes) })) };
  if (bridge) return bridge.invokeLocalBridge('host_layout_stage_assets', payload);

  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke('host_layout_stage_assets', payload);
  } catch (error) {
    if (!String(error).includes('host_layout_stage_assets') || !/not found|unknown command/i.test(String(error))) throw error;
    const { mkdir, writeFile } = await import('@tauri-apps/plugin-fs');
    const { join, tempDir } = await import('@tauri-apps/api/path');
    const dir = await join(await tempDir(), 'momo-layout-' + crypto.randomUUID());
    await mkdir(dir, { recursive: true });
    return Promise.all(items.map(async ({ id, fileName, bytes }, index) => {
      const assetPath = await join(dir, String(index) + '-' + fileName);
      await writeFile(assetPath, bytes);
      return { id, assetPath, bytes: bytes.length };
    }));
  }
}

export async function importCdrPreview(path: string): Promise<{ dataUrl: string; width: number; height: number; entryName: string }> {
  if (!isNativeTauriWindow()) throw Error('导入 CorelDRAW 预览需要桌面版。');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('import_cdr_preview', { path });
}

export async function saveOrDownloadOfflinePsd(fileName: string, bytes: Uint8Array): Promise<{ savedPath?: string; downloaded: boolean }> {
  if (isNativeTauriWindow()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: fileName, filters: [{ name: 'Photoshop', extensions: ['psd'] }] });
    if (path) return { savedPath: await writeOfflinePsdPath(path, bytes), downloaded: false };
    return { downloaded: false };
  }
  if (typeof document === 'undefined') return { downloaded: false };
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/vnd.adobe.photoshop' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  try { link.click(); }
  finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { downloaded: true };
}

export async function writeOfflinePsdPath(path: string, bytes: Uint8Array): Promise<string | undefined> {
  if (!isNativeTauriWindow()) return undefined;
  const { writeFile } = await import('@tauri-apps/plugin-fs');
  const dest = /\.psd$/i.test(path) ? path : path + '.psd';
  await writeFile(dest, bytes);
  return dest;
}

export async function nativeLayoutOutputPath(fileName: string): Promise<string | undefined> {
  if (!isNativeTauriWindow()) return undefined;
  const { join, tempDir } = await import('@tauri-apps/api/path');
  return join(await tempDir(), fileName);
}

export async function readHostLayoutPreview(path: string): Promise<string> {
  if (!isNativeTauriWindow()) throw Error('当前无法读取宿主预览文件');
  const { readFile } = await import('@tauri-apps/plugin-fs');
  return 'data:image/png;base64,' + asBase64(await readFile(path));
}

export async function upscaleHostLayoutPng(
  bytes: Uint8Array, width: number, height: number, dpi: number, signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; engine: 'pulse' | 'bridge' } | undefined> {
  signal?.throwIfAborted();
  if (isNativeTauriWindow()) {
    const { resolveLocalModel } = await import('../core/localModelRegistry');
    const { model, path: modelPath } = await resolveLocalModel('localsr-photo-s');
    const { invoke, Channel } = await import('@tauri-apps/api/core');
    const { readFile, remove } = await import('@tauri-apps/plugin-fs');
    const taskId = 'layout-sr-' + crypto.randomUUID();
    const outPath = (await nativeLayoutOutputPath(taskId + '.png'))!;
    const cancel = () => { void invoke('enhance_cancel', { taskId }).catch(() => {}); };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      signal?.throwIfAborted();
      await invoke('enhance_upscale', {
        taskId, inputBytes: bytes, outPath, modelPath, onEvent: new Channel(),
        config: {
          scale: model.scale, tileSize: 256, tileOverlap: 24, targetLongEdge: Math.max(width, height) * 4,
          detailWeight: 0, dejpeg: 'off', bitDepth: 8, outputFormat: 'png', outputDpi: dpi, emitAssets: false,
        },
      });
      signal?.throwIfAborted();
      return { bytes: await readFile(outPath), engine: 'pulse' };
    } finally {
      signal?.removeEventListener('abort', cancel);
      await remove(outPath).catch(() => {});
    }
  }
  const bridge = await pairedBridge();
  if (!bridge) return undefined;
  const { requireCloudSpace } = await import('./cloudSession');
  const { uploadCloudAsset, readCloudAsset } = await import('./files');
  const spaceId = requireCloudSpace();
  const assetPath = await uploadCloudAsset(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'layout-source.png', spaceId);
  signal?.throwIfAborted();
  const result = await bridge.requestTransferAndRun(spaceId, assetPath.slice(assetPath.lastIndexOf('/') + 1), 'local_upscale', { scale: 4, format: 'png' });
  signal?.throwIfAborted();
  const output = await readCloudAsset('/api/workspace/' + encodeURIComponent(spaceId) + '/assets/' + encodeURIComponent(result.assetId));
  return { bytes: new Uint8Array(await output.arrayBuffer()), engine: 'bridge' };
}

import type { SaveCfg } from './types';
import { buildFilename, isTauri } from './utils';

export type PsdSaveReceipt = { path: string; fileName: string; storage: 'file' | 'download'; sha256: string; byteLength: number };
export type PsdSavePorts = {
  isNative: boolean; join: (...parts: string[]) => Promise<string>; defaultDirectory: () => Promise<string>;
  exists: (path: string) => Promise<boolean>; mkdir: (path: string) => Promise<void>;
  write: (path: string, bytes: Uint8Array) => Promise<void>; read: (path: string) => Promise<Uint8Array>;
  download: (bytes: Uint8Array, name: string) => string;
};
export async function psdBytesHash(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))), b => b.toString(16).padStart(2, '0')).join('');
}
async function nativePorts(): Promise<PsdSavePorts> {
  const browserDownload = (bytes: Uint8Array, name: string) => {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/vnd.adobe.photoshop' }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click(); return url;
  };
  if (!isTauri) return { isNative: false, download: browserDownload } as PsdSavePorts;
  const fs = await import('@tauri-apps/plugin-fs'), paths = await import('@tauri-apps/api/path');
  return { isNative: true, join: paths.join, defaultDirectory: paths.downloadDir, exists: fs.exists,
    mkdir: path => fs.mkdir(path, { recursive: true }), write: fs.writeFile, read: fs.readFile, download: browserDownload };
}
// 同一秒多份比例共用命名模板时串行选择空闲文件名，不能覆盖已有文件。
let saveTail: Promise<unknown> = Promise.resolve();
export async function savePsdExport(input: { bytes: Uint8Array; title: string; width: number; height: number; onWritten?: (receipt: PsdSaveReceipt) => void }, cfg: SaveCfg,
  assertCurrent: () => void, provided?: PsdSavePorts): Promise<PsdSaveReceipt> {
  const snapshot = { ...cfg }, bytes = new Uint8Array(input.bytes);
  const pending = saveTail.catch(() => {}).then(async () => {
    assertCurrent();
    const ports = provided ?? await nativePorts(); assertCurrent();
    if (![input.width, input.height].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('PSD 保存尺寸无效');
    const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a, divisor = gcd(input.width, input.height);
    const meta = { prompt: input.title, model: 'PSD', size: `${input.width}x${input.height}`, ratio: `${input.width / divisor}x${input.height / divisor}` };
    const name = (n: number) => buildFilename(snapshot.pattern, { ...meta, n }) + '.psd';
    const sha256 = await psdBytesHash(bytes); assertCurrent();
    if (!ports.isNative) {
      const receipt: PsdSaveReceipt = { path: ports.download(bytes, name(1)), fileName: name(1), storage: 'download', sha256, byteLength: bytes.length };
      input.onWritten?.(receipt); return receipt;
    }
    const dir = snapshot.dir || await ports.defaultDirectory(); assertCurrent();
    if (!dir) throw Error('未找到默认保存文件夹，请在设置 → 图片保存中选择文件夹');
    if (!await ports.exists(dir)) { assertCurrent(); await ports.mkdir(dir); } assertCurrent();
    let fileName = name(1), path = await ports.join(dir, fileName); assertCurrent();
    for (let n = 2; await ports.exists(path); n++) {
      assertCurrent(); if (n > 10000) throw Error('同名 PSD 文件过多，请调整保存命名模板');
      fileName = snapshot.pattern.includes('{n}') ? name(n) : name(1).replace(/\.psd$/i, `_${n}.psd`);
      path = await ports.join(dir, fileName); assertCurrent();
    }
    assertCurrent(); await ports.write(path, bytes);
    const receipt: PsdSaveReceipt = { path, fileName, storage: 'file', sha256, byteLength: bytes.length };
    // 写入完成后即记录实际路径；后续取消或读取失败也不能把已写文件遗失。
    input.onWritten?.(receipt); assertCurrent();
    const readback = await ports.read(path); assertCurrent();
    if (readback.length !== bytes.length || await psdBytesHash(readback) !== sha256) throw Error(`PSD 保存后读回不一致，文件保留待检查：${path}`);
    assertCurrent(); return receipt;
  });
  saveTail = pending; return pending;
}

import type { AssetItem, ResizeParams } from './types';
import { targetSize, resampleImage } from './resizeMath';
import { assetToBlob } from './services/assetFiles';
import { useAssets } from './stores/assetStore';
import { sha256Hex } from './vectorRebuild/hash';

type Size = { w: number; h: number };
type Binding = { boardId: string; nodeId: string; slot: string };
type Original = Binding & Size & { assetId: string; parentHash: string };
export type ResizeOrigin = Original & { childHash: string };

function localImage(asset: AssetItem, boardId: string) {
  return asset.kind === 'image' && !asset.deletedAt && asset.boardId === boardId &&
    !asset.externalFile && /^(?:data:image\/|blob:|[A-Za-z]:[\\/]|\/(?!\/))/i.test(asset.path);
}

function stillAvailable(asset: AssetItem, boardId: string) {
  const matches = useAssets.getState().items.filter(item => item.id === asset.id);
  return matches.length === 1 && matches[0].path === asset.path &&
    matches[0].size === asset.size && localImage(matches[0], boardId);
}

async function bytesHash(blob: Blob) {
  return sha256Hex(new Uint8Array(await blob.arrayBuffer()));
}

async function blobSize(blob: Blob): Promise<Size> {
  const bitmap = await createImageBitmap(blob);
  const size = { w: bitmap.width, h: bitmap.height };
  bitmap.close();
  return size;
}

/** An unavailable library copy leaves ordinary resize available. Never read a path from node metadata. */
async function checkedAsset(asset: AssetItem, hash: string, boardId: string, check: () => void) {
  let blob: Blob;
  try {
    blob = await assetToBlob(asset.path, asset.mime);
    if (await bytesHash(blob) !== hash) return;
  } catch {
    check();
    return;
  }
  check();
  if (stillAvailable(asset, boardId)) return blob;
}

function asDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const pngHeader = [137, 80, 78, 71, 13, 10, 26, 10];
async function originalMime(blob: Blob) {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  if (head[0] === 255 && head[1] === 216 && head[2] === 255) return 'image/jpeg';
  if (!pngHeader.every((byte, i) => byte === head[i])) return;
  // An animated PNG has an acTL chunk before its first frame. Do not restore animation into a still node.
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const next = offset + 12 + view.getUint32(offset);
    if (next > bytes.length) return;
    const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (kind === 'acTL') return;
    if (kind === 'IDAT') return 'image/png';
    offset = next;
  }
}

function smallerAtSameAspect(target: Size, parent: Size) {
  return target.w <= parent.w && target.h <= parent.h &&
    (target.w < parent.w || target.h < parent.h) &&
    Math.abs(target.w * parent.h - target.h * parent.w) <= Math.max(parent.w, parent.h) / 2;
}

export async function resizeWithOrigin(src: string, params: ResizeParams, binding: Binding,
  prior: ResizeOrigin | undefined, check: () => void) {
  const response = await fetch(src);
  if (!response.ok) throw Error('无法读取待调整尺寸的图片');
  const input = await response.blob();
  const dims = await blobSize(input);
  let target = targetSize(params, dims.w, dims.h);
  check();
  if (target.w === dims.w && target.h === dims.h) return { dims, target };
  let source = input;
  let master: Original | undefined;
  let asset: AssetItem | undefined;
  let mime: string | undefined;
  const assets = useAssets.getState();
  if (!assets.loaded) await assets.init().catch(() => undefined);
  check();
  const items = useAssets.getState().items.filter(item => localImage(item, binding.boardId));
  if (prior && prior.boardId === binding.boardId && prior.nodeId === binding.nodeId && prior.slot === binding.slot) {
    const candidate = items.find(item => item.id === prior.assetId);
    if (candidate && await bytesHash(input) === prior.childHash) {
      const verified = await checkedAsset(candidate, prior.parentHash, binding.boardId, check);
      if (verified) {
        mime = await originalMime(verified);
        const size = mime && await blobSize(verified).catch(() => undefined);
        if (size && size.w === prior.w && size.h === prior.h) {
          source = verified;
          master = prior;
          asset = candidate;
        }
      }
    }
  }
  // Recheck synchronously at publication too. The user can clear the asset or replace the node during I/O.
  const checkSource = () => {
    check();
    if (asset && !stillAvailable(asset, binding.boardId)) {
      throw new DOMException('原图已移出资产库，尺寸调整已取消', 'AbortError');
    }
  };
  checkSource();
  if (master && params.mode === 'side') target = targetSize(params, master.w, master.h);
  if (master && target.w === master.w && target.h === master.h) {
    const result = await asDataUrl(source.slice(0, source.size, mime));
    return { dims, target, result, restored: true, checkSource };
  }
  if (!master && smallerAtSameAspect(target, dims)) {
    const candidates = items.filter(item => item.size === input.size &&
      (!item.width || item.width === dims.w) && (!item.height || item.height === dims.h));
    if (candidates.length && await originalMime(input)) {
      const parentHash = await bytesHash(input);
      candidates.sort((a, b) => Number(b.nodeId === binding.nodeId) - Number(a.nodeId === binding.nodeId));
      for (const candidate of candidates) {
        if (await checkedAsset(candidate, parentHash, binding.boardId, check)) {
          asset = candidate;
          master = { ...binding, ...dims, parentHash, assetId: candidate.id };
          break;
        }
      }
    }
  }
  const result = await resampleImage(source, target.w, target.h, master ?? dims);
  const origin = master && smallerAtSameAspect(target, master)
    ? { ...master, childHash: await bytesHash(await (await fetch(result)).blob()) } : undefined;
  return { dims, target, result, origin, checkSource };
}

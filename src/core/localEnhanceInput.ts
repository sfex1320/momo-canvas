/** TIFF metadata needed only when the desktop canvas cannot preview a local SR input. */
function tiffHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && (bytes[0] === 73 && bytes[1] === 73 && (bytes[2] === 42 || bytes[2] === 43) && bytes[3] === 0
    || bytes[0] === 77 && bytes[1] === 77 && bytes[2] === 0 && (bytes[3] === 42 || bytes[3] === 43));
}

/** Reading the two scalar tags from the first IFD does not decode or copy picture pixels. */
export function localTiffDimensions(bytes: Uint8Array): { w: number; h: number } | null {
  if (!tiffHeader(bytes) || bytes.length < 8) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = bytes[0] === 73, big = v.getUint16(2, le) === 43;
  const u16 = (p: number) => v.getUint16(p, le);
  const u32 = (p: number) => v.getUint32(p, le);
  // All offsets into a JS byte array fit within 32 bits at the desktop input size limit.
  const u64 = (p: number) => u32(p + (le ? 4 : 0)) ? NaN : u32(p + (le ? 0 : 4));
  if (big && (bytes.length < 16 || u16(4) !== 8 || u16(6) !== 0)) return null;
  const offset = big ? u64(8) : u32(4);
  const countSize = big ? 8 : 2, stride = big ? 20 : 12;
  if (!Number.isFinite(offset) || offset < (big ? 16 : 8) || offset > bytes.length - countSize) return null;
  const count = big ? u64(offset) : u16(offset);
  const first = offset + countSize;
  // TIFF has 16-bit tag IDs; bound both the work and the actual directory byte range.
  if (!Number.isFinite(count) || count > 65536 || count > Math.floor((bytes.length - first - (big ? 8 : 4)) / stride)) return null;
  let w = 0, h = 0;
  for (let i = 0; i < count; i++) {
    const p = first + i * stride, tag = u16(p);
    if (tag !== 256 && tag !== 257) continue;
    if ((big ? u64(p + 4) : u32(p + 4)) !== 1) return null;
    const at = p + (big ? 12 : 8), type = u16(p + 2);
    const value = type === 3 ? u16(at) : type === 4 ? u32(at) : big && type === 16 ? u64(at) : NaN;
    if (!Number.isFinite(value) || value < 1) return null;
    if (tag === 256) {
      if (w) return null;
      w = value;
    } else {
      if (h) return null;
      h = value;
    }
  }
  return w && h ? { w, h } : null;
}

/** A hint for opening the local tool; the runner verifies the actual first IFD before inference. */
export async function localTiffSourceHint(src: string, signal?: AbortSignal): Promise<boolean> {
  signal?.throwIfAborted();
  if (/^data:/i.test(src)) {
    const head = src.slice(0, 256), comma = head.indexOf(',');
    if (comma === -1) return false;
    try {
      const data = head.slice(comma + 1);
      const encoded = /;base64$/i.test(head.slice(0, comma));
      // TIFF data URLs may percent-escape arbitrary binary bytes, including invalid UTF-8.
      const prefix = encoded ? atob(data.slice(0, 8)) : (data.match(/^(?:%[a-f\d]{2}|[^%]){4}/i)?.[0] ?? '')
        .replace(/%([a-f\d]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      return tiffHeader(Uint8Array.from(prefix, c => c.charCodeAt(0)));
    } catch { return false; }
  }
  if (/^blob:/i.test(src)) {
    // Chromium serves blob range requests locally. Do not buffer a whole image just to enable a menu.
    const response = await fetch(src, { headers: { Range: 'bytes=0-3' }, signal });
    if (response.status !== 206 || response.headers.get('content-length') !== '4') {
      await response.body?.cancel();
      return false;
    }
    return tiffHeader(new Uint8Array(await response.arrayBuffer()));
  }
  try {
    const u = new URL(src);
    return (u.hostname === 'asset.localhost' || u.protocol === 'asset:' || u.protocol === 'file:')
      && /\.tiff?$/i.test(decodeURIComponent(u.pathname));
  } catch { return false; }
}

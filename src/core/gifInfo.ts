/** 按 GIF 块结构数帧；压缩像素或注释内偶然出现的图像分隔字节不能算作新帧。 */
export function countGifFrames(bytes: Uint8Array): number | undefined {
  if (bytes.length < 13 || String.fromCharCode(...bytes.subarray(0, 6)) !== 'GIF89a' && String.fromCharCode(...bytes.subarray(0, 6)) !== 'GIF87a') return;
  let at = 13 + (bytes[10] & 0x80 ? 3 * (1 << ((bytes[10] & 7) + 1)) : 0), frames = 0;
  const blocks = () => {
    while (at < bytes.length) { const size = bytes[at++]; if (!size) return true; at += size; if (at > bytes.length) return false; }
    return false;
  };
  while (at < bytes.length) {
    const marker = bytes[at++];
    if (marker === 0x3b) return frames || undefined;
    if (marker === 0x21) { at++; if (!blocks()) return; }
    else if (marker === 0x2c) {
      if (at + 9 > bytes.length) return;
      const packed = bytes[at + 8]; at += 9 + (packed & 0x80 ? 3 * (1 << ((packed & 7) + 1)) : 0);
      at++; if (!blocks()) return; frames++;
    } else return;
  }
}

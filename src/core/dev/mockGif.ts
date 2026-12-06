/** 最小 GIF89a 编码器：固定 3/3/2 位调色板 + GIF LZW，无额外依赖。 */
export function createMockGifEncoder(width: number, height: number, frameMs: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192) throw Error('GIF 帧像素与尺寸不一致');
  const chunks: Uint8Array[] = []; let count = 0, finished = false;
  const out: number[] = [], byte = (v: number) => { out.push(v & 255); }, word = (v: number) => { byte(v); byte(v >> 8); };
  const flush = () => { chunks.push(new Uint8Array(out)); out.length = 0; };
  const text = (s: string) => { for (const c of s) byte(c.charCodeAt(0)); };
  text('GIF89a'); word(width); word(height); byte(0xf7); byte(0); byte(0);
  for (let i = 0; i < 256; i++) { byte(Math.round((i >> 5) * 255 / 7)); byte(Math.round(((i >> 2) & 7) * 255 / 7)); byte(Math.round((i & 3) * 255 / 3)); }
  byte(0x21); byte(0xff); byte(11); text('NETSCAPE2.0'); byte(3); byte(1); word(0); byte(0);
  flush();
  const addFrame = (rgba: Uint8ClampedArray) => {
    if (finished || rgba.length !== width * height * 4) throw Error('GIF 帧像素与尺寸不一致');
    byte(0x21); byte(0xf9); byte(4); byte(4); word(Math.max(2, Math.round(frameMs / 10))); byte(0); byte(0);
    byte(0x2c); word(0); word(0); word(width); word(height); byte(0); byte(8);
    const data: number[] = []; let bits = 0, bitCount = 0, size = 9, next = 258;
    const emit = (code: number) => { bits |= code << bitCount; bitCount += size; while (bitCount >= 8) { data.push(bits & 255); bits >>>= 8; bitCount -= 8; } };
    const palette = (p: number) => (rgba[p] >> 5) << 5 | (rgba[p + 1] >> 5) << 2 | rgba[p + 2] >> 6;
    let dictionary = new Map<number, number>(), prefix = palette(0); emit(256);
    for (let p = 4; p < rgba.length; p += 4) {
      const pixel = palette(p), key = prefix * 256 + pixel, found = dictionary.get(key);
      if (found !== undefined) { prefix = found; continue; }
      emit(prefix);
      // 编码器比解码器的字典快一个条目；在下一次输出前提高码宽。
      if (next >= 1 << size && size < 12) size++;
      if (next < 4096) dictionary.set(key, next++);
      else { emit(256); dictionary = new Map(); size = 9; next = 258; }
      prefix = pixel;
    }
    emit(prefix); if (next >= 1 << size && size < 12) size++; emit(257);
    if (bitCount) data.push(bits & 255);
    for (let p = 0; p < data.length; p += 255) { byte(Math.min(255, data.length - p)); for (let i = p; i < Math.min(p + 255, data.length); i++) byte(data[i]); } byte(0);
    flush(); count++;
  };
  return { addFrame, finish: (): Uint8Array => {
    if (finished || !count) throw Error('GIF 缺少画面或已结束'); finished = true;
    const result = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 1)); let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; } result[offset] = 0x3b; chunks.length = 0;
    return result;
  } };
}
export function encodeMockGif(width: number, height: number, frames: Uint8ClampedArray[], frameMs: number): Uint8Array {
  const encoder = createMockGifEncoder(width, height, frameMs);
  for (const frame of frames) encoder.addFrame(frame);
  return encoder.finish();
}

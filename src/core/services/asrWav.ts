/** whisper.cpp 的统一输入：16kHz、单声道、16 位 PCM。 */
export function encodeAsrWav(samples: Float32Array): Uint8Array {
  if (!samples.length) throw new Error("录音为空");
  if (samples.length > 16000 * 180) throw new Error("本地识别单次录音最多 180 秒，请分段输入");
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const label = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  label(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); label(8, "WAVE");
  label(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); label(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((n, i) => {
    const v = Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
    view.setInt16(44 + i * 2, Math.round(v * (v < 0 ? 32768 : 32767)), true);
  });
  return bytes;
}

export async function prepareAsrWav(audio: Blob): Promise<Uint8Array> {
  if (!audio.size) throw new Error("录音为空");
  if (audio.size > 32 * 1024 * 1024) throw new Error("录音文件超过 32 MB，请分段输入");
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await audio.arrayBuffer());
    if (decoded.duration > 180) throw new Error("本地识别单次录音最多 180 秒，请分段输入");
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000);
    const source = offline.createBufferSource();
    source.buffer = decoded; source.connect(offline.destination); source.start();
    return encodeAsrWav((await offline.startRendering()).getChannelData(0));
  } finally { await context.close(); }
}

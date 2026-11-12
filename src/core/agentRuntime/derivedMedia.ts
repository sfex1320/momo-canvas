import { fetchBytes, localAssetPath } from '../services/assetFiles';
import { readAgentFullVideoDecode } from './videoDecodeHost';

const limit = 128 * 1024 * 1024;
const sha = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), n => n.toString(16).padStart(2, '0')).join('');
export async function hashAgentMediaBytes(src: string, assertCurrent: () => void = () => {}, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted(); assertCurrent();
  const { bytes } = await fetchBytes(src, { maxBytes: limit, assertCurrent });
  signal?.throwIfAborted(); assertCurrent();
  if (!bytes.length || bytes.length > limit) throw Error('媒体文件为空或超过128MiB检查上限');
  const result = await sha(bytes); signal?.throwIfAborted(); assertCurrent(); return result;
}
/** 格式来自文件头，不以扩展名或模型自报的类型作为证明。 */
function formatOf(bytes: Uint8Array): string | undefined {
  const text = (start: number, length: number) => new TextDecoder().decode(bytes.slice(start, start + length));
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE') return 'wav';
  if (text(0, 3) === 'ID3' || bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'mp3';
  if (text(0, 4) === 'OggS') return 'ogg';
  if (text(0, 4) === 'fLaC') return 'flac';
  if (text(4, 4) === 'ftyp') return 'm4a';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  return undefined;
}
export type AgentAudioFacts = { decoded: boolean; format?: string; durationSec?: number; sampleRate?: number; channels?: number; frames?: number; sha256?: string; byteLength?: number; reason?: string };
/** 离线上下文只解码，不连接扬声器；检查完整样本并限制内存，不发请求模型。 */
async function audioFacts(src: string, guard: () => void): Promise<AgentAudioFacts> {
  guard(); const { bytes } = await fetchBytes(src, { maxBytes: limit, assertCurrent: guard }); guard();
  if (!bytes.length || bytes.length > limit) throw Error('音频文件为空或超过128MiB检查上限');
  const format = formatOf(bytes); if (!format) throw Error('无法识别音频文件格式');
  if (typeof OfflineAudioContext === 'undefined') throw Error('当前环境不能解码音频，请在桌面版检查后继续');
  const context = new OfflineAudioContext(1, 1, 48000);
  const decoded = await context.decodeAudioData(new Uint8Array(bytes).buffer); guard();
  if (!Number.isFinite(decoded.duration) || decoded.duration <= 0 || !Number.isSafeInteger(decoded.length) || decoded.length <= 0 || !Number.isSafeInteger(decoded.numberOfChannels) || decoded.numberOfChannels < 1 || decoded.numberOfChannels > 32 || !Number.isFinite(decoded.sampleRate) || decoded.sampleRate <= 0 || decoded.length * decoded.numberOfChannels * 4 > limit) throw Error('音频时长、声道或完整样本不合格');
  if (Math.abs(decoded.duration - decoded.length / decoded.sampleRate) > .002) throw Error('音频时长与解码样本不一致');
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const samples = decoded.getChannelData(channel);
    if (samples.length !== decoded.length) throw Error('音频声道样本不完整');
    for (let i = 0; i < samples.length; i++) {
      if (i && i % 262144 === 0) { guard(); await new Promise<void>(done => setTimeout(done, 0)); }
      if (!Number.isFinite(samples[i])) throw Error('音频含无效样本');
    }
  }
  guard(); const sha256 = await sha(bytes); guard();
  if (sha256 !== await hashAgentMediaBytes(src, guard)) throw Error('解码期间音频文件已变化');
  return { decoded: true, format, durationSec: decoded.duration, sampleRate: decoded.sampleRate, channels: decoded.numberOfChannels, frames: decoded.length, sha256, byteLength: bytes.length };
}
/** 每次交付重新读文件，执行记录只能证明模式与原素材身份，不能替代解码。 */
export async function readAgentMediaFacts(kind: string, source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal, assertCurrent: () => void = () => {}): Promise<Record<string, unknown>> {
  const guard = () => { signal?.throwIfAborted(); assertCurrent(); }; guard();
  try {
    if (outputs.length !== 1 || !outputs[0]?.src) throw Error('媒体检查需要本轮唯一输出');
    if (kind === 'audioGen') return { audioFacts: await audioFacts(outputs[0].src, guard) };
    if (kind !== 'videoDub') throw Error('媒体检查类型未开放');
    const execution = data.mediaExecution as Record<string, unknown> | undefined;
    if (!execution || execution.kind !== 'videoDub' || !['replace', 'mix'].includes(String(data.mode)) || execution.mode !== data.mode || execution.sourceVideo !== source || typeof execution.sourceAudio !== 'string') throw Error('配音方式或原素材与本次执行记录不一致');
    const sourcePath = localAssetPath(source), outputPath = localAssetPath(outputs[0].src);
    if (!sourcePath || !outputPath) throw Error('视频完整检查需要桌面版已保存的本地文件');
    const fullSource = await readAgentFullVideoDecode(sourcePath, guard, signal ?? new AbortController().signal); guard();
    const fullOutput = await readAgentFullVideoDecode(outputPath, guard, signal ?? new AbortController().signal); guard();
    const outputAudio = await audioFacts(outputs[0].src, guard), sourceAudio = await audioFacts(execution.sourceAudio, guard); guard();
    const sourceVideoSha256 = await hashAgentMediaBytes(source, guard, signal), outputSha256 = await hashAgentMediaBytes(outputs[0].src, guard, signal); guard();
    const sourceUnchanged = sourceVideoSha256 === execution.sourceVideoSha256 && sourceVideoSha256 === fullSource.proof.sha256 && sourceAudio.sha256 === execution.sourceAudioSha256;
    const outputCurrent = outputSha256 === execution.outputSha256 && outputSha256 === fullOutput.proof.sha256 && outputSha256 === outputAudio.sha256;
    const dimensionsVerified = fullSource.meta.width === fullOutput.meta.width && fullSource.meta.height === fullOutput.meta.height;
    const durationVerified = Math.abs(fullSource.meta.durationSec - fullOutput.meta.durationSec) <= Math.max(.25, fullSource.meta.durationSec * .02) && Math.abs(outputAudio.durationSec! - fullOutput.meta.durationSec) <= .25;
    const complete = fullOutput.proof.complete === true && fullOutput.proof.audioChecked === true && fullOutput.proof.decodedFrames > 0;
    const productionReady = sourceUnchanged && outputCurrent && dimensionsVerified && durationVerified && complete && outputAudio.decoded;
    return { videoFacts: { width: fullOutput.meta.width, height: fullOutput.meta.height, sourceWidth: fullSource.meta.width, sourceHeight: fullSource.meta.height, durationSec: fullOutput.meta.durationSec }, dubFacts: { productionReady, sourceUnchanged, outputCurrent, dimensionsVerified, durationVerified, audioDecoded: outputAudio.decoded, complete, mode: execution.mode, modeRecorded: true, sourceVideoSha256, sourceAudioSha256: sourceAudio.sha256, outputSha256, audio: outputAudio, reason: productionReady ? undefined : '配音的原素材、输出完整解码、尺寸或时长检查未通过' } };
  } catch (error) {
    guard(); const reason = error instanceof Error ? error.message : '媒体文件检查失败';
    return kind === 'audioGen' ? { audioFacts: { decoded: false, reason } } : { videoFacts: {}, dubFacts: { productionReady: false, reason } };
  }
}

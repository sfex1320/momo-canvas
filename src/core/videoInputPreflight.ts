import type { ModelCard, VideoInputCapability, VideoInputMedia, VideoInputPreflight,CustomProtocol } from "./types";
import { videoFamily, videoMeta } from "./videoMeta";
import { buildOpenAiVideoBody, buildSiliconflowVideoBody, buildZhipuVideoBody,buildCustomVideoVars } from "./services/videoGen";
import {render} from './services/customProto';
import {assertRemotePreset} from './services/remoteSubmitGuard';
import {presetVideoParameters} from './services/videoProtocolParameters';
import { buildArkSeedanceBody, buildDashscopeWanBody, buildGoogleVideoBody } from "./services/videoAdapters";

type InputCard = Pick<ModelCard, "protocol" | "model">;

/** 只调用原纯请求体构造器；不用地址、认证、store、网络或模型。已知custom须完整匹配原内置预设。 */
function requestBody(card: InputCard, media: VideoInputMedia,proto?:CustomProtocol): unknown | undefined {
  if (card.protocol.startsWith("custom:")&&!proto) return undefined;
  // 哨兵与真实用户输入、模型名隔离，防止同 URL/模型字符串误算另一个输入已发送。
  const probeCard: ModelCard = { id: "", role: "video", name: "", baseUrl: "", apiKey: "", model: "momo-input-probe", protocol: card.protocol };
  const req = { prompt: "", ...media };
  if(card.protocol.startsWith('custom:')){assertRemotePreset(proto,card.protocol,'video');const request=presetVideoParameters(proto!,buildCustomVideoVars(probeCard,req));return JSON.parse(render(request.proto.submit.body??'',request.vars));}
  if (card.protocol === "ark") return buildArkSeedanceBody(probeCard, req).body;
  if (card.protocol === "dashscope") return buildDashscopeWanBody(probeCard, req).input;
  if (card.protocol === "google") return buildGoogleVideoBody(probeCard, req).instance;
  if (card.protocol === "zhipu") return buildZhipuVideoBody(probeCard, req).body;
  if (card.protocol === "siliconflow") return buildSiliconflowVideoBody(req, probeCard.model).body;
  // 与 generateVideo 的非 custom/三家官方/智谱/硅基分支完全同源：其余实际走 OpenAI 提交体。
  return buildOpenAiVideoBody(req, probeCard.model, videoFamily(card)).body;
}

const marker = (n: number) => `MOMO_PREFLIGHT_INPUT_${n}_END`;
const dataMarker = (n: number) => `data:image/png;base64,${marker(n)}`;
const has = (body: unknown, n: number) => (JSON.stringify(body) ?? "").includes(marker(n));

/** registry 只展示代码消费情况；家族上限只解释现 runner 的截取规则，绝不称后端支持。 */
export function describeVideoInputCapability(card: InputCard,proto?:CustomProtocol): VideoInputCapability {
  const meta = videoMeta(videoFamily(card));
  const base = { backendVerification: "not-verified" as const, runnerFrameImages: meta.tail ? 2 : 1, runnerReferenceImages: meta.maxRef ?? 0 };
  if (card.protocol.startsWith("custom:")&&!proto) return { ...base, evidence: "unknown-custom", adapter: { firstFrame: "unknown", lastFrame: "unknown", referenceImages: "unknown", video: "unknown", refAudio: "unknown" }, note: "仅知现节点输入选择上限；自定义模板消费能力未知，未调用后端验证，不自动换模型。" };
  const body=(media:VideoInputMedia)=>requestBody(card,media,proto);
  const first = has(body({ image: dataMarker(1) }), 1);
  const urlFirst = has(body({ image: `https://momo.invalid/${marker(1)}` }), 1);
  const refs = body({ refImages: [dataMarker(1), dataMarker(2)] });
  const video = has(body({ video: marker(3) }), 3);
  return {
    ...base, evidence: "request-builder",
    adapter: {
      firstFrame: !first ? "dropped" : urlFirst ? "forwarded" : "data-url-only",
      lastFrame: has(body({ image: dataMarker(1), lastFrame: dataMarker(2) }), 2) ? "forwarded" : "dropped",
      referenceImages: has(refs, 2) ? "all-forwarded" : has(refs, 1) ? "first-only" : "dropped",
      video: !video ? "dropped" : has(body({ image: dataMarker(1), video: marker(3) }), 3) ? "forwarded" : "image-conflict",
      refAudio: has(body({ refAudio: marker(4) }), 4) ? "forwarded" : "dropped",
    },
    note: card.protocol === "custom:preset-apimart-video" ? "APIMart 内置请求会按首帧、尾帧顺序发送显式双帧；参考图只取首图，第二张及后续不会发送，自主执行预检会拒绝参考图模式。仅说明本地请求构造，后端接受情况未验证；不自动换模型或模式。" : "仅依据当前 runner 与实际请求体构造器；forwarded 不证明后端接受字段或参考模式，均待真实验证。不自动换模型或模式。",
  };
}

/** strict 专用：全部已连接输入须被现执行路径保留；已知静默截断/降模式在账本提交前拒绝。 */
export function prepareStrictVideoInputs(card: InputCard, input: VideoInputPreflight,proto?:CustomProtocol): VideoInputMedia {
  const { images, videos, audios } = input;
  for (const values of [images, videos, audios]) if (values.some(v => typeof v !== "string" || !v.trim())) throw Error("自主视频预检：存在空媒体输入，请先核对来源");
  const cap = describeVideoInputCapability(card,proto);
  const ref = input.refMode === "reference";
  if (ref && !cap.runnerReferenceImages) throw Error("自主视频预检：当前节点执行路径未实现参考图模式，禁止自动退回首尾帧模式");
  if (ref && !images.length) throw Error("自主视频预检：参考图模式缺少图片输入");
  const frameLimit = input.useTail === false ? 1 : cap.runnerFrameImages;
  const limit = ref ? cap.runnerReferenceImages : frameLimit;
  if (images.length > limit) throw Error(`自主视频预检：当前执行路径最多消费 ${limit} 张${ref ? "参考" : "首尾帧"}图片，实际 ${images.length} 张，禁止静默截取`);
  if (videos.length > 1 || audios.length > 1) throw Error("自主视频预检：当前执行路径只消费首个视频和首个音频，禁止静默截取多个输入");
  if (ref && cap.adapter.referenceImages !== "all-forwarded" && cap.adapter.referenceImages !== "unknown") throw Error("自主视频预检：当前协议请求体仅发送首图，未实现参考图模式，禁止静默降为首帧");
  const media: VideoInputMedia = { image: ref ? undefined : images[0], lastFrame: !ref && frameLimit > 1 ? images[1] : undefined, refImages: ref ? [...images] : undefined, video: videos[0], refAudio: audios[0] };
  if (cap.evidence === "unknown-custom") return media;
  let n = 0;
  const required: Array<{ n: number; label: string }> = [];
  const marked = (source: string, label: string) => { const id = ++n; required.push({ n: id, label }); return source.startsWith("data:") ? dataMarker(id) : `https://momo.invalid/${marker(id)}`; };
  const probe: VideoInputMedia = {
    image: media.image ? marked(media.image, "首帧") : undefined,
    lastFrame: media.lastFrame ? marked(media.lastFrame, "尾帧") : undefined,
    refImages: media.refImages?.map((v, i) => marked(v, `参考图 ${i + 1}`)),
    video: media.video ? marked(media.video, "参考视频") : undefined,
    refAudio: media.refAudio ? marked(media.refAudio, "参考音频") : undefined,
  };
  const body = requestBody(card, probe,proto);
  const dropped = required.filter(item => !has(body, item.n));
  if (dropped.length) throw Error(`自主视频预检：当前协议请求体不发送${dropped.map(item => item.label).join("、")}，请核对模式或输入；禁止静默忽略`);
  return media;
}

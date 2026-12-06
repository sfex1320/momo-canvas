import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFile } from "node:fs/promises";

// 真正 bundle 三个生产模块；只隔离持久化、模型、浏览器与 Tauri 宿主，不实现另一套时间线。
const require = createRequire(process.env.MOMO_DIRECTOR_TEST_ROOT ? path.join(process.env.MOMO_DIRECTOR_TEST_ROOT, "package.json") : import.meta.url);
const { build } = createRequire(require.resolve("vite/package.json"))("esbuild");
const root = path.resolve(process.env.MOMO_DIRECTOR_TEST_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const renderSource = process.env.MOMO_DIRECTOR_RENDER_SOURCE;
const q = globalThis.__directorP1Qa = { items: [], project: null, native: [], browser: [], desktop: true };
const mocks = {
  "./stores/directorStore": "export const useDirector={getState:()=>({mediaTool:{},getById:id=>globalThis.__directorP1Qa.project?.id===id?globalThis.__directorP1Qa.project:undefined,updateProject:(id,patch)=>{const q=globalThis.__directorP1Qa;if(q.project.id===id)q.project={...q.project,...patch};}})};",
  "./stores/assetStore": "export const useAssets={getState:()=>({items:globalThis.__directorP1Qa.items})};",
  "./utils": "export const isTauri=true;export const errMsg=e=>String(e);export const uid=()=>\"new-take\";",
  "./services/llm": "export const chatOnce=()=>{throw Error('测试禁止调用模型');};",
  "./studio/h3Chat": "export const chatH3Once=()=>{throw Error('时间线测试禁止调用模型');};",
  "./stores/settingsStore": "export const resolveModelCard=()=>{throw Error('测试禁止读取模型配置');};",
  "./studio/videoSpec": "export const parseVideoSpecFromSegment=()=>({});",
  "./studio/h3Bilingual": "export const h3PatchForSegment=()=>({});",
  "./studio/h3BilingualCore": "export const parseH3PromptBody=()=>({});",
  "./segmentParse": "export const parseSegmentTitle=()=>({});export const countPromptSegments=()=>0;export const collectSegmentMarks=()=>[];",
  "./stores/skillStore": "export const useSkills={getState:()=>({skills:[]})};",
  "./stores/uiStore": "export const pushError=()=>{};export const useUi={getState:()=>({})};",
  "./skillEngine": "export const SKILL_REFERENCE_BUDGET_CHARS=32000;export const prepareSkillReferences=()=>{throw Error('时间线测试禁止读取Skill参考');};",
  "./studio/skillRoute": "export const planningSkillSystem=()=>'';export const routeSkillBindings=()=>{throw Error('时间线测试禁止编译提示词');};export const routeCtxOfRecipe=()=>({engine:'local'});",
  "./studio/h3Validation": "export const h3ReferenceSnapshot=()=>{throw Error('时间线测试禁止读取参考');};",
  "./services/comfy": "export const isVideoLoaderClass=()=>false;export const isAudioLoaderClass=()=>false;export const isImageLoaderClass=ct=>/loadimage/i.test(ct);",
  "./directorRefs": "export const resolveSlotImages=()=>{throw Error('测试禁止读取媒体');};export const refsNoteFromSnapshot=()=>'';",
  "./directorContinuity": "export const storySegments=p=>p.scenes.flatMap(s=>s.segments);export const markStaleCapsules=()=>{};",
  "./studio/microRef": "export const ensureMicroReference=()=>{throw Error('测试禁止提取媒体');};",
  "./videoEdit": "export const concatVideos=async urls=>{globalThis.__directorP1Qa.browser.push(urls);return 'blob:preview';};",
  "@tauri-apps/api/core": "export class Channel{};export const invoke=async(name,args)=>{globalThis.__directorP1Qa.native.push({name,args});const q=globalThis.__directorP1Qa;await q.nativeHook?.(name,args);if(args.plan?.contractProbe){if(q.probeError)throw Error(q.probeError);return {outPath:args.outPath,durationSec:0,pieceClockVersion:q.probeVersion,editingBundleVersion:q.bundleProbeVersion};}return {outPath:args.outPath,durationSec:q.returnDuration,pieceClockVersion:q.resultVersion,editingBundleVersion:args.plan?.retainPieces?1:undefined,editingBundle:q.bundleReceipt};};",
};
const built = await build({
  stdin: { contents: "export * from './src/core/directorEngine';export * from './src/core/directorTimeline';export * from './src/core/directorRender';", resolveDir: root },
  bundle: true, platform: "node", format: "cjs", write: false, logLevel: "silent",
  plugins: [{ name: "导演时间线宿主隔离", setup(b) {
    if (renderSource) b.onLoad({ filter: /[\\/]directorRender\.ts$/ }, async a => ({ contents: await readFile(renderSource, "utf8"), loader: "ts", resolveDir: path.dirname(a.path) }));
    b.onResolve({ filter: /.*/ }, a => Object.hasOwn(mocks, a.path) ? { path: a.path, namespace: "host" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "host" }, a => ({ contents: mocks[a.path], loader: "js" }));
  } }],
});
const module = { exports: {} };
new Function("module", "exports", "require", built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const nativeRender = () => q.native.find(x => x.name === "media_render" && !x.args.plan?.contractProbe).args;
const segment = (id, patch = {}) => ({ id, sceneId: "scene", summary: id, durationSec: 3, dialogue: [], shots: [], approvedTakeId: `take-${id}`, takes: [{ id: `take-${id}`, segmentId: id, kind: "video", target: "clip", status: "done", assetId: `asset-${id}`, promptSnapshot: "prompt", createdAt: 1 }], ...patch });
const project = (segments, patch = {}) => ({ id: "project", nodeId: "node", boardId: "board", name: "回归项目", createdAt: 1, updatedAt: 1, targetDurationSec: 6, aspect: "16:9", script: "", characters: [], recipes: [], globalSlots: [], timeline: [], scenes: [{ id: "scene", location: "室内", segments }], ...patch });
const asset = (id, patch = {}) => ({ id: `asset-${id}`, kind: "video", path: `G:/media/${id}.mp4`, createdAt: 1, ...patch });
const report = (patch = {}) => ({ takeId: "take-a", segmentId: "a", assetId: "asset-a", probedAt: 10, durationSec: 2.25, ...patch });
const renderPlan = (patch = {}) => ({ clips: [{ path: "G:/media/input.mp4", inSec: 0, outSec: 3, durSec: 3, volume: 1, muted: false }], audio: [], titles: [], srt: "", width: 640, height: 360, fps: 30, fit: "contain", totalSec: 3, assetCount: 1, ...patch });
let passed = 0, failed = 0;
async function check(name, run) {
  try { q.items = []; q.native = []; q.browser = []; q.probeVersion = 1; q.resultVersion = 1; q.probeError = undefined; q.nativeHook = undefined; q.bundleProbeVersion = 1; q.bundleReceipt = undefined; await run(); passed++; console.log(`通过：${name}`); }
  catch (error) { failed++; console.error(`失败：${name}\n${error.stack}`); }
}

try {
  if (process.env.MOMO_DIRECTOR_TEST_MODE !== "bundle") {
  await check("时间线只接受完成的视频 clip 且必须有资产 ID", () => {
    const a = segment("a"), variants = [
      segment("image", { takes: [{ ...a.takes[0], id: "take-image", kind: "image", target: "storyboard" }] }),
      segment("frame", { takes: [{ ...a.takes[0], id: "take-frame", target: "firstFrame" }] }),
      segment("pending", { takes: [{ ...a.takes[0], id: "take-pending", status: "running" }] }),
      segment("noasset", { takes: [{ ...a.takes[0], id: "take-noasset", assetId: undefined }] }),
    ];
    assert.deepEqual(api.deriveTimeline(project([a, ...variants])).map(e => e.segmentId), ["a"]);
  });
  await check("采用图片的原有语义保留，但重建持久时间线不能混入图片", () => {
    const a = segment("a"); a.takes[0] = { ...a.takes[0], kind: "image", target: "storyboard" }; a.approvedTakeId = null;
    q.project = project([a]); api.approveTake("project", "a", "take-a");
    assert.equal(q.project.scenes[0].segments[0].approvedTakeId, "take-a");
    assert.equal(q.project.scenes[0].segments[0].takes[0].approved, true);
    assert.deepEqual(q.project.timeline, []);
  });
  await check("同 Take/资产的最新有效探测时长替代计划时长", () => {
    const p = project([segment("a")], { qualityReports: [report({ durationSec: 1.5 }), report({ probedAt: 20, durationSec: 2.75 })] });
    assert.equal(api.deriveTimeline(p)[0].durationSec, 2.75);
    q.project = p; api.rebuildTimeline("project"); assert.equal(q.project.timeline[0].durationSec, 2.75);
  });
  await check("错来源、损坏、非有限及非正数时长不能污染时间线", () => {
    const bad = [report({ takeId: "other" }), report({ segmentId: "other" }), report({ assetId: "old" }), report({ corrupt: true }), ...[0, -1, NaN, Infinity].map(durationSec => report({ durationSec }))];
    assert.equal(api.deriveTimeline(project([segment("a")], { qualityReports: bad }))[0].durationSec, 3);
  });
  await check("较新的损坏探测不覆盖同资产有效时长", () => {
    assert.equal(api.deriveTimeline(project([segment("a")], { qualityReports: [report(), report({ probedAt: 30, corrupt: true, durationSec: 8 })] }))[0].durationSec, 2.25);
  });
  for (const [name, override] of [
    ["负入点", { inSec: -1 }], ["出点越界", { outSec: 3.1 }], ["反向裁切", { inSec: 2, outSec: 1 }],
    ["零时长裁切", { inSec: 1, outSec: 1 }], ["入点越界", { inSec: 4 }], ["非有限入点", { inSec: NaN }], ["非有限出点", { outSec: Infinity }],
  ]) await check(`裁切拒绝${name}`, () => {
    assert.throws(() => api.buildPostTimeline(project([segment("a")], { postTimeline: { clipOverrides: { a: { segmentId: "a", ...override } }, titleCards: [], subtitles: [], fit: "contain" } })), /入出点|裁切|时长/);
  });
  await check("有效短裁切不被凭空补成 0.1 秒，后续视频与配音同源对齐", () => {
    const p = project([segment("a"), segment("b")], { qualityReports: [report()], postTimeline: { clipOverrides: { a: { segmentId: "a", inSec: 1, outSec: 1.05 } }, titleCards: [], subtitles: [], fit: "contain" }, audioTracks: [{ id: "dialogue", kind: "dialogue", segmentId: "b", text: "台词", assetId: "audio" }] });
    const view = api.buildPostTimeline(p);
    assert.ok(Math.abs(view.clips[0].durSec - 0.05) < 1e-8);
    assert.ok(Math.abs(view.clips[1].startSec - 0.05) < 1e-8);
    assert.ok(Math.abs(view.audio[0].startSec - 0.05) < 1e-8);
  });
  await check("未采用、失踪 Take、非完成或错类型、无资产逐段进入 missing", () => {
    const variants = [segment("unapproved", { approvedTakeId: null }), segment("missing", { takes: [] })];
    for (const [id, patch] of [["image", { kind: "image", target: "storyboard" }], ["frame", { target: "firstFrame" }], ["running", { status: "running" }], ["noasset", { assetId: undefined }]]) {
      const s = segment(id); s.takes[0] = { ...s.takes[0], ...patch }; variants.push(s);
    }
    const built = api.buildRenderPlan(project(variants)); assert.equal(built.missing.length, 6); assert.equal(built.plan.clips.length, 0);
  });
  await check("删除/失踪/空路径/非视频资产全部报告，旧预览仍返回其余视频", () => {
    q.items = [asset("ok"), asset("deleted", { deletedAt: 2 }), asset("empty", { path: "" }), asset("wrong", { kind: "image" })];
    const built = api.buildRenderPlan(project(["ok", "deleted", "empty", "wrong", "absent"].map(id => segment(id))));
    assert.equal(built.missing.length, 4); assert.equal(built.plan.clips.length, 1); assert.equal(built.plan.clips[0].path, "G:/media/ok.mp4");
  });
  await check("未静音音轨缺 ID、资产、路径或资产已删除都必须报告，静音轨可忽略", () => {
    q.items = [asset("a"), asset("audio-empty", { kind: "audio", path: "" }), asset("audio-deleted", { kind: "audio", deletedAt: 2 })];
    const tracks = [
      { id: "no-id", kind: "music", text: "" }, { id: "absent", kind: "dialogue", segmentId: "a", text: "台词", assetId: "absent" },
      { id: "empty", kind: "music", text: "", assetId: "asset-audio-empty" }, { id: "deleted", kind: "music", text: "", assetId: "asset-audio-deleted" },
      { id: "muted", kind: "music", text: "", muted: true },
    ];
    assert.equal(api.buildRenderPlan(project([segment("a")], { audioTracks: tracks })).missing.length, 4);
  });
  await check("可用视频、配音及实测时长仍构建完整渲染计划", () => {
    q.items = [asset("a"), asset("b"), asset("audio", { kind: "audio", path: "G:/media/dialogue.wav" })];
    const p = project([segment("a"), segment("b")], { qualityReports: [report()], audioTracks: [{ id: "dialogue", kind: "dialogue", segmentId: "b", text: "台词", assetId: "asset-audio" }] });
    const built = api.buildRenderPlan(p); assert.deepEqual(built.missing, []); assert.equal(built.plan.clips[0].durSec, 2.25); assert.equal(built.plan.audio[0].atSec, 2.25);
  });
  const titled = (cards, tracks, subtitles = []) => project([segment("a"), segment("b")], {
    postTimeline: { clipOverrides: {}, titleCards: cards, subtitles, fit: "contain" }, audioTracks: tracks,
  });
  const card = (atSec, durSec = 2) => ({ id: "card-" + atSec, kind: "black", atSec, durSec });
  const bound = (segmentId, patch = {}) => ({ id: "voice-" + segmentId, kind: "dialogue", segmentId, text: "第二镜台词", assetId: "asset-audio", ...patch });
  const titleAssets = () => { q.items = [asset("a"), asset("b"), asset("audio", { kind: "audio", path: "G:/media/dialogue.wav" })]; };
  await check("片头和镜头边界插卡累计后，原render参数与自动SRT共用最终时间", async () => {
    titleAssets();
    const p = titled([card(0), card(3, 1), card(3, 0.5)], [bound("b")]);
    const plan = api.buildRenderPlan(p).plan;
    assert.equal(plan.audio[0].atSec, 6.5);
    assert.match(plan.srt, /00:00:06,500 --> 00:00:08,000/);
    assert.equal(api.buildSrt(api.buildPostTimeline(p)), plan.srt);
    q.returnDuration = plan.totalSec; await api.renderToMp4(plan, "G:/export/titles.mp4");
    assert.equal(nativeRender().plan.audio[0].atSec, 6.5);
    assert.equal(nativeRender().plan.srt, plan.srt);
  });
  await check("前段片内插卡不跨后段绑定区间，后段音轨与字幕正确后移", () => {
    titleAssets(); const plan = api.buildRenderPlan(titled([card(1)], [bound("b")])).plan;
    assert.equal(plan.audio[0].atSec, 5); assert.match(plan.srt, /00:00:05,000 --> 00:00:06,500/);
  });
  await check("插卡不修改手写SRT与全局绝对音轨，原直接render绝对atSec保持", async () => {
    titleAssets(); const p = titled([card(0)], [{ id: "global", kind: "music", text: "", assetId: "asset-audio" }], [{ id: "sub", startSec: 0.25, endSec: 1.25, text: "显式时码" }]);
    const plan = api.buildRenderPlan(p).plan; assert.equal(plan.audio[0].atSec, 0);
    assert.match(plan.srt, /00:00:00,250 --> 00:00:01,250/);
    const direct = renderPlan({ audio: [{ path: "G:/media/dialogue.wav", atSec: 4.25, volume: 1, muted: false }] });
    await api.renderToMp4(direct, "G:/export/absolute.mp4"); assert.equal(nativeRender().plan.audio[0].atSec, 4.25);
  });
  await check("片内插卡的绑定音轨携带源时钟，原native参数不假定音轨终点", async () => {
    titleAssets(); const p = titled([card(1)], [bound("a", { text: "", kind: "music" })]);
    const plan = api.buildRenderPlan(p).plan; assert.equal(plan.pieceClock, true);
    assert.equal(plan.audio[0].sourceClipIndex, 0); assert.equal(plan.audio[0].sourceStartSec, 0);
    assert.equal(plan.audio[0].atSec, 0); assert.equal(plan.audio[0].sourceEndSec, undefined);
    q.returnDuration = plan.totalSec; await api.renderToMp4(plan, "G:/export/split.mp4");
    assert.equal(nativeRender().plan.pieceClock, true);
    assert.equal(nativeRender().plan.audio[0].sourceClipIndex, 0);
    assert.equal(nativeRender().plan.audio[0].sourceStartSec, 0);
  });
  await check("自动字幕按插卡拆cue并传原源时码，静音仍保留；手写绝对字幕不改", async () => {
    titleAssets(); const p = titled([card(1)], [bound("a", { muted: true, text: "较长的绑定片段对白字幕" })]);
    const plan = api.buildRenderPlan(p).plan;
    assert.match(plan.srt, /00:00:00,000 --> 00:00:01,000/); assert.match(plan.srt, /00:00:03,000 -->/);
    assert.equal(api.buildSrt(api.buildPostTimeline(p)), plan.srt);
    assert.equal(plan.sourceCues.length, 1); assert.deepEqual(Object.keys(plan.sourceCues[0]).sort(), ["clipIndex", "endSec", "startSec", "text"]);
    assert.equal(plan.sourceCues[0].startSec, 0); assert.equal(plan.sourceCues[0].clipIndex, 0);
    q.returnDuration = plan.totalSec; await api.renderToMp4(plan, "G:/export/cues.mp4"); assert.deepEqual(nativeRender().plan.sourceCues, plan.sourceCues);
    p.postTimeline.subtitles = [{ id: "explicit", startSec: 2, endSec: 2.5, text: "显式" }];
    const manual = api.buildRenderPlan(p).plan; assert.match(manual.srt, /00:00:02,000 --> 00:00:02,500/); assert.equal(manual.sourceCues, undefined);
  });
  await check("Rust近边界不切片的插卡位置与短字幕结束边界保持一致", () => {
    titleAssets(); const plan = api.buildRenderPlan(titled([card(0.02)], [bound("a", { muted: true, text: "短句" }), bound("b")])).plan;
    assert.equal(plan.audio[0].atSec, 5); assert.match(plan.srt, /00:00:00,000 --> 00:00:01,500/);
    assert.match(plan.srt, /00:00:05,000 --> 00:00:06,500/);
    const edge = api.buildRenderPlan(titled([card(3)], [bound("a", { muted: true, text: "这段自动字幕必须到镜头尾部结束才行" })])).plan;
    assert.match(edge.srt, /00:00:00,000 --> 00:00:03,000/);
  });
  await check("新piece时钟计入0.1秒子段补长，原无卡与全局绝对路径保持", () => {
    titleAssets(); const p = titled([card(0.06)], [bound("b")]); const plan = api.buildRenderPlan(p).plan;
    assert.equal(plan.pieceClock, true); assert.ok(Math.abs(plan.audio[0].atSec - 5.04) < 1e-10);
    assert.ok(Math.abs(plan.totalSec - 8.04) < 1e-10); assert.match(plan.srt, /00:00:05,040 -->/);
    p.audioTracks = [{ id: "global", kind: "music", text: "", assetId: "asset-audio" }]; p.postTimeline.subtitles = [{ id: "explicit", startSec: 0, endSec: 0.2, text: "绝对时码" }];
    const absolute = api.buildRenderPlan(p).plan; assert.equal(absolute.audio[0].atSec, 0); assert.equal(absolute.pieceClock, undefined);
    p.postTimeline.titleCards = []; p.postTimeline.clipOverrides = { a: { segmentId: "a", inSec: 0, outSec: 0.06 } };
    p.audioTracks = [bound("b")]; assert.equal(api.buildRenderPlan(p).plan.audio[0].atSec, 0.06);
  });
  await check("裁短片与后续插卡仍传完整未知音轨源时钟，durationMs不作媒体长度", () => {
    titleAssets(); q.items.find(a => a.id === "asset-audio").durationMs = 1;
    const p = titled([card(0.5)], [bound("a", { kind: "music", text: "" })]);
    p.postTimeline.clipOverrides = { a: { segmentId: "a", inSec: 0, outSec: 0.5 } };
    const plan = api.buildRenderPlan(p).plan; assert.equal(plan.audio[0].sourceStartSec, 0); assert.equal(plan.audio[0].sourceClipIndex, 0);
    assert.equal(plan.audio[0].sourceEndSec, undefined); assert.equal(plan.clips[0].durSec, 0.5);
    p.postTimeline.clipOverrides = {}; p.postTimeline.titleCards = [card(6)];
    assert.equal(api.buildRenderPlan(p).plan.audio[0].sourceStartSec, 0);
  });
  await check("新源时钟字段缺失配对、错片段、非有限、字幕超限均在native前拒绝", async () => {
    const audio = { path: "G:/media/voice.wav", atSec: 0, volume: 1, muted: false, sourceClipIndex: 0, sourceStartSec: 0 };
    const variants = [renderPlan({ audio: [audio] }), renderPlan({ pieceClock: true, audio: [{ ...audio, sourceClipIndex: 9 }] }), renderPlan({ pieceClock: true, audio: [{ ...audio, sourceStartSec: NaN }] }), renderPlan({ pieceClock: true, audio: [{ ...audio, sourceStartSec: undefined }] }), renderPlan({ pieceClock: true, sourceCues: Array.from({length: 257}, () => ({ clipIndex: 0, startSec: 0, endSec: 1, text: "字幕" })) })];
    for (const bad of variants) await assert.rejects(api.renderToMp4(bad, "G:/export/invalid-clock.mp4"), /时钟|片段|字幕|范围|数量/);
    assert.equal(q.native.length, 0);
    await api.renderToMp4(renderPlan(), "G:/export/legacy.mp4"); assert.equal(nativeRender().plan.pieceClock, undefined); assert.equal(nativeRender().plan.audio.length, 0);
  });
  const aliases = [
    ["大小写和斜杠", "G:\\Media\\Shot.MP4", "g:/media/shot.mp4"],
    ["点与上级目录", "G:/Media/Shot.mp4", "g:/media/sub/.././shot.mp4"],
    ["file URL", "G:/Media/Shot Name.mp4", "file:///g:/media/shot%20name.mp4"],
    ["UNC", "\\\\Server\\Share\\Shot.mp4", "//server/share/sub/../shot.mp4"],
    ["扩展 Windows 路径", "\\\\?\\G:\\Media\\Shot.mp4", "g:/media/shot.mp4"],
    ["扩展 UNC 路径", "\\\\?\\UNC\\Server\\Share\\Shot.mp4", "//server/share/shot.mp4"],
  ];
  for (const [name, input, output] of aliases) await check(`native 前拒绝${name}等价的输入输出路径`, async () => {
    await assert.rejects(api.renderToMp4(renderPlan({ clips: [{ path: input, inSec: 0, outSec: 3, durSec: 3, volume: 1, muted: false }] }), output), /输入|覆盖|同一|相同/);
    assert.equal(q.native.length, 0);
  });
  await check("输出与音轨或标题图片同路径也必须在 native 前拒绝", async () => {
    for (const patch of [{ audio: [{ path: "G:/media/input.wav", atSec: 0, volume: 1, muted: false }] }, { titles: [{ kind: "image", atSec: 0, durSec: 1, imagePath: "G:/media/title.png" }] }]) {
      const output = patch.audio ? "g:/media/input.wav" : "g:/media/title.png";
      await assert.rejects(api.renderToMp4(renderPlan(patch), output), /输入|覆盖|同一|相同/);
    }
    assert.equal(q.native.length, 0);
  });
  await check("空视频时间线不能进入 native 渲染", async () => {
    await assert.rejects(api.renderToMp4(renderPlan({ clips: [] }), "G:/export/out.mp4"), /片段|视频|时间线/); assert.equal(q.native.length, 0);
  });
  await check("不同输出路径仍调用 native 并保留输入与请求参数", async () => {
    const result = await api.renderToMp4(renderPlan(), "G:/export/out.mp4");
    assert.equal(result.path, "G:/export/out.mp4"); assert.equal(q.native.length, 1); assert.equal(q.native[0].name, "media_render"); assert.equal(nativeRender().plan.clips[0].path, "G:/media/input.mp4");
    assert.ok(q.native[0].args.onEvent, "实际Rust media_render要求onEvent通道，不能遗漏");
  });
  await check("piece时钟先发零素材空路径握手，再核真实回执版本", async () => {
    const plan = renderPlan({ pieceClock: true }); q.returnDuration = 3.12;
    await api.renderToMp4(plan, "G:/export/clock.mp4", undefined, "clock-version");
    assert.equal(q.native.length, 2); const probe = q.native[0].args;
    assert.equal(probe.outPath, ""); assert.equal(probe.plan.contractProbe, true);
    assert.deepEqual(probe.plan.clips, []); assert.deepEqual(probe.plan.audio, []); assert.deepEqual(probe.plan.titles, []);
    assert.equal(probe.plan.srt, null); assert.equal(plan.totalSec, 3.12);
    q.native = []; q.resultVersion = undefined;
    await assert.rejects(api.renderToMp4(renderPlan({ pieceClock: true }), "G:/export/bad-receipt.mp4"), /版本|契约/);
  });
  await check("旧Rust拒绝或错误握手版本禁止实际素材提交", async () => {
    for (const version of [undefined, 0, 2, "1"]) {
      q.native = []; q.probeVersion = version;
      await assert.rejects(api.renderToMp4(renderPlan({ pieceClock: true }), "G:/export/old-native.mp4"), /版本|契约/);
      assert.equal(q.native.length, 1); assert.equal(q.native[0].args.outPath, ""); assert.deepEqual(q.native[0].args.plan.clips, []);
    }
    q.native = []; q.probeError = "输出路径必须是绝对路径";
    await assert.rejects(api.renderToMp4(renderPlan({ pieceClock: true }), "G:/export/old-native.mp4"), /路径|版本|契约/);
    assert.equal(q.native.length, 1);
  });
  await check("握手期间取消禁止随后提交且finally释放本次任务", async () => {
    let release, started; const seen = new Promise(r => { started = r; });
    q.nativeHook = (name, args) => args.plan?.contractProbe ? new Promise(r => { release = r; started(); }) : undefined;
    const run = api.renderToMp4(renderPlan({ pieceClock: true }), "G:/export/canceled.mp4", undefined, "cancel-during-probe");
    await Promise.race([seen, run.then(() => { throw Error("未发契约握手"); })]); await api.cancelRender("cancel-during-probe"); release();
    await assert.rejects(run, /取消/); assert.equal(q.native.filter(x => x.name === "media_render" && !x.args.plan.contractProbe).length, 0);
    q.nativeHook = undefined; q.native = []; q.returnDuration = 3;
    await api.renderToMp4(renderPlan({ pieceClock: true }), "G:/export/reuse-id.mp4", undefined, "cancel-during-probe");
    assert.equal(q.native.length, 2);
  });
  }
  if (process.env.MOMO_DIRECTOR_TEST_MODE === "bundle") {
    const bundle = () => ({schemaVersion:1,directory:"G:/export/momo_editing_test",manifestPath:"G:/export/momo_editing_test/manifest.json",totalSec:3,pieces:[{path:"G:/export/momo_editing_test/piece_0000.mp4",atSec:0,durSec:3,sourceKind:"clip",sourceIndex:0,sourceStartSec:0,sourceEndSec:3,bytes:123,sha256:"a".repeat(64)}],audioStems:[]});
    await check("显式选项启用原piece钟及bundle能力握手并返回回执",async()=>{q.returnDuration=3;q.bundleReceipt=bundle();const r=await api.renderToMp4(renderPlan(),"G:/export/bundle.mp4",undefined,"bundle",{retainPieces:true});assert.equal(q.native.length,2);assert.equal(nativeRender().plan.pieceClock,true);assert.equal(nativeRender().plan.retainPieces,true);assert.deepEqual(r.editingBundle,bundle());});
    await check("旧v1缺bundle能力在真实素材提交前拒绝",async()=>{for(const version of [undefined,0,2,"1"]){q.native=[];q.bundleProbeVersion=version;await assert.rejects(api.renderToMp4(renderPlan(),"G:/export/bundle.mp4",undefined,"old",{retainPieces:true}),/工程|bundle|版本|契约/);assert.equal(q.native.length,1);assert.deepEqual(q.native[0].args.plan.clips,[]);}});
    await check("不传选项保留旧调用且不携带retainPieces",async()=>{const r=await api.renderToMp4(renderPlan(),"G:/export/legacy.mp4");assert.equal(q.native.length,1);assert.equal(nativeRender().plan.retainPieces,undefined);assert.equal(r.editingBundle,undefined);});
    await check("包缺失越界路径错误顺序来源及SHA均拒绝",async()=>{const bad=[undefined,{...bundle(),directory:"G:/other/momo_editing_x"},{...bundle(),pieces:[{...bundle().pieces[0],atSec:1}]},{...bundle(),pieces:[{...bundle().pieces[0],sourceIndex:9}]},{...bundle(),pieces:[{...bundle().pieces[0],path:"G:/export/input.mp4"}]},{...bundle(),pieces:[{...bundle().pieces[0],sha256:"bad"}]}];for(const receipt of bad){q.bundleReceipt=receipt;q.returnDuration=3;await assert.rejects(api.renderToMp4(renderPlan(),"G:/export/bundle.mp4",undefined,"bad",{retainPieces:true}),/包|工程|来源|时钟|路径|摘要/);}});
    await check("工程握手期间取消不提交并释放任务",async()=>{let release,started;const seen=new Promise(r=>started=r);q.nativeHook=(name,args)=>args.plan?.contractProbe?new Promise(r=>{release=r;started();}):undefined;const run=api.renderToMp4(renderPlan(),"G:/export/canceled.mp4",undefined,"bundle-cancel",{retainPieces:true});await Promise.race([seen,run.then(()=>{throw Error("缺工程握手")})]);await api.cancelRender("bundle-cancel");release();await assert.rejects(run,/取消/);assert.equal(q.native.filter(x=>x.name==="media_render"&&!x.args.plan.contractProbe).length,0);});
  }
} finally { delete globalThis.__directorP1Qa; }
console.log(`${passed} 项通过，${failed} 项失败；全部使用真实模块与隔离宿主，无模型/原生调用。`);
process.exitCode = failed ? 1 : 0;

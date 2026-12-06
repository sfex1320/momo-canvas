/**
 * 渲染计划与桌面端命令适配（方案 §12 / §20.2）
 *
 * 桌面端（Tauri）：buildRenderPlan 把「派生时间线 + 入出点/转场/音量覆盖 + 标题卡 + 音频轨 + 字幕」
 * 组装成纯数据计划，交给 Rust media_render（外部 ffmpeg 管线：分段裁切规范化 → 拼接 → 混音 →
 * 字幕烧录 → H.264 MP4；临时文件 + 原子落位，失败不覆盖旧成片）。
 * 浏览器预览：降级为 MediaRecorder 拼接（concatVideos），高级特性（入出点/字幕烧录/混音）不可用。
 */
import { useAssets } from "./stores/assetStore";
import { useDirector } from "./stores/directorStore";
import { isTauri, errMsg } from "./utils";
import { buildPostTimeline, sourceSecAtTimeMapTarget, normalizeClipTimeMap, type PostTimelineView } from "./directorTimeline";
import { mpToSize, projectFrame, projectFps } from "./studio/projectFrame";
import type { DirectorProject, PostSubtitleStyle } from "./types";
import { normalizeSubtitleStyle, wrapSubtitleText, scriptDialogueCues, type ScriptDialogueCue } from "./studio/scriptDialogueCues";

/* ---------------- 输出预设（§12.2） ---------------- */

export type ExportPreset = {
  id: string;
  label: string;
  desc: string;
  mp: number;
  /** 画幅覆盖（不覆盖 = 用项目画幅） */
  aspect?: string;
  /** 成片编码尺寸；生成模型的对齐步长不适用于剪辑输出。 */
  pixels?: [number, number];
};

export const EXPORT_PRESETS: ExportPreset[] = [
  {id:"project",label:"跟随项目规格",desc:"采用项目设置中的画幅与像素",mp:0},
  { id: "1080h", label: "16:9 · 1080p 横屏", desc: "1920×1080 · 通用成片", mp: 2.07, aspect: "16:9", pixels:[1920,1080] },
  { id: "1080v", label: "9:16 · 1080p 竖屏", desc: "1080×1920 · 竖屏短片", mp: 2.07, aspect: "9:16", pixels:[1080,1920] },
  ...([
    ["1:1","方形",1080,1080],["4:3","横幅",1440,1080],["3:4","竖幅",1080,1440],
    ["3:2","横幅",1620,1080],["2:3","竖幅",1080,1620],["2:1","宽幅",2160,1080],["1:2","窄幅",1080,2160],
    ["3:1","横向条屏",2160,720],["1:3","纵向条屏",720,2160],
  ] as const).map(([aspect,name,width,height]):ExportPreset=>({
    id:"frame-"+aspect.replace(":","x"),label:aspect+" · "+name,desc:width+"×"+height,
    aspect,mp:width*height/1e6,pixels:[width,height],
  })),
  { id: "2k", label: "2K 高质量", desc: "约 2560×1440 · 高清交付", mp: 3.69 },
  { id: "4k", label: "4K 高质量", desc: "约 3840×2160 · 母版留存", mp: 8.29 },
  { id: "xhs", label: "小红书", desc: "约 1080×1440 · 3:4 竖版", mp: 1.56, aspect: "3:4" },
  { id: "dy", label: "抖音/视频号", desc: "约 1080×1920 · 9:16 竖屏", mp: 2.07, aspect: "9:16" },
];

/* ---------------- 渲染计划 ---------------- */

export type RenderClipPlan = {
  path: string;
  inSec: number;
  outSec: number;
  durSec: number;
  fadeIn?: number;
  fadeOut?: number;
  volume: number;
  muted: boolean;
  /* —— 3.0 基础变换（方案 §6.7：真实进入预演与 MP4）—— */
  flipH?: boolean;
  flipV?: boolean;
  rotate?: 0 | 90 | 180 | 270;
  /* —— 3.4：与下一段的转场真实进入渲染（fade=对称淡化近似交叉淡化）—— */
  transition?: "cut" | "fade";
  transitionDur?: number;
  /** 相对入出点后片段起点的 source→target 局部时间映射。 */
  timeMap?: Array<{ sourceSec: number; targetSec: number }>;
};

export type RenderAudioPlan = {
  /** 仅插卡绑定轨：源视频时钟起点与原clip索引；不是音轨长度。 */
  sourceOffsetSec?: number;
  sourceStartSec?: number;
  sourceClipIndex?: number;
  path: string;
  atSec: number;
  volume: number;
  muted: boolean;
  fadeIn?: number;
  fadeOut?: number;
};

export type RenderTitlePlan = {
  atSec: number;
  durSec: number;
  kind: "title" | "black" | "image";
  text?: string;
  imagePath?: string;
};

export type SourceCue = { clipIndex?: number; startSec: number; endSec: number; text: string };

export type RenderPlan = {
  /** 新绑定插卡路径由Rust编码后一次探测piece实际时钟；缺省保持旧直接协议。 */
  pieceClock?: boolean;
  sourceCues?: SourceCue[];
  clips: RenderClipPlan[];
  audio: RenderAudioPlan[];
  titles: RenderTitlePlan[];
  /** SRT 字幕全文（烧录用） */
  srt: string;
  subtitleStyle?: PostSubtitleStyle;
  width: number;
  height: number;
  fps: number;
  fit: "contain" | "cover" | "blur";
  /** 预计总时长（进度换算） */
  totalSec: number;
  /** 计划内引用的资产文件数（磁盘占用提示） */
  assetCount: number;
};

/** SRT 时间戳格式化（00:00:01,500） */
function srtTime(sec: number): string {
  const totalMs = Math.round(sec * 1000);
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor(totalMs / 60000) % 60;
  const s = Math.floor(totalMs / 1000) % 60;
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/** 标题卡沿原渲染语义插入片中，总时长与本机渲染器同为视频加标题时长。 */
function renderTotalSec(videoSec: number, titles: ReadonlyArray<{ atSec: number; durSec: number }>): number {
  if (!Number.isFinite(videoSec) || videoSec < 0) throw new Error("实际成片时长无效");
  for (const t of titles) {
    if (!Number.isFinite(t.atSec) || t.atSec < 0 || !Number.isFinite(t.durSec) || t.durSec <= 0) throw new Error("标题卡时间无效，不能用于成片时长");
  }
  const totalSec = videoSec + titles.reduce((n, t) => n + t.durSec, 0);
  if (!Number.isFinite(totalSec)) throw new Error("实际成片时长无效");
  return totalSec;
}

/** 预览沿原Rust的piece排序/最短0.1秒；正式输出再以已编码piece实际时长校准。 */
function insertedTitleClock(view: PostTimelineView, includeScript = false) {
  renderTotalSec(view.totalSec, view.titleCards);
  const enabled = !!view.titleCards.length && (includeScript || view.audio.some(a => a.track.segmentId &&
    ((!a.track.muted && a.track.assetId) || (!view.subtitlesAuthored && !view.subtitles.length &&
      ["dialogue", "narration"].includes(a.track.kind) && a.track.text.trim()))));
  const events: Array<{ pos: number; tag: number; duration: number; sourceDuration: number; clipIndex: number }> = [];
  view.clips.forEach((clip, clipIndex) => {
    const cuts = view.titleCards.map(t => t.atSec - clip.startSec)
      .filter(off => off > 0.05 && off < clip.durSec - 0.05).sort((a, b) => a - b);
    const unique: number[] = [];
    for (const off of cuts) if (!unique.length || off - unique[unique.length - 1] >= 0.05) unique.push(off);
    const bounds = [0, ...unique, clip.durSec];
    for (let i = 1; i < bounds.length; i++) events.push({ pos: clip.startSec + bounds[i - 1], tag: 1,
      duration: Math.max(0.1, bounds[i] - bounds[i - 1]), sourceDuration: bounds[i] - bounds[i - 1], clipIndex });
  });
  for (const title of view.titleCards) events.push({ pos: title.atSec, tag: 0, duration: title.durSec, sourceDuration: 0, clipIndex: -1 });
  if (enabled && events.length > 512) throw new Error("插卡时钟片段数量超出本次范围");
  events.sort((a, b) => a.pos - b.pos || a.tag - b.tag);
  let total = 0;
  const rows: Array<{ from: number; to: number; at: number; clipIndex: number }> = [];
  for (const event of events) {
    if (event.tag) rows.push({ from: event.pos, to: event.pos + event.sourceDuration, at: total, clipIndex: event.clipIndex });
    total += event.duration;
  }
  return { enabled, rows, total: enabled ? total : renderTotalSec(view.totalSec, view.titleCards),
    range: (clipIndex: number | undefined, start: number, end: number) => {
      if (!enabled || clipIndex === undefined) return [{ start, end }];
      const spans: Array<{ start: number; end: number }> = [];
      for (const row of rows) {
        if (row.clipIndex < clipIndex) continue;
        const lo = Math.max(start, row.from), hi = Math.min(end, row.to);
        if (hi <= lo) continue;
        const span = { start: row.at + lo - row.from, end: row.at + hi - row.from };
        const previous = spans[spans.length - 1];
        if (previous && Math.abs(previous.end - span.start) < 1e-9) previous.end = span.end;
        else spans.push(span);
      }
      return spans;
    },
  };
}

/** 将素材时钟映射到最终成片，标题卡之间的同一段视频会返回多个区间。 */
export function directorSubtitleClock(view:PostTimelineView){
  const clock=insertedTitleClock(view,true);
  function target(index:number,mediaSec:number){
    const clip=view.clips[index],local=Math.max(0,Math.min(clip.durSec,mediaSec-(clip.entry.inSec??0)));
    const map=clip.override.timeMap;
    if(!map)return clip.startSec+local;
    const i=map.findIndex((p,j)=>j>0&&p.sourceSec>=local);
    if(i<1)return clip.startSec+clip.durSec;
    const a=map[i-1],b=map[i];
    return clip.startSec+a.targetSec+(local-a.sourceSec)*(b.targetSec-a.targetSec)/(b.sourceSec-a.sourceSec);
  }
  return {
    rows:clock.rows,
    audioRanges:clock.range,
    target,
    total:clock.total,
    ranges(index:number,mediaStart:number,mediaEnd:number){
      const from=target(index,mediaStart),to=target(index,mediaEnd);
      return to>from?clock.range(index,from,to):[];
    },
    at(index:number,mediaTime:number){
      const clip=view.clips[index];if(!clip)return 0;
      const pos=target(index,mediaTime);
      const row=clock.rows.find(r=>r.clipIndex===index&&r.from<=pos&&pos<r.to);
      if(row)return row.at+pos-row.from;
      const last=clock.rows.filter(r=>r.clipIndex===index).pop();
      return last?last.at+last.to-last.from:pos;
    },
    sourceRanges(index:number,outputStart:number,outputEnd:number){
      const clip=view.clips[index],map=clip.override.timeMap;
      const media=(target:number)=>(clip.entry.inSec??0)+(map?sourceSecAtTimeMapTarget(map,Math.min(clip.durSec,Math.max(0,target))):target);
      return clock.rows.filter(r=>r.clipIndex===index).flatMap(r=>{
        const lo=Math.max(r.at,outputStart),hi=Math.min(r.at+r.to-r.from,outputEnd);
        return hi>lo?[{startSec:media(lo-r.at+r.from-clip.startSec),endSec:media(hi-r.at+r.from-clip.startSec)}]:[];
      });
    }
  };
}

const normalizedSpeech=(s:string)=>s.replace(/^[^：:\n]{1,12}[：:]/u,"").replace(/[\p{P}\s]/gu,"").toLocaleLowerCase();

/** 只有自动配字幕时重新排布同片段配音。保留已明确保存的起点；未绑定的音乐和旁白沿原混音位置播放。 */
export function scriptVoiceOffsets(view:PostTimelineView,durations:ReadonlyMap<string,number>):Map<string,number> {
  const offsets=new Map<string,number>(),clock=directorSubtitleClock(view);
  view.clips.forEach((clip,index)=>{
    const cues=scriptDialogueCues(clip.segment),claimed=new Set<number>();
    const tracks=view.audio.filter(a=>a.track.segmentId===clip.segment.id && !a.track.muted && ["dialogue","narration"].includes(a.track.kind) && (durations.get(a.track.assetId??"")??0)>0);
    const entries=tracks.map(({track})=>{
      const line=cues.findIndex((c,i)=>!claimed.has(i) && normalizedSpeech(c.text)===normalizedSpeech(track.text));
      if(line>=0)claimed.add(line);
      const target=line<0?undefined:clock.target(index,cues[line].startSec)-clip.startSec;
      return {track,target};
    });
    entries.sort((a,b)=>(a.target??Infinity)-(b.target??Infinity));
    let available=0;
    for(const {track,target} of entries){
      const start=track.dialogueOffsetSec??Math.max(available,target??0);
      if(start>=clip.durSec)throw new Error("配音放不进当前片段，请加长片段或缩短配音");
      offsets.set(track.id,start);
      available=Math.max(available,start+durations.get(track.assetId!)!);
    }
  });
  return offsets;
}

export function generatedDirectorSubtitles(view:PostTimelineView,durations:ReadonlyMap<string,number>):ScriptDialogueCue[]{
  const clock=directorSubtitleClock(view),out:ScriptDialogueCue[]=[];
  const covered=new Map<number,Set<number>>();
  const lines=view.clips.map(c=>scriptDialogueCues(c.segment));
  const norm=normalizedSpeech;
  const pendingText=new Map<number,number>();
  for(const a of view.audio){
    const t=a.track;if(t.muted || !["dialogue","narration"].includes(t.kind)||!t.text?.trim())continue;
    const ix=t.segmentId?view.clips.findIndex(c=>c.segment.id===t.segmentId):-1;
    const known=durations.get(t.assetId??"")??0,actual=Number.isFinite(known)&&known>0;
    const claimed=covered.get(ix)??new Set<number>();
    const match=lines[ix]?.findIndex((l,i)=>!claimed.has(i)&&norm(l.text)===norm(t.text))??-1;
    if(!actual&&match>=0)continue; // 已有台本时用剧本镜头定位，不能把文字轨冒充实际配音。
    if(match>=0){claimed.add(match);covered.set(ix,claimed);}
    const seconds=actual?known:Math.max(1.5,t.text.length/5);
    const start=actual?a.startSec:Math.max(a.startSec,pendingText.get(ix)??0);
    pendingText.set(ix,Math.max(start+seconds,pendingText.get(ix)??0));
    const sourceEnd=ix<0?clock.total:view.totalSec;
    const spans=clock.audioRanges(ix<0?undefined:ix,start,Math.min(sourceEnd,start+seconds));
    spans.forEach((r,j)=>{
      if(r.end>r.start)out.push({sourceKey:match>=0?lines[ix][match].sourceKey+':'+j:'audio:'+t.id+':'+j,text:match>=0?lines[ix][match].text:t.text.trim(),startSec:r.start,endSec:r.end});
    });
  }
  lines.forEach((segmentLines,ix)=>{
    segmentLines.forEach((line,i)=>{
      if(covered.get(ix)?.has(i))return;
      const ranges=clock.ranges(ix,line.startSec,line.endSec);
      ranges.forEach((r,j)=>out.push({...line,sourceKey:line.sourceKey+':'+j,startSec:r.start,endSec:r.end}));
    });
  });
  return out.sort((a,b)=>a.startSec-b.startSec);
}

function automaticSourceCues(view: PostTimelineView): SourceCue[] {
  if (view.subtitlesAuthored || view.subtitles.length) return [];
  return view.audio.filter(a => ["dialogue", "narration"].includes(a.track.kind) && a.track.text.trim()).map(a => ({
    ...(a.track.segmentId ? { clipIndex: view.clips.findIndex(c => c.segment.id === a.track.segmentId) } : {}),
    startSec: a.startSec, endSec: Math.min(a.startSec + a.durSec, a.startSec + Math.max(1.5, a.track.text.length / 5)), text: a.track.text,
  }));
}

/** 把时间线渲染成 SRT 文本（烧录与导出共用）。view.totalSec仍是原视频时长。 */
export function buildSrt(view: PostTimelineView): string {
  return buildSrtForDuration(view, insertedTitleClock(view).total);
}

function buildSrtForDuration(view: PostTimelineView, totalSec: number, format=(text:string)=>text): string {
  const assertTime = (startSec: number, endSec: number) => {
    // 只容纳浮点加法舍入，不改字幕时间或延长成片。
    const rounding = Number.EPSILON * Math.max(1, Math.abs(endSec), Math.abs(totalSec)) * 8;
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || !Number.isFinite(totalSec)
      || startSec < 0 || endSec <= startSec || endSec > totalSec + rounding) {
      throw new Error("字幕时间码无效或超出实际成片时长，请核对后再导出");
    }
  };
  if (view.subtitles.length) {
    for (const s of view.subtitles) assertTime(s.startSec, s.endSec);
    return view.subtitles
      .map((s, i) => `${i + 1}\n${srtTime(s.startSec)} --> ${srtTime(s.endSec)}\n${format(s.text)}\n`)
      .join("\n");
  }
  const clock = insertedTitleClock(view), lines: string[] = [];
  for (const cue of automaticSourceCues(view)) {
    if (!Number.isFinite(cue.startSec) || !Number.isFinite(cue.endSec) || cue.startSec < 0 || cue.endSec <= cue.startSec) throw new Error("自动字幕源时码无效");
    for (const span of clock.range(cue.clipIndex, cue.startSec, cue.endSec)) {
      assertTime(span.start, span.end);
      lines.push(String(lines.length + 1) + "\n" + srtTime(span.start) + " --> " + srtTime(span.end) + "\n" + format(cue.text) + "\n");
    }
  }
  return lines.join("\n");
}

/** 资产路径解析：必须是可读文件路径（桌面渲染管线不吃 data:/blob:） */
function assetPath(assetId?: string): string | undefined {
  if (!assetId) return undefined;
  const a = useAssets.getState().items.find((x) => x.id === assetId);
  if (a?.deletedAt || !a?.path?.trim() || /^(blob:|data:)/i.test(a.path)) return undefined;
  return a.path;
}

/** 组装渲染计划；保留可用片段供预览，调用方必须阻断非空 missing，不能把缺片计划当完整交付。 */
export function buildRenderPlan(project: DirectorProject, presetId?: string): { plan: RenderPlan; skipped: number; missing: string[] } {
  const view = buildPostTimeline(project);
  const preset = EXPORT_PRESETS.find((p) => p.id === presetId);
  const aspect = preset?.aspect ?? project.aspect;
  const mp = preset?.mp ?? project.resolutionMP ?? 1;
  const size = !preset || preset.id==="project" ? projectFrame(project) : preset.pixels ? {width:preset.pixels[0],height:preset.pixels[1]} : mpToSize(aspect, mp);
  const clips: RenderClipPlan[] = [];
  const missing: string[] = [];
  const invalidSegments = new Set<string>();
  const segments = project.scenes.flatMap((s) => s.segments);
  for (const seg of segments) {
    const take = seg.takes?.find((t) => t.id === seg.approvedTakeId);
    const asset = take?.assetId ? useAssets.getState().items.find((a) => a.id === take.assetId) : undefined;
    const reason = !seg.approvedTakeId ? "尚未采用视频"
      : !take ? "采用版本不存在"
      : take.status !== "done" ? "采用版本尚未成功完成"
      : take.kind !== "video" || take.target !== "clip" ? "采用版本不是视频片段"
      : !take.assetId ? "采用版本未关联资产"
      : !asset || asset.deletedAt ? "采用资产已丢失或删除"
      : asset.kind !== "video" ? "采用资产不是视频"
      : !assetPath(take.assetId) ? "采用视频缺少可用文件路径" : undefined;
    if (reason) {
      invalidSegments.add(seg.id);
      missing.push(`片段「${seg.summary || seg.id}」：${reason}`);
    }
  }
  for (const c of view.clips) {
    if (invalidSegments.has(c.segment.id)) continue;
    const take = c.segment.takes?.find((t) => t.id === c.entry.takeId);
    const path = assetPath(take?.assetId);
    if (!path) continue;
    clips.push({
      path,
      inSec: c.entry.inSec ?? 0,
      outSec: c.entry.outSec ?? c.entry.durationSec,
      durSec: c.durSec,
      fadeIn: c.override.fadeIn,
      fadeOut: c.override.fadeOut,
      volume: c.override.muted ? 0 : (c.override.volume ?? 1),
      muted: !!c.override.muted,
      flipH: c.override.flipH || undefined,
      flipV: c.override.flipV || undefined,
      rotate: c.override.rotate || undefined,
      transition: c.override.transition,
      transitionDur: c.override.transitionDur,
      ...(c.override.timeMap ? { timeMap: c.override.timeMap.map(p => ({ ...p })) } : {}),
    });
  }
  const audio: RenderAudioPlan[] = [];
  const clock = insertedTitleClock(view);
  // 未填写文字的音乐轨同样需要文件，不能因 buildPostTimeline 省略空轨而漏报。
  for (const tr of project.audioTracks ?? []) {
    if (!tr.muted && !assetPath(tr.assetId)) missing.push(`音轨「${tr.text?.slice(0, 24) || tr.id}」：缺少可用音频文件`);
  }
  for (const a of view.audio) {
    if (a.track.muted) continue;
    const path = assetPath(a.track.assetId);
    if (!path) continue;
    const clipIndex = a.track.segmentId ? view.clips.findIndex(c => c.segment.id === a.track.segmentId) : undefined;
    const origin=clipIndex===undefined?0:view.clips[clipIndex].startSec;
    const offset=a.startSec-origin;
    const source = clock.enabled && clipIndex !== undefined ? { sourceStartSec: origin, sourceClipIndex: clipIndex, ...(offset>0?{sourceOffsetSec:offset}:{}) } : {};
    audio.push({
      path, ...source,
      atSec: clock.enabled && clipIndex !== undefined ? clock.range(clipIndex,a.startSec,a.startSec+.00001)[0]?.start??a.startSec : a.startSec,
      volume: a.track.volume ?? 1,
      muted: false,
      fadeIn: a.track.fadeIn,
      fadeOut: a.track.fadeOut,
    });
  }
  const titles: RenderTitlePlan[] = view.titleCards.map((t) => ({
    atSec: t.atSec,
    durSec: t.durSec,
    kind: t.kind,
    text: t.text,
    imagePath: assetPath(t.assetId),
  }));
  const totalSec = clock.enabled ? clock.total : renderTotalSec(clips.reduce((n, c) => n + c.durSec, 0), titles);
  const style=project.postTimeline?.subtitleStyle && normalizeSubtitleStyle(project.postTimeline.subtitleStyle);
  const format=(text:string)=>style?wrapSubtitleText(text,size.width,size.height,style.fontPercent):text;
  const assetSet = new Set<string>([...clips.map((c) => c.path), ...audio.map((a) => a.path), ...titles.map((t) => t.imagePath).filter(Boolean) as string[]]);
  return {
    plan: {
      ...((clock.enabled || clips.some(c => c.timeMap)) ? { pieceClock: true, ...(!view.subtitles.length ? { sourceCues: automaticSourceCues(view).map(c=>({...c,text:format(c.text)})) } : {}) } : {}),
      clips,
      audio,
      titles,
      srt: buildSrtForDuration(view, totalSec, format),
      ...(style ? {subtitleStyle:style} : {}),
      width: size.width,
      height: size.height,
      fps: projectFps(project),
      fit: view.fit,
      totalSec,
      assetCount: assetSet.size,
    },
    skipped: segments.length - clips.length,
    missing,
  };
}

/* ---------------- 执行渲染 ---------------- */

export type RenderProgress = { msg: string; pct?: number };

export type EditingBundleFile = { path: string; bytes: number; sha256: string };
export type EditingBundle = {
  schemaVersion: 1; directory: string; manifestPath: string; totalSec: number;
  pieces: Array<EditingBundleFile & { atSec: number; durSec: number; sourceKind: "clip" | "title"; sourceIndex: number; sourceStartSec?: number; sourceEndSec?: number }>;
  audioStems: Array<EditingBundleFile & { sourceAudioIndex: number; atSec: 0; durSec: number; processing: "baked" }>;
  srtPath?: string; srtBytes?: number; srtSha256?: string;
};
export type RenderOptions = { retainPieces?: boolean };
export type RenderResult = { url: string; path?: string; engine: "ffmpeg" | "webm-degrade"; editingBundle?: EditingBundle };

function validateEditingBundle(value: EditingBundle | undefined, plan: RenderPlan, output: string, duration: number): EditingBundle {
  if (!value || value.schemaVersion !== 1 || !Number.isFinite(value.totalSec) || Math.abs(value.totalSec - duration) > 1e-6 || !Array.isArray(value.pieces) || !value.pieces.length || value.pieces.length > 512 || !Array.isArray(value.audioStems) || value.audioStems.length > 64) throw Error("工程包时钟或结构无效");
  const parent = comparableMediaPath(output).slice(0, comparableMediaPath(output).lastIndexOf("/"));
  const directory = comparableMediaPath(value.directory);
  if (!directory.startsWith(parent + "/") || !/^momo_editing_[a-z0-9_]+$/.test(directory.slice(parent.length + 1)) || comparableMediaPath(value.manifestPath) !== directory + "/manifest.json") throw Error("工程包路径越界");
  let bytes = 0; const paths = new Set<string>();
  const file = (item: EditingBundleFile, pattern: RegExp) => {
    const path = comparableMediaPath(item.path);
    if (!path.startsWith(directory + "/") || !pattern.test(path.slice(directory.length + 1)) || paths.has(path) || !Number.isSafeInteger(item.bytes) || item.bytes <= 0 || item.bytes > 4 * 1024 ** 3 || !/^[a-f0-9]{64}$/.test(item.sha256)) throw Error("工程包文件路径、大小或摘要无效");
    paths.add(path); bytes += item.bytes; if (bytes > 16 * 1024 ** 3) throw Error("工程包大小超限");
  };
  let at = 0;
  for (const piece of value.pieces) {
    file(piece, /^piece_\d{4}\.mp4$/);
    if (!Number.isFinite(piece.atSec) || !Number.isFinite(piece.durSec) || piece.durSec <= 0 || Math.abs(piece.atSec - at) > 1e-6 || !Number.isInteger(piece.sourceIndex) || piece.sourceIndex < 0) throw Error("工程包piece时钟无效");
    const max = piece.sourceKind === "clip" ? plan.clips.length : piece.sourceKind === "title" ? plan.titles.length : 0;
    if (piece.sourceIndex >= max) throw Error("工程包piece来源无效");
    if (piece.sourceKind === "clip" && (!Number.isFinite(piece.sourceStartSec) || !Number.isFinite(piece.sourceEndSec) || piece.sourceStartSec! < 0 || piece.sourceEndSec! <= piece.sourceStartSec! || piece.sourceEndSec! > plan.clips[piece.sourceIndex].durSec + 1e-6)) throw Error("工程包piece来源范围无效");
    if (piece.sourceKind === "title" && (piece.sourceStartSec !== undefined || piece.sourceEndSec !== undefined)) throw Error("工程包标题来源范围无效");
    at += piece.durSec;
  }
  if (Math.abs(at - value.totalSec) > 1e-6) throw Error("工程包piece总时钟无效");
  const expected = new Set(plan.audio.flatMap((a, i) => !a.muted && a.volume > 0.001 ? [i] : []));
  for (const stem of value.audioStems) {
    file(stem, /^stem_\d{4}\.wav$/);
    if (!expected.delete(stem.sourceAudioIndex) || stem.atSec !== 0 || stem.processing !== "baked" || !Number.isFinite(stem.durSec) || Math.abs(stem.durSec - value.totalSec) > 1e-6) throw Error("工程包独立音轨来源或时钟无效");
  }
  if (expected.size) throw Error("工程包缺独立外音轨");
  if (value.srtPath !== undefined) file({ path: value.srtPath, bytes: value.srtBytes!, sha256: value.srtSha256! }, /^captions\.srt$/);
  else if (value.srtBytes !== undefined || value.srtSha256 !== undefined) throw Error("工程包字幕摘要不完整");
  return value;
}

/** Windows 文件路径的词法等价比较；不修改实际传给渲染器的路径。 */
function comparableMediaPath(raw: string): string {
  let value = raw.trim();
  if (/^file:/i.test(value)) {
    const url = new URL(value);
    value = `${url.hostname && url.hostname.toLowerCase() !== "localhost" ? `//${url.hostname}` : ""}${decodeURIComponent(url.pathname)}`;
    if (/^\/[a-z]:[\\/]/i.test(value)) value = value.slice(1);
  }
  value = value.replace(/\\/g, "/");
  if (/^\/\/\?\/UNC\//i.test(value)) value = `//${value.slice(8)}`;
  else if (value.startsWith("//?/")) value = value.slice(4);
  const drive = value.match(/^[a-z]:\//i)?.[0];
  const prefix = drive ?? (value.startsWith("//") ? "//" : value.startsWith("/") ? "/" : "");
  const parts: string[] = [];
  for (const part of value.slice(prefix.length).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      const floor = prefix === "//" ? 2 : 0;
      if (parts.length > floor && parts[parts.length - 1] !== "..") parts.pop();
      else if (!prefix) parts.push(part);
    } else parts.push(part.replace(/[ .]+$/, ""));
  }
  return `${prefix}${parts.join("/")}`.toLowerCase();
}

function validatePieceClock(plan: RenderPlan): void {
  const hasSource = plan.sourceCues !== undefined || plan.audio.some(a => a.sourceClipIndex !== undefined || a.sourceStartSec !== undefined || a.sourceOffsetSec !== undefined);
  if (!plan.pieceClock) { if (hasSource) throw new Error("源时钟字段必须绑定本次piece时钟"); return; }
  if (plan.pieceClock !== true || plan.clips.length > 256 || plan.titles.length > 256 || plan.audio.length > 64) throw new Error("源时钟片段数量超出范围");
  const starts: number[] = []; let cursor = 0;
  for (const clip of plan.clips) {
    if (!Number.isFinite(clip.durSec) || clip.durSec <= 0) throw new Error("源时钟片段时长无效");
    starts.push(cursor); cursor += clip.durSec;
  }
  for (const audio of plan.audio) {
    if (audio.sourceOffsetSec!==undefined && (audio.sourceClipIndex===undefined || !Number.isFinite(audio.sourceOffsetSec) || audio.sourceOffsetSec<0 || audio.sourceOffsetSec>=(plan.clips[audio.sourceClipIndex]?.durSec??0))) throw new Error("配音在绑定片段内的起点无效");
    if (audio.sourceClipIndex === undefined && audio.sourceStartSec === undefined) continue;
    const index = audio.sourceClipIndex;
    if (!Number.isInteger(index) || index! < 0 || index! >= starts.length || !Number.isFinite(audio.sourceStartSec) || Math.abs(audio.sourceStartSec! - starts[index!]) > 1e-8) throw new Error("音轨源时钟片段或起点无效");
  }
  if (plan.sourceCues !== undefined && (!Array.isArray(plan.sourceCues) || plan.sourceCues.length > 256)) throw new Error("源字幕数量超出范围");
  for (const cue of plan.sourceCues ?? []) {
    if (!Number.isFinite(cue.startSec) || !Number.isFinite(cue.endSec) || cue.startSec < 0 || cue.endSec <= cue.startSec || typeof cue.text !== "string" || cue.text.length > 12000 || cue.clipIndex !== undefined && (!Number.isInteger(cue.clipIndex) || cue.clipIndex < 0 || cue.clipIndex >= starts.length || cue.startSec < starts[cue.clipIndex] - 1e-8)) throw new Error("源字幕时钟范围无效");
  }
}

/** 桌面端 ffmpeg 定位（Rust 探测 PATH/常见位置；用户指定的路径优先） */
export async function locateFfmpeg(): Promise<{ ffmpeg?: string; ffprobe?: string }> {
  if (!isTauri) return {};
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const custom = useDirector.getState().mediaTool;
    return await invoke("media_locate", { custom: custom.ffmpegPath ?? null });
  } catch {
    return {};
  }
}

const pendingPieceSubmissions = new Map<string, { cancelled: boolean }>();

/**
 * 渲染成片。桌面端走 Rust ffmpeg 管线（原子落位）；浏览器预览降级 MediaRecorder 拼接
 * （无入出点/字幕/混音，仅串联）。outPath 为桌面端目标绝对路径。
 */
export async function renderToMp4(
  plan: RenderPlan,
  outPath: string,
  onProgress?: (p: RenderProgress) => void,
  /** 与 PostStation 的取消按钮对齐：不传则内部自生成（旧调用方兼容） */
  taskId?: string,
  options?: RenderOptions,
): Promise<RenderResult> {
  const originalPlan = plan;
  const retainPieces = options?.retainPieces === true;
  if (retainPieces) {
    if (!isTauri) throw Error("工程包需要桌面原生渲染器");
    plan = { ...plan, pieceClock: true };
  }
  if (!plan.clips.length) throw new Error("没有可渲染的视频片段");
  if (plan.clips.some(c => c.timeMap)) {
    if (!isTauri) throw new Error("浏览器降级不支持片段时间映射，已拒绝输出未映射视频");
    plan = { ...plan, pieceClock: true, clips: plan.clips.map(c => c.timeMap ? { ...c, timeMap: normalizeClipTimeMap(c.timeMap, c.durSec) } : c) };
  }
  const output = comparableMediaPath(outPath);
  const inputs = [...plan.clips.map((c) => c.path), ...plan.audio.map((a) => a.path),
    ...plan.titles.map((t) => t.imagePath).filter((p): p is string => !!p)];
  if (inputs.some((input) => comparableMediaPath(input) === output)) throw new Error("成片输出与输入素材为同一路径，请选择新的文件，避免覆盖原素材");
  validatePieceClock(plan);
  if (isTauri) {
    const renderTaskId = taskId ?? `render_${Date.now()}`;
    const pending = plan.pieceClock ? { cancelled: false } : undefined;
    if (pending) {
      if (pendingPieceSubmissions.has(renderTaskId)) throw new Error("同一插卡渲染任务正在提交");
      pendingPieceSubmissions.set(renderTaskId, pending);
    }
    try {
    const { invoke } = await import("@tauri-apps/api/core");
    const { Channel } = await import("@tauri-apps/api/core");
    const chan = new Channel<RenderProgress>();
    chan.onmessage = (m) => onProgress?.(m);
    const mediaTool = useDirector.getState().mediaTool;
    if (plan.pieceClock) {
      // 空素材、空输出路径：旧Rust在绝对路径校验处早退，不能静默忽略新字段后错钟渲染。
      const probe = await invoke<{ pieceClockVersion?: number; editingBundleVersion?: number; timeMapVersion?: number }>("media_render", {
        taskId: renderTaskId + ":piece-clock-probe",
        plan: { contractProbe: true, clips: [], audio: [], titles: [], srt: null, width: 0, height: 0, fps: 0, fit: "contain" },
        outPath: "", ffmpegPath: null, onEvent: chan,
      });
      if (probe.pieceClockVersion !== 1) throw new Error("本机渲染器未确认插卡音轨契约版本，请更新原生程序");
      if (plan.clips.some(c => c.timeMap) && probe.timeMapVersion !== 1) throw new Error("本机渲染器未确认片段时间映射契约，请更新原生程序");
      if (retainPieces && probe.editingBundleVersion !== 1) throw new Error("本机渲染器未确认工程包契约版本");
      if (pending?.cancelled) throw new Error("已取消渲染");
    }
    const r = await invoke<{ outPath: string; durationSec?: number; pieceClockVersion?: number; timeMapVersion?: number; editingBundleVersion?: number; editingBundle?: EditingBundle }>("media_render", {
      taskId: renderTaskId,
      plan: {
        ...(plan.pieceClock ? { pieceClock: true } : {}),
        ...(retainPieces ? { retainPieces: true } : {}),
        ...(plan.sourceCues ? { sourceCues: plan.sourceCues.map(cue => ({ ...cue })) } : {}),
        clips: plan.clips.map((c) => ({
          path: c.path,
          inSec: c.inSec,
          outSec: c.outSec,
          durSec: c.durSec,
          ...(c.timeMap ? { timeMap: c.timeMap.map(p => ({ sourceSec: p.sourceSec, targetSec: p.targetSec })) } : {}),
          fadeIn: c.fadeIn ?? null,
          fadeOut: c.fadeOut ?? null,
          volume: c.volume,
          muted: c.muted,
          flipH: c.flipH ?? false,
          flipV: c.flipV ?? false,
          rotate: c.rotate ?? 0,
          transition: c.transition ?? null,
          transitionDur: c.transitionDur ?? null,
        })),
        audio: plan.audio.map((a) => ({
          path: a.path,
          ...(a.sourceClipIndex !== undefined ? { sourceClipIndex: a.sourceClipIndex, sourceStartSec: a.sourceStartSec, ...(a.sourceOffsetSec?{sourceOffsetSec:a.sourceOffsetSec}:{}) } : {}),
          atSec: a.atSec,
          volume: a.volume,
          muted: a.muted,
          fadeIn: a.fadeIn ?? null,
          fadeOut: a.fadeOut ?? null,
        })),
        titles: plan.titles.map((t) => ({
          atSec: t.atSec,
          durSec: t.durSec,
          kind: t.kind,
          text: t.text ?? null,
          imagePath: t.imagePath ?? null,
        })),
        ...(plan.subtitleStyle ? {subtitleStyle:plan.subtitleStyle} : {}),
        srt: plan.srt || null,
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        fit: plan.fit,
      },
      outPath,
      ffmpegPath: mediaTool.ffmpegPath ?? null,
      onEvent: chan,
    });
    if (plan.pieceClock) {
      if (pending?.cancelled) throw new Error("已取消渲染");
      if (r.pieceClockVersion !== 1) throw new Error("实际渲染回执契约版本不符");
      if (plan.clips.some(c => c.timeMap) && r.timeMapVersion !== 1) throw new Error("实际渲染回执未确认时间映射");
      if (!Number.isFinite(r.durationSec) || r.durationSec! <= 0) throw new Error("未取得实际piece时钟时长回执");
      originalPlan.totalSec = r.durationSec!;
    }
    const editingBundle = retainPieces ? validateEditingBundle(r.editingBundleVersion === 1 ? r.editingBundle : undefined, plan, outPath, r.durationSec!) : undefined;
    return { url: `file://${r.outPath}`.replace(/\\/g, "/"), path: r.outPath, engine: "ffmpeg", ...(editingBundle ? { editingBundle } : {}) };
    } finally {
      if (pending && pendingPieceSubmissions.get(renderTaskId) === pending) pendingPieceSubmissions.delete(renderTaskId);
    }
  }
  // 浏览器降级：MediaRecorder 串联（videoEdit 内部处理 blob/data URL）
  onProgress?.({ msg: "浏览器预览模式：使用降级拼接（不含入出点/字幕/混音）" });
  const { concatVideos } = await import("./videoEdit");
  const urls = plan.clips.map((c) => {
    const a = useAssets.getState().items.find((x) => x.path === c.path);
    return a ? (a.path.startsWith("data:") || a.path.startsWith("blob:") ? a.path : c.path) : c.path;
  });
  const url = await concatVideos(urls, (msg) => onProgress?.({ msg }));
  return { url, engine: "webm-degrade" };
}

/** 取消渲染（杀 ffmpeg 子进程） */
export async function cancelRender(taskId: string): Promise<void> {
  const pending = pendingPieceSubmissions.get(taskId);
  if (pending) pending.cancelled = true;
  if (!isTauri) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("media_render_cancel", { taskId });
  } catch (e) {
    throw new Error(`取消失败：${errMsg(e)}`);
  }
}

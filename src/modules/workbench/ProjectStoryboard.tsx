import { useMemo, useRef, useState, type DragEvent as ReactDragEvent } from "react";
import { findNodePlacement } from "../../core/nodePlacement";
import { nodePreviewMedia } from "../../core/nodePreview";
import { abortNodeTasks } from "../../core/runControl";
import { assetToBlobUrl, assetUrl } from "../../core/services/assetFiles";
import { openStoryboardCutNode, sendStoryboardToCut } from "../../core/storyboardHandoff";
import { timeStoryboardShots } from "../../core/storyboardTiming";
import { useAssets } from "../../core/stores/assetStore";
import { NODE_LABEL, useBoard } from "../../core/stores/boardStore";
import { toast, useUi } from "../../core/stores/uiStore";
import type { AppNode, ImageGenData, StoryboardData, StoryShot, VideoGenData } from "../../core/types";
import { errMsg, uid } from "../../core/utils";
import { visibleProjectAssets } from "../../core/workspaceProjects";
import { ModelPicker } from "../../ui/ModelPicker";
import { Thumb } from "../../ui/Thumb";
import { VideoThumb } from "../../ui/VideoThumb";
import { IcArrowL, IcFlow, IcImage, IcPlay, IcPlus, IcSparkles, IcStop, IcVideo } from "../../ui/icons";

const editableKinds = new Set(["storyboard", "imageGen", "videoGen", "prompt", "note", "image", "director"]);
const QUICK_ASPECTS = ["1:1", "3:4", "4:3", "16:9", "9:16"] as const;

export function ProjectStoryboard({ onCanvas }: { onCanvas: () => void }) {
  const boardId = useBoard(s => s.activeId);
  const boardName = useBoard(s => s.boards[s.activeId]?.meta.name);
  const nodes = useBoard(s => s.nodes);
  const [selection, setSelection] = useState<{ boardId: string; nodeId: string }>();
  const entries = nodes.filter(node => node.type && editableKinds.has(node.type) && !node.hidden);
  const selected = (selection?.boardId === boardId && entries.find(node => node.id === selection.nodeId)) || entries[0];

  const add = (kind: "storyboard" | "prompt" | "imageGen" | "videoGen") => {
    const state = useBoard.getState();
    if (state.activeId !== boardId) return;
    const position = findNodePlacement({ nodes: state.nodes, anchor: { x: 48, y: 48 }, size: { width: 360, height: 320 } });
    setSelection({ boardId, nodeId: state.addNode(kind, position, undefined, boardId) });
  };

  const focusNodeOnCanvas = (nodeId: string) => {
    const st = useBoard.getState();
    st.onNodesChange(
      st.nodes.map(n => ({ id: n.id, type: "select" as const, selected: n.id === nodeId })),
    );
    onCanvas();
  };

  return <section className="wb-storyboard" aria-label="故事板">
    <header className="wb-story-heading">
      <div className="wb-story-title-group">
        <h1>故事板与快捷节点台</h1>
        <span>{boardName} · 共 {entries.length} 个可操控节点</span>
      </div>
      <div className="wb-story-actions">
        <button className="btn sm" onClick={onCanvas}><IcArrowL size={14} />返回节点画布</button>
        <button className="btn primary sm" onClick={() => add("storyboard")}><IcPlus size={13} />新建分镜表</button>
        <button className="btn sm" onClick={() => add("imageGen")}><IcImage size={13} />添加生图</button>
        <button className="btn sm" onClick={() => add("videoGen")}><IcVideo size={13} />添加视频</button>
        <button className="btn sm" onClick={() => add("prompt")}><IcPlus size={13} />添加文本</button>
      </div>
    </header>

    {/* 对标 LibTV 的可视化胶片导览条：一眼浏览画布全部节点缩略图、状态，点击即在下方面板直接调控与运行 */}
    {entries.length === 0 ? (
      <div className="wb-story-empty-card">
        <p>当前画布还没有内容节点。可在上方快速添加「生图 / 视频 / 分镜表」，无需连线即可在此直接调参与生成。</p>
        <div className="wb-story-actions">
          <button className="btn primary sm" onClick={() => add("imageGen")}><IcImage size={14} />新建图片生成节点</button>
          <button className="btn sm" onClick={() => add("storyboard")}><IcSparkles size={14} />新建视频分镜表</button>
        </div>
      </div>
    ) : (
      <div className="wb-story-strip" role="group" aria-label="画布内容">
        {entries.map((node, idx) => {
          const media = nodePreviewMedia(node);
          const isRunning = node.data.status === "running";
          const isSelected = selected?.id === node.id;
          return (
            <button
              key={node.id}
              type="button"
              className={`wb-story-film-card${isSelected ? " on" : ""}${isRunning ? " is-running" : ""}`}
              aria-pressed={isSelected}
              onClick={() => setSelection({ boardId, nodeId: node.id })}
            >
              <span className="wb-sfc-thumb">
                {media?.kind === "image" ? (
                  <Thumb src={media.src} alt="" />
                ) : media?.kind === "video" ? (
                  <VideoThumb src={media.src} />
                ) : (
                  <span className="wb-sfc-placeholder">{kindBadgeLabel(node.type)}</span>
                )}
                <i className="wb-sfc-index">{idx + 1}</i>
                {isRunning && <i className="wb-sfc-running-dot" title="生成运行中" />}
              </span>
              <span className="wb-sfc-meta">
                <b>{nodeTitle(node)}</b>
                <small>{kindBadgeLabel(node.type)}</small>
              </span>
            </button>
          );
        })}
      </div>
    )}

    {selected && (
      <StoryEntry
        key={JSON.stringify([boardId, selected.id])}
        node={selected}
        boardId={boardId}
        onLocateCanvas={() => focusNodeOnCanvas(selected.id)}
      />
    )}
  </section>;
}

function kindBadgeLabel(type?: string) {
  if (!type) return "节点";
  return (NODE_LABEL as Record<string, string>)[type] || type;
}

function nodeTitle(node: AppNode) {
  return String(node.data.name || node.data.label || (node.type && NODE_LABEL[node.type]) || "内容");
}

function StoryEntry({
  node,
  boardId,
  onLocateCanvas,
}: {
  node: AppNode;
  boardId: string;
  onLocateCanvas: () => void;
}) {
  const running = node.data.status === "running";
  const edges = useBoard(s => s.edges);
  const allNodes = useBoard(s => s.nodes);

  function patch(data: Record<string, unknown>, historyStep = false) {
    const state = useBoard.getState();
    if (state.activeId === boardId && state.nodes.some(item => item.id === node.id && item.data.status !== "running")) {
      state.updateData(node.id, data, { boardId, commit: true, historyStep });
    }
  }

  if (node.type === "director") {
    if (node.data.entry === "edit") return <div className="wb-story-document">
      <div className="wb-story-actions">
        <button className="btn primary" onClick={() => void openStoryboardCutNode(boardId, node.id).catch(error => toast(errMsg(error), "err"))}>打开剪辑时间线</button>
        <button className="btn" onClick={onLocateCanvas}><IcFlow size={14} />在画布中定位</button>
      </div>
    </div>;
    return <div className="wb-story-document">
      <div className="wb-story-actions">
        <button className="btn primary" onClick={() => useUi.setState({
          directorNodeId: node.id, directorProjectId: typeof node.data.projectId === "string" ? node.data.projectId : null, directorOpen: true,
        })}>在导演台编辑分镜</button>
        <button className="btn" onClick={onLocateCanvas}><IcFlow size={14} />在画布中定位</button>
      </div>
    </div>;
  }

  // 对标 LibTV 简易节点操控台：图片生成 / 视频生成节点支持完整模型、比例、张数/时长调控、历史版本选片与一键运行！
  if (node.type === "imageGen" || node.type === "videoGen") {
    const isVideo = node.type === "videoGen";
    const d = node.data as ImageGenData & VideoGenData;
    const results = isVideo
      ? (Array.isArray(d.resultUrls) && d.resultUrls.length ? d.resultUrls : d.resultUrl ? [d.resultUrl] : [])
      : (Array.isArray(d.results) ? d.results : []);
    const picked = Math.max(0, Math.min(results.length - 1, Number(d.picked ?? 0)));
    const activeMedia = results[picked];

    // 检查是否有上游连线输入提示词
    const upstreamPrompts = edges
      .filter(e => e.target === node.id)
      .map(e => allNodes.find(n => n.id === e.source))
      .filter((n): n is AppNode => Boolean(n && (n.type === "prompt" || n.type === "note") && String(n.data.text ?? "").trim()));

    const triggerRun = async () => {
      try {
        const { runFlow } = await import("../../core/runner");
        await runFlow(node.id);
      } catch (error) {
        toast(errMsg(error), "err");
      }
    };

    return (
      <div className="wb-quick-node-studio">
        <div className="wb-qns-preview">
          <div className="wb-qns-stage">
            {activeMedia ? (
              isVideo ? (
                <video src={activeMedia} controls loop playsInline className="wb-qns-video" />
              ) : (
                <img src={activeMedia} alt={nodeTitle(node)} className="wb-qns-img" onClick={() => useUi.getState().setLightbox(activeMedia)} />
              )
            ) : (
              <div className="wb-qns-empty">
                {running ? <span>正在生成画面… {String(d.progress ?? "")}</span> : <span>右侧输入画面描述并点击「立即生成」即可出图</span>}
              </div>
            )}
          </div>
          {results.length > 1 && (
            <div className="wb-qns-versions" role="group" aria-label="生成候选版本">
              {results.map((src, idx) => (
                <button
                  key={src + idx}
                  type="button"
                  className={`wb-qns-ver-btn${idx === picked ? " on" : ""}`}
                  aria-pressed={idx === picked}
                  onClick={() => patch({ picked: idx })}
                >
                  {isVideo ? <span>版本 {idx + 1}</span> : <Thumb src={src} alt={`候选 ${idx + 1}`} />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="wb-qns-controls">
          <div className="wb-qns-head">
            <input
              className="input wb-qns-title-input"
              aria-label="名称"
              disabled={running}
              value={String((node.data as { name?: string }).name ?? "")}
              placeholder={nodeTitle(node)}
              onChange={e => patch({ name: e.target.value })}
            />
            <button type="button" className="btn sm" onClick={onLocateCanvas} title="切回节点画布并聚焦此节点">
              <IcFlow size={13} />画布定位
            </button>
          </div>

          {upstreamPrompts.length > 0 && (
            <div className="wb-qns-upstream-hint">
              <span>已连线上游提示词（{upstreamPrompts.map(p => nodeTitle(p)).join("、")}）：</span>
              <small>{upstreamPrompts.map(p => String(p.data.text ?? "")).join(" · ").slice(0, 140)}</small>
            </div>
          )}

          <label className="wb-qns-field">
            <span>生成提示词</span>
            <textarea
              className="textarea"
              rows={5}
              disabled={running}
              placeholder={upstreamPrompts.length ? "可补充额外画面细节（将与上游提示词合并）…" : "直接描述画面主体、构图、光影与风格…"}
              value={String(d.prompt ?? "")}
              onChange={e => patch({ prompt: e.target.value })}
            />
          </label>

          <div className="wb-qns-param-grid">
            <div className="wb-qns-field">
              <span>生成模型</span>
              <ModelPicker
                role={isVideo ? "video" : "image"}
                value={typeof d.modelId === "string" ? d.modelId : undefined}
                onChange={modelId => patch({ modelId })}
              />
            </div>

            <div className="wb-qns-field">
              <span>画幅比例</span>
              <div className="wb-qns-pills" role="group" aria-label="画幅比例">
                {QUICK_ASPECTS.map(asp => (
                  <button
                    key={asp}
                    type="button"
                    className={`btn sm${(d.aspect || "1:1") === asp ? " primary" : ""}`}
                    disabled={running}
                    onClick={() => patch({ aspect: asp })}
                  >
                    {asp}
                  </button>
                ))}
              </div>
            </div>

            {!isVideo ? (
              <div className="wb-qns-field">
                <span>单次张数</span>
                <div className="wb-qns-pills" role="group" aria-label="生成张数">
                  {[1, 2, 4].map(cnt => (
                    <button
                      key={cnt}
                      type="button"
                      className={`btn sm${Number(d.count ?? 1) === cnt ? " primary" : ""}`}
                      disabled={running}
                      onClick={() => patch({ count: cnt })}
                    >
                      {cnt} 张
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="wb-qns-field">
                <span>视频时长</span>
                <div className="wb-qns-pills" role="group" aria-label="视频时长">
                  {["5", "10"].map(sec => (
                    <button
                      key={sec}
                      type="button"
                      className={`btn sm${String(d.duration ?? "5") === sec ? " primary" : ""}`}
                      disabled={running}
                      onClick={() => patch({ duration: sec })}
                    >
                      {sec} 秒
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="wb-qns-footer">
            {running ? (
              <button type="button" className="btn danger" onClick={() => abortNodeTasks(node.id)}>
                <IcStop size={14} /> 停止生成
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={() => void triggerRun()}>
                <IcPlay size={14} /> {activeMedia ? "重新生成" : "立即生成"}
              </button>
            )}
            {d.error && <span className="wb-qns-err" role="alert">{String(d.error)}</span>}
          </div>
        </div>
      </div>
    );
  }

  if (node.type === "image") {
    const src = String(node.data.src ?? "");
    return (
      <div className="wb-quick-node-studio">
        <div className="wb-qns-preview">
          <div className="wb-qns-stage">
            {src ? <img src={src} alt={nodeTitle(node)} className="wb-qns-img" onClick={() => useUi.getState().setLightbox(src)} /> : <div className="wb-qns-empty">暂无图片</div>}
          </div>
        </div>
        <div className="wb-qns-controls">
          <label className="wb-qns-field">
            <span>素材节点名称</span>
            <input className="input" disabled={running} value={String(node.data.name ?? "")} placeholder={nodeTitle(node)} onChange={e => patch({ name: e.target.value })} />
          </label>
          <div className="wb-story-actions">
            <button type="button" className="btn sm" onClick={onLocateCanvas}><IcFlow size={13} />在画布中定位或执行 1:1 排版/超分</button>
          </div>
        </div>
      </div>
    );
  }

  if (node.type !== "storyboard") {
    const field = "text";
    return <div className="wb-story-document">
      <div className="wb-qns-head">
        <label style={{ flex: 1 }}>名称<input className="input" disabled={running} value={String(node.data.name ?? "")} placeholder={nodeTitle(node)} onChange={e => patch({ name: e.target.value })} /></label>
        <button type="button" className="btn sm" onClick={onLocateCanvas}><IcFlow size={13} />画布定位</button>
      </div>
      <label>正文<textarea className="textarea" rows={8} disabled={running} value={String(node.data[field] ?? "")} onChange={e => patch({ [field]: e.target.value })} /></label>
    </div>;
  }

  return <StoryboardDocument node={node} boardId={boardId} running={running} patch={patch} onLocateCanvas={onLocateCanvas} />;
}

function StoryboardDocument({ node, boardId, running, patch, onLocateCanvas }: {
  node: AppNode; boardId: string; running: boolean; patch: (data: Record<string, unknown>, historyStep?: boolean) => void; onLocateCanvas: () => void;
}) {
  const data = node.data as StoryboardData;
  const shots = timeStoryboardShots(data.shots ?? [], data.shotSec);
  const items = useAssets(state => state.items);
  const nodes = useBoard(state => state.nodes);
  const boards = useBoard(state => state.boards);
  const archived = useBoard(state => state.archived);
  const project = useBoard(state => state.projects[state.boards[boardId]?.meta.projectId ?? ""]);
  const cutNode = nodes.find(item => item.type === "director" && item.data.entry === "edit" && item.data.storyboardSourceNodeId === node.id);
  const options = useMemo(() => project ? visibleProjectAssets(items, project, boards, archived, boardId, nodes) : [],
    [items, project, boards, archived, boardId, nodes]);
  const { images, videos, byId } = useMemo(() => ({
    images: options.filter(item => item.kind === "image"),
    videos: options.filter(item => item.kind === "video"),
    byId: new Map(options.map(item => [item.id, item])),
  }), [options]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [dropShotIdx, setDropShotIdx] = useState<number | null>(null);
  const busy = useRef(false);
  const shotItems = useRef(new Map<number, HTMLLIElement>());
  const canEdit = !running && !node.data.ignored && !pending;
  const editShot = (index: number, change: Partial<StoryShot>) => {
    patch({ shots: timeStoryboardShots(shots.map((shot, i) => i === index ? { ...shot, ...change } : shot), data.shotSec) });
  };
  const append = () => {
    patch({ shots: timeStoryboardShots([...shots, { id: uid(), time: "", prompt: "" }], data.shotSec) }, true);
  };
  const run = async (kind: "imageGen" | "videoGen", index?: number) => {
    const { spawnShotNodes } = await import("../../core/runner");
    const state = useBoard.getState();
    if (state.activeId === boardId && state.nodes.some(item => item.id === node.id && item.data === node.data && item.data.status !== "running")) {
      spawnShotNodes(node.id, kind, { ...(index != null ? { index } : {}), reuse: true });
    }
  };
  const transfer = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      const result = await sendStoryboardToCut(boardId, node.id);
      setMessage(result.keptVersions ? `保留了剪辑中的 ${result.keptVersions} 个已有版本`
        : result.added || result.adopted ? `剪辑已更新，新增 ${result.added} 个镜头，采用 ${result.adopted} 段视频` : "剪辑时间线已是最新");
    } catch (error) { setMessage(errMsg(error)); }
    finally { busy.current = false; setPending(false); }
  };

  const handleDropAssetOnShot = (index: number, event: ReactDragEvent<HTMLLIElement>) => {
    setDropShotIdx(null);
    if (!canEdit) return;
    const assetId = event.dataTransfer.getData("momo/asset-id");
    if (!assetId) return;
    const asset = items.find(it => it.id === assetId);
    if (!asset) return;
    event.preventDefault();
    if (asset.kind === "video") {
      editShot(index, { videoAssetId: asset.id });
      toast(`已将视频「${asset.name}」设为镜头 ${index + 1} 选片`, "ok");
    } else {
      editShot(index, { referenceAssetId: asset.id });
      toast(`已将图片「${asset.name}」设为镜头 ${index + 1} 参考图`, "ok");
    }
  };

  const total = Math.round(shots.reduce((sum, shot) => sum + shot.durationSec, 0) * 1000) / 1000;
  const selectedCount = shots.filter(shot => shot.videoAssetId && byId.get(shot.videoAssetId)?.kind === "video").length;
  return <div className="wb-story-document">
    <div className="wb-qns-head">
      <label style={{ flex: 1 }}>名称<input className="input" disabled={!canEdit} value={String(node.data.name ?? "")} placeholder="分镜" onChange={e => patch({ name: e.target.value })} /></label>
      <button type="button" className="btn sm" onClick={onLocateCanvas}><IcFlow size={13} />画布定位</button>
    </div>
    <label>剧本<textarea className="textarea" rows={3} value={data.story ?? ""} disabled={!canEdit} onChange={e => patch({ story: e.target.value })} /></label>
    <div className="wb-story-actions">
      <button className="btn sm" disabled={!canEdit} onClick={append}>添加镜头</button>
      <button className="btn sm" disabled={!canEdit || !shots.length} onClick={() => void run("imageGen")}>为镜头创建生图节点</button>
      <button className="btn sm" disabled={!canEdit || !shots.length} onClick={() => void run("videoGen")}>为镜头创建视频节点</button>
      <button className="btn primary sm" disabled={!canEdit || !shots.length} onClick={() => void transfer()}>{pending ? "正在准备剪辑…" : cutNode ? "同步新增镜头到剪辑" : "送入剪辑时间线"}</button>
      {cutNode && <button className="btn sm" disabled={pending} onClick={() => void openStoryboardCutNode(boardId, cutNode.id).catch(error => setMessage(errMsg(error)))}>打开剪辑时间线</button>}
    </div>
    {message && <div className="wb-story-summary" role="status">{message}</div>}
    {!!shots.length && <div className="wb-story-overview">
      <div className="wb-story-summary">分镜计划 {total} 秒 · {shots.length} 镜 · 已选视频 {selectedCount}/{shots.length}（可直接将左侧项目素材拖入镜头卡片绑定）</div>
      <div className="wb-story-ruler" role="group" aria-label="分镜时长一览">
        {shots.map((shot, index) => <button key={index} className="btn sm" type="button" data-selected={!!shot.videoAssetId && byId.has(shot.videoAssetId)}
          title={`镜头 ${index + 1} · ${shot.time}`} aria-label={`定位镜头 ${index + 1}`} style={{ flexGrow: shot.durationSec }}
          onClick={() => { const item = shotItems.current.get(index); item?.scrollIntoView({ block: "nearest" }); item?.focus({ preventScroll: true }); }}>
          {index + 1} · {shot.durationSec}s
        </button>)}
      </div>
    </div>}
    {shots.length > 0 && <ol className="wb-story-shots">
      {shots.map((shot, index) => {
        const reference = shot.referenceAssetId ? (byId.get(shot.referenceAssetId) ?? items.find(it => it.id === shot.referenceAssetId)) : undefined;
        const video = shot.videoAssetId ? (byId.get(shot.videoAssetId) ?? items.find(it => it.id === shot.videoAssetId)) : undefined;
        const picture = reference?.kind === "image" ? assetUrl(reference.thumb || reference.path) : shot.img;
        return <li
          key={shot.id ?? index}
          tabIndex={-1}
          className={dropShotIdx === index ? "is-drop-target" : undefined}
          ref={item => { if (item) shotItems.current.set(index, item); else shotItems.current.delete(index); }}
          onDragOver={e => {
            if (canEdit && e.dataTransfer.types.includes("momo/asset-id")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              if (dropShotIdx !== index) setDropShotIdx(index);
            }
          }}
          onDragLeave={() => { if (dropShotIdx === index) setDropShotIdx(null); }}
          onDrop={e => handleDropAssetOnShot(index, e)}
        >
        <div className="wb-story-shot-heading">
          <strong>镜头 {index + 1}</strong>
          <span className="wb-story-summary">{shot.time}</span>
          <button className="btn sm" disabled={!canEdit || index === 0} onClick={() => useBoard.getState().moveStoryboardShot(node.id, index, index - 1)}>上移</button>
          <button className="btn sm" disabled={!canEdit || index === shots.length - 1} onClick={() => useBoard.getState().moveStoryboardShot(node.id, index, index + 1)}>下移</button>
          <button className="btn sm" disabled={!canEdit} onClick={() => {
            if (window.confirm(`移除镜头 ${index + 1}？已创建的生成节点和剪辑片段会保留。`)) useBoard.getState().deleteStoryboardShot(node.id, index);
          }}>移除镜头</button>
        </div>
        {picture && <Thumb src={picture} alt={`镜头 ${index + 1} 参考画面`} />}
        <label>计划时长（秒）<input className="input" type="number" min="0.001" max="300" step="0.001"
          key={shot.durationSec} defaultValue={shot.durationSec} disabled={!canEdit} onBlur={e => {
            const input = e.currentTarget;
            if (!input.value || !input.validity.valid) input.value = String(shot.durationSec);
            else if (input.valueAsNumber !== shot.durationSec) editShot(index, { durationSec: input.valueAsNumber });
          }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
        <label>镜头描述<textarea className="textarea" rows={2} value={shot.prompt} disabled={!canEdit} onChange={e => editShot(index, { prompt: e.target.value })} /></label>
        <label>台词<input className="input" value={shot.line ?? ""} disabled={!canEdit} onChange={e => editShot(index, { line: e.target.value })} /></label>
        <label>参考图<select className="input" aria-label="参考图" disabled={!canEdit} value={shot.referenceAssetId ?? ""}
          onChange={e => editShot(index, { referenceAssetId: e.target.value || undefined })}>
          <option value="">未选择</option>
          {shot.referenceAssetId && !reference && <option value={shot.referenceAssetId} disabled>素材已移出项目</option>}
          {images.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>剪辑选片<select className="input" aria-label="剪辑选片" disabled={!canEdit} value={shot.videoAssetId ?? ""}
          onChange={e => editShot(index, { videoAssetId: e.target.value || undefined })}>
          <option value="">待选视频</option>
          {shot.videoAssetId && !video && <option value={shot.videoAssetId} disabled>素材已移出项目</option>}
          {videos.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {video?.kind === "video" && <button className="btn sm" onClick={() => {
          void assetToBlobUrl(video.path, video.mime).then(url => {
            if (useBoard.getState().activeId === boardId) useUi.getState().setSeqPreview([{ url }]);
          }).catch(error => setMessage(errMsg(error)));
        }}>预览选片</button>}
        <div className="wb-story-actions">
          <button className="btn sm" disabled={!canEdit} onClick={() => void run("imageGen", index)}>创建生图节点</button>
          <button className="btn sm" disabled={!canEdit} onClick={() => void run("videoGen", index)}>创建视频节点</button>
        </div>
      </li>; })}
    </ol>}
  </div>;
}

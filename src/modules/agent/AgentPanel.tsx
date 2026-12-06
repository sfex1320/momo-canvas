/**
 * 侧边创作助手 —— 合并原「对话节点」与「Agent 模式」：
 *   聊天：多模态对话（可附图、可联网），流式回复；任何回答可一键「在画布生图」；
 *        多轮讨论上下文锁定，超出窗口的较早对话自动压缩成前情摘要延续；
 *   Agent：描述需求，AI 内部搜索/抉择/出图出片，结果一键发到画布。
 * 支持本轮图片、视频参考与文字拖入；内部布局随助手宽度调整。
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { CodexConsole } from "./CodexConsole";
import { CanvasPlanCards } from "./CanvasPlanCards";
import { AgentRunFeed } from "./AgentRunFeed";
import { AgentReasoning, AgentSteps } from "./AgentMessageProcess";
import { agentMessageText } from "../../core/agentRuntime/agentUserStatus";
import { VoiceDraftReview } from "./VoiceDraftReview";
import { useAgent } from "../../core/stores/agentStore";
import { canvasReferenceImages } from "../../core/nodeImages";
import { nodePreviewMedia } from "../../core/nodePreview";
import { useAgentPanelWidth } from "./useAgentPanelWidth";
import { useUi } from "../../core/stores/uiStore";
import { useBoard } from "../../core/stores/boardStore";
import { useBoardContentNodes } from "../../core/stores/boardSelectors";
import { useAssets } from "../../core/stores/assetStore";
import { stopAssistant, answerAgentQuestion, canvasCenterPos, genImageOnCanvas, sendAgentMessage, sendResultToCanvas } from "../../core/agentEngine";
import { assetToDataUrl, assetUrl } from "../../core/services/assetFiles";
import { errMsg, fileToDataUrl } from "../../core/utils";
import { startVoiceCall, stopVoiceCall, subscribeVoice, voiceInputOnce, voiceState, type VoiceState } from "../../core/voiceChat";
import { getNativeDragAsset } from "../assets/dragState";
import { importVideoFile } from "../canvas/nodes/VideoNode";
import { Thumb } from "../../ui/Thumb";
import { VideoThumb, fmtDur } from "../../ui/VideoThumb";
import { ContextMenu, type CmItem } from "../canvas/ContextMenu";
import {
  IcBrain,
  IcChat,
  IcCheck,
  IcClose,
  IcCopy,
  IcGlobe,
  IcGear,
  IcImage,
  IcLoading,
  IcMic,
  IcNote,
  IcPlus,
  IcSend,
  IcSparkles,
  IcText,
  IcTrash,
  IcVideo,
  IcActivity,
  IcExpand,
} from "../../ui/icons";
import { toast } from "../../core/stores/uiStore";
import type { AgentMediaAttachment, AgentMsg, AgentResult, AgentStep, AppNode } from "../../core/types";
import "./agent.css";

const AGENT_SUGGESTIONS = [
  "帮我做一张赛博朋克风格的城市夜景海报",
  "搜一下最近流行的 UI 配色，做一张App启动页插画",
  "给我家的猫生成一段 5 秒的短视频",
  "做一组极简风的产品宣传图，3 个方案对比",
];

const VOICE_PHASE_TEXT: Record<VoiceState["phase"], string> = {
  idle: "已挂断",
  listening: "在听，请说…",
  recognizing: "识别中…",
  polishing: "纠错整理中…",
  thinking: "助手思考中…",
  speaking: "助手在说（开口即可打断）",
};

/** 通话浮层：波形环 + 当前状态 + 上一句听到的内容 + 挂断 */
function VoiceCallOverlay({ v, onHangup }: { v: VoiceState; onHangup: () => void }) {
  const scale = 1 + Math.min(v.level * 3.2, 0.9);
  return (
    <div className="ag-call">
      <div className={`ag-call-orb ${v.phase}`} style={{ transform: `scale(${scale})` }}>
        <IcMic size={26} />
      </div>
      <div className="ag-call-phase">{VOICE_PHASE_TEXT[v.phase]}</div>
      {v.heard ? <div className="ag-call-heard">「{v.heard}」</div> : null}
      <button className="btn ag-call-hangup" onClick={onHangup}>
        <IcClose size={15} /> 挂断
      </button>
    </div>
  );
}

function StepIcon({ s }: { s: AgentStep }) {
  if (s.status === "running") return <IcLoading size={14} />;
  if (s.status === "error") return <IcClose size={14} />;
  if (s.kind === "search") return <IcGlobe size={14} />;
  if (s.kind === "think") return <IcBrain size={14} />;
  if (s.kind === "ask") return <IcChat size={14} />;
  if (s.kind === "image") return <IcImage size={14} />;
  if (s.kind === "tool") return <IcActivity size={14} />;
  return <IcVideo size={14} />;
}

function ResultCard({ r, compact = false, index = 0 }: { r: AgentResult; compact?: boolean; index?: number }) {
  const running = useAgent(s => s.running);
  const canvasNodeId = useBoard(s => s.nodes.find(n => {
    const d = n.data as Record<string, unknown>;
    return d.src === r.src || d.resultUrl === r.src || (Array.isArray(d.results) && d.results.includes(r.src));
  })?.id);
  const onCanvas = !!canvasNodeId;
  const setLightbox = useUi((s) => s.setLightbox);
  const { fitView } = useReactFlow();
  const locate = () => {
    const board = useBoard.getState();
    if (!canvasNodeId || !board.nodes.some(n => n.id === canvasNodeId)) return;
    board.onNodesChange(board.nodes.map(n => ({ type: "select", id: n.id, selected: n.id === canvasNodeId })));
    void fitView({ nodes: [{ id: canvasNodeId }], padding: .4, maxZoom: 1, duration: 180 });
  };
  return (
    <div className={`ag-result${r.kind === "image" ? " ag-result-image" : ""}`}>
      {r.kind === "video" ? (
        <video src={r.src} controls preload="metadata" />
      ) : (
        <button className="ag-res-preview" aria-label={`预览第${index + 1}张图片`} title={r.prompt || "放大预览"} onClick={() => setLightbox(r.src, null, "image")}>
          <Thumb src={r.src} alt="" />
        </button>
      )}
      {r.prompt && !compact ? <div className="ag-res-prompt" title={r.prompt}>{r.prompt}</div> : null}
      <div className="ag-res-acts">
        {r.kind === "image" ? <button className="btn sm" disabled={running} aria-label={compact ? `编辑第${index + 1}张图片` : undefined} title={compact ? "编辑这张图" : undefined} onClick={() => useAgent.getState().addAttachments([r.src])}><IcImage size={13} />{!compact && " 编辑这张图"}</button> : null}
        <button className="btn sm" disabled={!compact && onCanvas} aria-label={compact ? `${onCanvas ? "定位" : "发到画布："}第${index + 1}张图片` : undefined} title={compact ? onCanvas ? "定位到画布" : "发到画布" : undefined} onClick={() => compact && onCanvas ? locate() : sendResultToCanvas(r)}>
          {compact && onCanvas ? <IcExpand size={13} /> : onCanvas ? <IcCheck size={13} /> : <IcPlus size={13} />}{!compact && (onCanvas ? " 已在画布" : " 发到画布")}
        </button>
        {r.kind === "video" ? (
          <button className="btn sm" onClick={() => setLightbox(r.src, null, "video")}>
            放大预览
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** 可框选的消息气泡：文字可选中，右键可把选中文字建成提示词/备注节点；acts 为额外的整条操作 */
function MsgBubble({ text, acts, details }: { text: string; acts?: CmItem[]; details?: string }) {
  const [menu, setMenu] = useState<{ x: number; y: number; sel: string } | null>(null);

  const onCtx = (e: React.MouseEvent) => {
    e.preventDefault();
    // 右键时读取当前框选内容（右键本身不会取消框选）
    const sel = (window.getSelection()?.toString() ?? "").trim();
    setMenu({ x: e.clientX, y: e.clientY, sel });
  };

  const createNode = (kind: "prompt" | "note", t: string) => {
    useBoard.getState().addNode(kind, canvasCenterPos(), { text: t });
    toast(`已创建${kind === "prompt" ? "提示词" : "备注"}节点（${t.slice(0, 14)}${t.length > 14 ? "…" : ""}）`, "ok");
  };

  return (
    <>
      <div className="ag-bubble" onContextMenu={onCtx}>
        {text}
      </div>
      {details ? <details className="ag-run-details"><summary>详细记录</summary><div className="ag-think-body">{details}</div></details> : null}
      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              label: "把选中文字建成提示词节点",
              icon: <IcText size={14} />,
              disabled: !menu.sel,
              onClick: () => createNode("prompt", menu.sel),
            },
            {
              label: "把选中文字建成备注节点",
              icon: <IcNote size={14} />,
              disabled: !menu.sel,
              onClick: () => createNode("note", menu.sel),
            },
            {
              label: "复制选中文字",
              icon: <IcCopy size={14} />,
              disabled: !menu.sel,
              onClick: () => void navigator.clipboard.writeText(menu.sel).then(() => toast("已复制", "ok")),
            },
            ...(acts?.length ? [{ sep: true } as CmItem, ...acts] : []),
          ]}
        />
      ) : null}
    </>
  );
}

/** 聊天模式的助手气泡：流式文本 + 思考折叠 + 在画布生图 / 复制 */
function ChatAssistantMsg({ m, active }: { m: AgentMsg; active: boolean }) {
  return (
    <div className="ag-msg assistant">
      {m.reasoning ? (
        <AgentReasoning m={m} active={active} />
      ) : null}
      {m.text ? (
        <>
          <MsgBubble
            text={m.text}
            details={m.details}
            acts={[
              { label: "整条回复在画布生图", icon: <IcImage size={14} />, onClick: () => genImageOnCanvas(m.text) },
              {
                label: "复制全文",
                icon: <IcCopy size={14} />,
                onClick: () => void navigator.clipboard.writeText(m.text).then(() => toast("已复制", "ok")),
              },
            ]}
          />
          <div className="ag-msg-acts">
            <button className="btn sm" title="以这条回复为提示词，在画布创建生成图像节点并运行" onClick={() => genImageOnCanvas(m.text)}>
              <IcImage size={13} /> 在画布生图
            </button>
            <button
              className="btn sm"
              title="复制全文"
              onClick={() => {
                void navigator.clipboard.writeText(m.text).then(() => toast("已复制", "ok"));
              }}
            >
              <IcCopy size={13} /> 复制
            </button>
          </div>
        </>
      ) : (
        <div className="ag-bubble dim">{m.reasoning ? "" : "思考中…"}</div>
      )}
    </div>
  );
}

function AgentAssistantMsg({ m, active }: { m: AgentMsg; active: boolean }) {
  const pendingQ = m.question && !m.question.answer ? m.question : null;
  const compactResults = (m.results?.filter(r => r.kind === "image").length ?? 0) >= 3;
  return (
    <div className="ag-msg assistant">
      {m.steps?.length ? (
        <AgentSteps steps={m.steps} active={active} icon={s => <StepIcon s={s} />} />
      ) : null}
      {m.question ? (
        <div className={`ag-question ${pendingQ ? "" : "answered"}`}>
          <div className="ag-q-text">
            <IcChat size={15} /> {m.question.text}
          </div>
          {pendingQ ? (
            <>
              <div className="ag-q-options">
                {m.question.options.map((op) => (
                  <button key={op} className="ag-q-opt" onClick={() => answerAgentQuestion(m.id, op)}>
                    {op}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="ag-q-answer">
              <IcCheck size={14} /> {m.question.answer}
            </div>
          )}
        </div>
      ) : null}
      {m.results?.length ? (
        <div className={`ag-results${compactResults ? " ag-results-grid" : ""}`}>
          {m.results.map((r, i) => (
            <ResultCard key={i} r={r} compact={compactResults && r.kind === "image"} index={i} />
          ))}
        </div>
      ) : null}
      {m.text ? <MsgBubble text={m.agentRunId ? agentMessageText(m.text) : m.text} details={m.details} /> : null}
      {!m.text && !m.steps?.length && !m.question ? <div className="ag-bubble dim">思考中…</div> : null}
    </div>
  );
}

/** 与图片引用一样展开组；只收当前可见的视频输出，不把文字当媒体。 */
function canvasVideoReferences(nodes: AppNode[], targets: AppNode[]): AgentMediaAttachment[] {
  const seen = new Set<string>();
  const videos: AgentMediaAttachment[] = [];
  const visit = (node: AppNode) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    if (node.type === "group") {
      nodes.filter(n => n.parentId === node.id)
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x).forEach(visit);
      return;
    }
    const media = nodePreviewMedia(node);
    if (media?.kind !== "video" || videos.some(v => v.src === media.src)) return;
    const dur = (node.data as { dur?: number }).dur;
    videos.push({ kind: "video", src: media.src, name: typeof node.data.name === "string" && node.data.name ? node.data.name : "参考视频", ...(dur && Number.isFinite(dur) ? { dur } : {}) });
  };
  targets.forEach(visit);
  return videos;
}

export function AgentPanel() {
  const [codexOpen, setCodexOpen] = useState(false);
  const messages = useAgent((s) => s.messages);
  const linkedRuns = new Map<string, string>();
  for (const message of messages) {
    const runId = (message as AgentMsg & { agentRunId?: string }).agentRunId;
    if (message.role === "assistant" && runId) linkedRuns.set(runId, message.id);
  }
  const messageRuns = new Map([...linkedRuns].map(([runId, messageId]) => [messageId, runId]));
  const draft = useAgent((s) => s.draft);
  const attachments = useAgent((s) => s.attachments);
  const mediaAttachments = useAgent(s => s.mediaAttachments);
  const panelWidth = useAgent(s => s.panelWidth);
  const setPanelWidth = useAgent(s => s.setPanelWidth);
  const running = useAgent((s) => s.running);
  const activeMessageId = running ? messages[messages.length - 1]?.id : undefined;
  const boardNodes = useBoardContentNodes(useBoard);
  const boardEdges = useBoard(s => s.edges);
  // selector 只取稳定引用；筛选和组展开放在订阅外，避免 Zustand v5 重复快照。
  const selectedNodes = boardNodes.filter(n => n.selected);
  const selectedImages = canvasReferenceImages(boardNodes, selectedNodes, boardEdges);
  const selectedVideos = canvasVideoReferences(boardNodes, selectedNodes);
  const selectedCount = selectedImages.length + selectedVideos.length;
  const setDraft = useAgent((s) => s.setDraft);
  const addAttachments = useAgent((s) => s.addAttachments);
  const removeAttachment = useAgent((s) => s.removeAttachment);
  const addMediaAttachments = useAgent(s => s.addMediaAttachments);
  const removeMediaAttachment = useAgent(s => s.removeMediaAttachment);
  const clear = useAgent((s) => s.clear);
  const awaiting = useAgent((s) => !!s.resolver);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelSize = useAgentPanelWidth(panelRef, panelWidth, setPanelWidth);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [inputRows, setInputRows] = useState(4);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState(0);
  const importVersion = useRef(0);
  const [voice, setVoice] = useState<VoiceState>(voiceState);
  const inCall = voice.phase !== "idle";

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const measure = () => setInputRows(panel.clientHeight <= 700 ? 2 : 4);
    const resize = new ResizeObserver(measure);
    resize.observe(panel);
    measure();
    return () => resize.disconnect();
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const fit = () => {
      input.style.height = "auto";
      const css = getComputedStyle(input);
      const border = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
      const maxHeight = parseFloat(css.lineHeight) * 6 + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + border;
      input.style.maxHeight = `${maxHeight}px`;
      input.style.height = `${Math.min(input.scrollHeight + border, maxHeight)}px`;
    };
    fit();
    let width = input.getBoundingClientRect().width;
    const resize = new ResizeObserver(() => {
      const next = input.getBoundingClientRect().width;
      if (next !== width) { width = next; fit(); }
    });
    resize.observe(input);
    return () => resize.disconnect();
  }, [draft, inputRows]);

  useEffect(() => subscribeVoice(setVoice), []);
  // 面板关闭/组件卸载时确保挂断，别把麦克风一直占着
  useEffect(() => () => stopVoiceCall(), []);
  useEffect(() => () => { importVersion.current++; }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, running]);

  const pickFiles = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    const before = useAgent.getState(), version = importVersion.current;
    const lastUser = before.messages.filter(m => m.role === "user").slice(-1)[0]?.id;
    const current = () => {
      const now = useAgent.getState();
      return importVersion.current === version && now.conversationId === before.conversationId && now.epoch === before.epoch && now.messages.filter(m => m.role === "user").slice(-1)[0]?.id === lastUser;
    };
    setPendingAttachments(n => n + 1);
    try {
      let warnedAudio = false;
      for (const file of Array.from(files)) {
        if (!current()) return;
        if (file.type.startsWith("audio/") || /\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(file.name)) {
          if (!warnedAudio) toast("暂不支持音频附件", "err");
          warnedAudio = true;
          continue;
        }
        try {
          if (file.type.startsWith("image/")) {
            const src = await fileToDataUrl(file);
            if (!current()) return;
            addAttachments([src]);
          } else if (file.type.startsWith("video/") || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name)) {
            if (useAgent.getState().mediaAttachments.length >= 3) { toast("每轮最多添加 3 段视频", "err"); continue; }
            const { src, dur } = await importVideoFile(file);
            if (!current()) return;
            if (/^(blob:|data:)/i.test(src)) { toast("浏览器预览暂不能保存视频附件，请在桌面版添加", "err"); continue; }
            addMediaAttachments([{ kind: "video", src, name: file.name, ...(dur > 0 ? { dur } : {}) }]);
          }
        } catch (err) {
          if (current()) toast(`添加附件失败：${errMsg(err)}`, "err");
        }
      }
    } finally {
      if (version === importVersion.current) setPendingAttachments(n => n - 1);
    }
  };

  const addVideos = (videos: AgentMediaAttachment[]) => {
    const valid = videos.filter(v => !/^(blob:|data:)/i.test(v.src));
    if (valid.length !== videos.length) toast("浏览器预览暂不能保存视频附件，请在桌面版添加", "err");
    if (!valid.length) return;
    const current = useAgent.getState().mediaAttachments;
    if (new Set([...current, ...valid].map(v => v.src)).size > 3) toast("每轮最多添加 3 段视频", "err");
    addMediaAttachments(valid);
  };

  const referenceSelection = () => {
    const board = useBoard.getState(), targets = board.nodes.filter(n => n.selected);
    addAttachments(canvasReferenceImages(board.nodes, targets, board.edges));
    addVideos(canvasVideoReferences(board.nodes, targets));
  };

  /** 三种媒体入口都添加到本轮；只在真正委托时建立参考节点。 */
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.getData("momo/node-kind")) return; // 坞里的节点类型是给画布的，不拦截
    const nodeIds = e.dataTransfer.getData("momo/node-id").split(",").filter(Boolean);
    if (nodeIds.length) {
      const nodes = useBoard.getState().nodes;
      addAttachments(canvasReferenceImages(nodes, nodes.filter(n => nodeIds.includes(n.id)), useBoard.getState().edges));
      addVideos(canvasVideoReferences(nodes, nodes.filter(n => nodeIds.includes(n.id))));
      return;
    }
    // 多选拖拽负载取第一张（创作助手按单图理解）
    const assetId = (e.dataTransfer.getData("momo/asset-id") || getNativeDragAsset() || "").split(",")[0] ?? "";
    if (assetId) {
      const it = useAssets.getState().items.find((x) => x.id === assetId);
      if (!it) return;
      try {
        if (it.kind === "image") {
          addAttachments([await assetToDataUrl(it.path, it.mime)]);
        } else if (it.kind === "video") {
          const src = assetUrl(it.path);
          addVideos([{ kind: "video", src, name: it.name }]);
        } else if (it.kind === "audio") {
          toast("暂不支持音频附件", "err");
        } else {
          toast("助手面板支持拖入图片 / 视频资产", "err");
        }
      } catch (err) {
        toast(`读取资产失败：${errMsg(err)}`, "err");
      }
      return;
    }
    const files = Array.from(e.dataTransfer.files ?? []);
    const vids = files.filter((f) => f.type.startsWith("video/") || /\.(mp4|webm|mov|mkv|m4v)$/i.test(f.name));
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    await pickFiles(files);
    // 文本文件 / 拖来的纯文字 → 追加进输入框
    const txts = files.filter((f) => !vids.includes(f) && !imgs.includes(f) && (f.type.startsWith("text/") || /\.(txt|md|log)$/i.test(f.name)));
    let droppedText = "";
    for (const t of txts) droppedText += `${droppedText ? "\n" : ""}${(await t.text()).trim()}`;
    if (!droppedText && !files.length) droppedText = e.dataTransfer.getData("text/plain")?.trim() ?? "";
    if (droppedText) {
      const cur = useAgent.getState().draft;
      setDraft(cur ? `${cur}\n${droppedText}` : droppedText);
    }
  };

  const send = () => { if (pendingAttachments) return; if (voice.mode === "dictation" && voice.phase !== "idle") stopVoiceCall(); void sendAgentMessage(); };
  const suggestions = AGENT_SUGGESTIONS;

  return (
    <div
      ref={panelRef}
      className={`agent-panel ${dragOver ? "ag-drag" : ""}`}
      style={panelSize.style}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <div className="ag-width-handle" {...panelSize.separator} />
      <div className="ag-head">
        {codexOpen && <CodexConsole onClose={() => setCodexOpen(false)} />}
        <IcSparkles size={18} />
        <b>创作助手</b>
        <span style={{ flex: 1 }} />
        <button className="icon-btn" title="创作助手设置" aria-label="创作助手设置" onClick={() => useUi.getState().openSettings("agent")}><IcGear size={17} /></button>
        <button
          className={`icon-btn ${inCall ? "on" : ""}`}
          title={
            inCall
              ? voice.mode === "dictation" ? "取消本次听写" : "挂断语音通话"
              : "语音通话：像打电话一样说话，说完自动识别并交给助手，回复会朗读出来（需在设置里配好「语音识别」模型）"
          }
          onClick={() => (inCall ? stopVoiceCall() : void startVoiceCall())}
        >
          <IcMic size={17} />
        </button>
        {running ? <button className="btn sm ag-head-stop" title="停止本轮思考或生成" aria-label="停止本轮思考或生成" onClick={stopAssistant}><IcClose size={14} /><span>停止</span></button> : null}
        <details className="ag-more">
          <summary className="icon-btn" title="更多助手工具" aria-label="更多助手工具">···</summary>
          <div className="ag-more-pop"><button className="btn sm" onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); setCodexOpen(true); }}>文件夹任务…</button></div>
        </details>
        <button className="icon-btn" title="清空对话" onClick={clear} disabled={running}>
          <IcTrash size={17} />
        </button>
      </div>
      <div className="ag-msgs" ref={listRef}>
        {messages.length === 0 ? (
          <div className="ag-welcome">
            <IcSparkles size={40} />
            <h2>聊想法、生成、修改，都在这里</h2>
            <p>描述想做的画面，生成后接着说要改哪里。也可把画布图片拖进来，或直接提问。</p>
            <div className="ag-sugg">
              {suggestions.map((s) => (
                <button key={s} className="ag-sugg-chip" onClick={() => setDraft(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <Fragment key={m.id}>{
            m.role === "user" ? (
              <div key={m.id} className="ag-msg user">
                {m.images?.length ? (
                  <div className="ag-uimgs">
                    {m.images.map((s, i) => (
                      <Thumb key={i} src={s} alt="" />
                    ))}
                  </div>
                ) : null}
                {m.media?.length ? <div className="ag-umedia">{m.media.map((media, i) => <div className="ag-message-video" key={`${media.src}-${i}`}><VideoThumb src={media.src} title={media.name} /><small>{media.name}{media.dur ? ` · ${fmtDur(media.dur)}` : ""}</small></div>)}</div> : null}
                {m.text ? <div className="ag-bubble">{m.text}</div> : null}
              </div>
            ) : // 按消息产生时的模式渲染，保留原轨迹、问题、结果与编辑入口。
            (m.kind ?? "agent") === "chat" && !m.steps?.length && !m.question && !m.results?.length ? (
              <ChatAssistantMsg key={m.id} m={m} active={m.id === activeMessageId} />
            ) : (
              <AgentAssistantMsg key={m.id} m={m} active={m.id === activeMessageId} />
            )}
            {messageRuns.has(m.id) ? <AgentRunFeed runId={messageRuns.get(m.id)} /> : null}
            </Fragment>,
          )
        )}
        <AgentRunFeed excludeRunIds={[...linkedRuns.keys()]} />
        <CanvasPlanCards />
      </div>

      {inCall && voice.mode === "call" ? <VoiceCallOverlay v={voice} onHangup={stopVoiceCall} /> : null}
      <VoiceDraftReview />

      <div className="ag-input-wrap">
        {attachments.length || mediaAttachments.length ? (
          <div className="ag-attach">
            {attachments.map((s, i) => (
              <span key={i} className="ag-att-item">
                <Thumb src={s} alt="" />
                <button className="ag-att-del" aria-label={`移除参考图 ${i + 1}`} onClick={() => removeAttachment(i)}>
                  <IcClose size={11} />
                </button>
              </span>
            ))}
            {mediaAttachments.map((media, i) => <span key={media.src} className={`ag-att-item ag-att-video${media.dur ? " has-duration" : ""}`}>
              <VideoThumb src={media.src} title={media.name} />
              {media.dur ? <small className="ag-att-duration">{fmtDur(media.dur)}</small> : null}
              <button className="ag-att-del" title={`移除视频 ${media.name}`} aria-label={`移除视频 ${media.name}`} onClick={() => removeMediaAttachment(i)}><IcClose size={11} /></button>
            </span>)}
          </div>
        ) : null}
        {pendingAttachments ? <small role="status" className="ag-attachment-status">正在添加附件…</small> : null}
        <div className={`ag-input-row${inputRows === 2 ? " compact" : ""}`}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={(e) => {
              void pickFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="ag-compose">
          <textarea
            ref={inputRef}
            className="textarea"
            rows={inputRows}
            placeholder={
              awaiting
                ? "正在等你的选择：点上方选项，或在这里输入自己的想法后回车…"
                : "聊聊想法，或描述要生成、修改的内容…（可拖入图片、视频）"
            }
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault();
                void pickFiles(Array.from(e.clipboardData.files));
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          {selectedCount ? <div className="ag-compose-tools"><button className="ag-reference-action" aria-label={`引用所选 ${selectedCount} 张`} disabled={running} onClick={referenceSelection}><IcPlus size={12} />引用所选 {selectedCount} 张</button></div> : null}
          </div>
          <div className="ag-input-actions">
            <span className="ag-in-tools">
              <button className="icon-btn" title="添加参考图（也可直接粘贴图片）" aria-label="添加参考图（也可直接粘贴图片）" onClick={() => fileRef.current?.click()}><IcImage size={18} /></button>
              <button className="icon-btn" disabled={inCall || running} title="长段听写：点击结束后自动转简体并纠错整理，原文可恢复" aria-label="长段听写：点击结束后自动转简体并纠错整理，原文可恢复" onClick={() => void voiceInputOnce()}><IcMic size={17} /></button>
            </span>
          <button className="send-btn" aria-label="发送" disabled={!!pendingAttachments || (running && !awaiting) || (awaiting ? !draft.trim() : !draft.trim() && !attachments.length && !mediaAttachments.length)} onClick={send}>
            {running && !awaiting ? <IcLoading size={18} /> : <IcSend size={18} />}
          </button>
          </div>
        </div>
      </div>
    </div>
  );
}

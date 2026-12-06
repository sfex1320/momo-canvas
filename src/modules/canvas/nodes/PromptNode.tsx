import { lazy, memo, Suspense, useMemo, useRef, useState } from "react";
import { useReactFlow, type NodeProps } from "@xyflow/react";
import { NodeShell, PortOut } from "../NodeShell";
import { IcResizeCorner, IcText } from "../../../ui/icons";
import { clamp } from "../../../core/utils";
import { useBoard } from "../../../core/stores/boardStore";
import { toast } from "../../../core/stores/uiStore";
import {useBoardInputVersion} from '../../../core/stores/boardSelectors';
import { collectImageRefsFor } from "../../../core/runner";
import { Thumb } from "../../../ui/Thumb";
import { PromptToolsBtn } from "../../../ui/PromptToolsBtn";
import { AtTextArea, type AtTextAreaHandle } from "../../../ui/AtTextArea";
import type { PromptData } from "../../../core/types";

const SkillPicker = lazy(() => import("../../agent/AgentSkillPicker").then(m => ({ default: m.AgentSkillPicker })));
const AppliedSkills = lazy(() => import("../../agent/AgentSkillPicker").then(m => ({ default: m.AppliedSkills })));

/** 与本提示词共同接入同一个下游生成节点的上游图片（供 @ 引用；含组成员图） */
function useSiblingImages(id: string) {
  const inputVersion = useBoardInputVersion(useBoard,id,true);
  const edges = useBoard((s) => s.edges);
  return useMemo(() => {
    const targets = edges.filter((e) => e.source === id).map((e) => e.target);
    const out: { src: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const t of targets) {
      // 复用 runner 的参考图收集（与 collectUpstream 同序、含组展开），保证 @图N 编号与发给模型时一致
      for (const r of collectImageRefsFor(t)) {
        if (seen.has(r.src)) continue;
        seen.add(r.src);
        out.push(r);
      }
    }
    return out;
  }, [inputVersion, edges, id]);
}

export const PromptNode = memo(function PromptNode({ id, data, selected }: NodeProps) {
  const d = data as PromptData;
  const upd = useBoard((s) => s.updateData);
  const boardId = useBoard((s) => s.activeId);
  const images = useSiblingImages(id);
  const editorRef = useRef<AtTextAreaHandle>(null);
  const { getZoom } = useReactFlow();
  const [previewSize, setPreviewSize] = useState<{ editorWidth: number; editorHeight: number }>();
  const start = useRef<{ x: number; y: number; w: number; h: number; zoom: number }>(null);
  const width = previewSize?.editorWidth ?? clamp(Number(d.editorWidth) || 290, 250, 760);
  const height = previewSize?.editorHeight ?? clamp(Number(d.editorHeight) || 134, 90, 560);
  const count = d.text?.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const resize = (w: number, h: number) => ({ editorWidth: Math.round(clamp(w, 250, 760)), editorHeight: Math.round(clamp(h, 90, 560)) });
  const saveSize = (w: number, h: number) => {
    const size = resize(w, h);
    if (size.editorWidth !== width || size.editorHeight !== height) upd(id, size, { commit: true, historyStep: true, bumpRev: false });
  };

  const insertAt = (label: string) => {
    if (editorRef.current) {
      editorRef.current.insertToken(label);
      return;
    }
    upd(id, { text: `${d.text}${d.text && !d.text.endsWith(" ") ? " " : ""}@${label} ` });
  };

  return (
    <NodeShell
      id={id}
      title="提示词"
      icon={<IcText size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={width}
      headExtra={<>
        <PromptToolsBtn key={boardId} value={d.text} image={images[0]?.src}
          readSelection={() => editorRef.current?.readSelection()}
          onApply={(text, expected) => {
            const state = useBoard.getState();
            const live = state.nodes.find(node => node.id === id && node.type === "prompt")?.data as PromptData | undefined;
            if (state.activeId !== boardId || !live || (expected !== undefined && live.text !== expected)) {
              toast("提示词已变化，请重新选取要调整的内容", "err");
              return false;
            }
            upd(id, { text }, { commit: true, historyStep: true });
            return true;
          }} />
        <Suspense fallback={null}><SkillPicker key={boardId} canvas disabled={false} onApply={(_, skill) => {
          const state = useBoard.getState();
          if (state.activeId !== boardId) return;
          const live = state.nodes.find(node => node.id === id)?.data as PromptData | undefined;
          if (!live) return;
          upd(id, { appliedSkills: [...(live.appliedSkills ?? []).filter(previous => previous.id !== skill.id), skill] }, { commit: true, historyStep: true });
        }} /></Suspense>
      </>}
    >
      <div className="mnode-body">
        {images.length ? (
          <div className="ref-strip">
            <span className="rs-lab">同路参考图 · 点击引用到提示词</span>
            <div className="rs-chips">
              {images.map((im, i) => (
                <button
                  key={im.label}
                  className="img-chip nodrag"
                  title={`插入引用（如：图${i + 1} 把背景换成夜景）· 发给模型时按「图${i + 1}」编号`}
                  onClick={() => insertAt(im.label)}
                >
                  <Thumb src={im.src} alt="" />
                  <b>图{i + 1}</b>
                  {im.label !== `图${i + 1}` ? <span className="ic-name">{im.label}</span> : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {d.appliedSkills?.length ? <Suspense fallback={null}><AppliedSkills skills={d.appliedSkills} onRemove={skillId =>
          upd(id, { appliedSkills: d.appliedSkills?.filter(skill => skill.id !== skillId) }, { commit: true, historyStep: true })} /></Suspense> : null}
        <div className="ta-wrap prompt-node-editor">
          <AtTextArea
            ref={editorRef}
            rows={5}
            style={{ height, maxHeight: "none", resize: "none" }}
            placeholder="描述你想要的画面…"
            value={d.text}
            onChange={(t) => upd(id, { text: t }, { commit: true })}
            refs={images}
          />
          <span className="ta-count" title="只统计文字和数字">{count} 字</span>
          {selected && <button
            className="prompt-resize nodrag momo-node-control"
            title="拖动调整提示词框宽高，也可使用方向键"
            aria-label="调整提示词框大小"
            onPointerDown={e => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              start.current = { x: e.clientX, y: e.clientY, w: width, h: height, zoom: getZoom() };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={e => {
              const p = start.current;
              if (p && e.currentTarget.hasPointerCapture(e.pointerId)) setPreviewSize(resize(p.w + (e.clientX - p.x) / p.zoom, p.h + (e.clientY - p.y) / p.zoom));
            }}
            onPointerUp={e => {
              const p = start.current;
              if (p && e.currentTarget.hasPointerCapture(e.pointerId)) {
                const size = resize(p.w + (e.clientX - p.x) / p.zoom, p.h + (e.clientY - p.y) / p.zoom);
                if (size.editorWidth !== p.w || size.editorHeight !== p.h) upd(id, size, { commit: true, historyStep: true, bumpRev: false });
              }
              start.current = null;
              setPreviewSize(undefined);
            }}
            onLostPointerCapture={() => { start.current = null; setPreviewSize(undefined); }}
            onKeyDown={e => {
              const delta: Record<string, [number, number]> = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
              const step = delta[e.key];
              if (!step) return;
              e.preventDefault();
              e.stopPropagation();
              saveSize(width + step[0], height + step[1]);
            }}
          ><IcResizeCorner size={14} /></button>}
        </div>
      </div>
      <PortOut kind="text" />
    </NodeShell>
  );
});

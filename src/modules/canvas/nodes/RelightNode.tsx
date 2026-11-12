/**
 * 打光节点 — 上游图片重新布光：大球拖光源（光色/亮度/轮廓光实时预演）/ 六向预设 / 颜色 / 智能模式
 */
import { memo, useMemo, useState } from "react";
import type { NodeProps } from "@xyflow/react";
import { NodeShell, OutModeToggle, PortIn, PortOut } from "../NodeShell";
import { EditSurface } from "../EditSurface";
import { IcArrowU, IcArrowD, IcBulb, IcCopy, IcLoading, IcRefresh, IcSun, IcGrid, IcFlame, IcSparkles, IcRotate, IcOrbit, IcLayers, IcEdit, IcEye, IcEyeOff } from "../../../ui/icons";
import { ModelPicker } from "../../../ui/ModelPicker";
import { Switch } from "../../../ui/kit";
import { SpherePad } from "../../../ui/SpherePad";
import { PopSelect } from "../../../ui/PopSelect";
import { useBoard } from "../../../core/stores/boardStore";
import {useBoardInputVersion} from '../../../core/stores/boardSelectors';
import { toast } from "../../../core/stores/uiStore";
import { collectUpstream, runFlow } from "../../../core/runner";
import { buildRelightPrompt, LIGHT_DIRS, LIGHT_PRESETS, lightLevel, lightPhrase, MAX_AUX_LIGHTS } from "../../../core/cameraLight";
import { Thumb } from "../../../ui/Thumb";
import type { AuxiliaryLight, LightProperties, RelightData } from "../../../core/types";

/** 预设光色：空 = 自然光；暖光 / 冷光 / 粉调 / 青调 */
const SWATCHES = ["#FFD9A0", "#A8C8FF", "#FF9AA2", "#9AE6D8"];
const lightIcons = {daylight:<IcSun size={14}/>,window:<IcGrid size={14}/>,candle:<IcFlame size={14}/>,lamp:<IcBulb size={14}/>,neon:<IcSparkles size={14}/>,reflector:<IcRotate size={14}/>,rim:<IcOrbit size={14}/>,fill:<IcLayers size={14}/>,custom:<IcEdit size={14}/>};

export const RelightNode = memo(function RelightNode({ id, data, selected }: NodeProps) {
  const d = data as RelightData;
  const summary = typeof data.agentSummary === "string" ? data.agentSummary : undefined;
  const detail = typeof data.reportDetail === "string" ? data.reportDetail : undefined;
  const upd = useBoard((s) => s.updateData);
  const inputVersion = useBoardInputVersion(useBoard,id);
  const edges = useBoard((s) => s.edges);
  const up = useMemo(() => collectUpstream(id), [inputVersion, edges, id]);
  const upImage = up.images[0];
  const mode = d.outMode ?? "image";
  const running = d.status === "running";
  const main = d.results?.[d.picked ?? 0];
  const promptPreview = buildRelightPrompt(d, up.texts);
  const [selectedLight, setSelectedLight] = useState("main");
  const auxiliary = d.auxiliaryLights ?? [];
  const selectedSource = auxiliary.find(l => l.id === selectedLight);
  const sourceId = selectedSource?.id ?? "main";
  const source = selectedSource ?? { ...d.mainLight, id: "main", azimuth: d.azimuth, elevation: d.elevation, brightness: d.brightness, color: d.color };
  const sources = [{ ...d.mainLight, id: "main", azimuth: d.azimuth, elevation: d.elevation }, ...auxiliary];
  const updateSource = (key: string, patch: Partial<Omit<AuxiliaryLight, "id">>) => {
    if (key !== "main") {
      upd(id, { auxiliaryLights: auxiliary.map(l => l.id === key ? { ...l, ...patch } : l), smart: false });
      return;
    }
    const { azimuth, elevation, brightness, color, ...properties } = patch;
    upd(id, { ...(azimuth !== undefined ? { azimuth } : {}), ...(elevation !== undefined ? { elevation } : {}),
      ...(brightness !== undefined ? { brightness } : {}), ...(color !== undefined ? { color } : {}),
      ...(Object.keys(properties).length ? { mainLight: { ...d.mainLight, ...properties } } : {}), smart: false });
  };
  const updateLight = (patch: Partial<Omit<AuxiliaryLight, "id">>) => updateSource(sourceId, patch);
  const reorder = (offset: number) => {
    const index = auxiliary.findIndex(l => l.id === sourceId), next = index + offset;
    if (index < 0 || next < 0 || next >= auxiliary.length) return;
    const copy = [...auxiliary]; [copy[index], copy[next]] = [copy[next], copy[index]];
    upd(id, { auxiliaryLights: copy });
  };

  const reset = () =>
    { setSelectedLight("main"); upd(id, { azimuth: 0, elevation: 0, brightness: 50, color: "", rim: false, smart: false, mainLight: undefined, auxiliaryLights: [] }); };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptPreview);
      toast("打光提示词已复制", "ok");
    } catch {
      toast("复制失败", "err");
    }
  };

  return (
    <NodeShell
      id={id}
      title="打光"
      icon={<IcBulb size={17} />}
      status={d.status}
      error={d.error}
      selected={selected}
      width={330}
      headExtra={
        <span className="acts nodrag">
          <OutModeToggle id={id} mode={mode} />
          <button className="icon-btn" title="重置打光参数" aria-label="重置打光参数" onClick={reset}>
            <IcRefresh size={15} />
          </button>
        </span>
      }
    >
      <div className="mnode-body">
        <div className="sp-stage nodrag nopan" title="选择编号后拖动光源；前后按钮切换半球；Shift 精调；双击复位当前光源">
          <SpherePad
            mode="light"
            az={source.azimuth}
            el={source.elevation}
            image={upImage}
            lightColor={source.color || undefined}
            brightness={source.enabled === false ? 0 : source.brightness}
            rim={d.rim}
            dimmed={d.smart}
            markers={sources.map((l, index) => ({ id: l.id, az: l.azimuth, el: l.elevation, label: `${lightLevel(index)} ${l.name ?? ""}`, enabled: l.enabled !== false }))}
            selectedId={sourceId}
            onSelect={setSelectedLight}
            onMarkerChange={(key, az, el) => updateSource(key, { azimuth: az, elevation: el })}
            onChange={(az, el) => updateLight({ azimuth: az, elevation: el })}
          />
        </div>
        <div className="cl-lights nodrag nopan nokey" data-node-interactive>
          <div className="cl-source-list" aria-label="光源列表">
            {sources.map((l, index) => <button type="button" key={l.id} className={`chip${sourceId === l.id ? " on" : ""}`} aria-pressed={sourceId === l.id} onClick={() => setSelectedLight(l.id)} title={l.name || lightLevel(index)}>{index + 1} · {lightLevel(index)}{l.enabled === false ? "（关）" : ""}</button>)}
            <button type="button" className="chip" disabled={auxiliary.length >= MAX_AUX_LIGHTS} title="最多 4 个辅助光，覆盖五点布光并减少标记遮叠" onClick={() => {
              const key = crypto.randomUUID();
              upd(id, { auxiliaryLights: [...auxiliary, { id: key, enabled: true, name: "", azimuth: -60 + auxiliary.length * 45, elevation: 30, brightness: 30, color: "", preset: "fill", occlusion: "none" }], smart: false });
              setSelectedLight(key);
            }}>新增辅助光</button>
          </div>
          <div className="cl-source-actions">
            <span>当前：{lightLevel(sources.findIndex(l => l.id === sourceId))}</span>
            <Switch label="当前光源开关" on={source.enabled !== false} onChange={enabled => updateLight({ enabled })} />
            {sourceId !== "main" ? <>
              <button className="icon-btn" aria-label="光源上移" title={auxiliary[0]?.id === sourceId ? "已是第一个辅助光" : "光源上移"} disabled={auxiliary[0]?.id === sourceId} onClick={() => reorder(-1)}><IcArrowU size={15}/></button>
              <button className="icon-btn" aria-label="光源下移" title={auxiliary[auxiliary.length - 1]?.id === sourceId ? "已是最后一个辅助光" : "光源下移"} disabled={auxiliary[auxiliary.length - 1]?.id === sourceId} onClick={() => reorder(1)}><IcArrowD size={15}/></button>
              <button className="chip" onClick={() => { upd(id, { auxiliaryLights: auxiliary.filter(l => l.id !== sourceId) }); setSelectedLight("main"); }}>删除光源</button>
            </> : null}
          </div>
        </div>
        <div className="chips nodrag">
          {LIGHT_DIRS.map((L) => (
            <button
              key={L.label}
              className={`chip ${!d.smart && source.azimuth === L.az && source.elevation === L.el ? "on" : ""}`}
              onClick={() => updateLight({ azimuth: L.az, elevation: L.el })}
            >
              {L.label}
            </button>
          ))}
        </div>
        <div className="slider-row" title="0% 很暗 · 50% 正常曝光 · 100% 很亮">
          <span>亮度</span>
          <input style={{backgroundSize: `${source.brightness}% var(--sp-1), 100% var(--sp-1)`}}
            type="range"
            className="range nodrag"
            min={0}
            max={100}
            step={5}
            aria-label="当前光源亮度"
            value={source.brightness}
            disabled={d.smart}
            onChange={(e) => updateLight({ brightness: +e.target.value })}
          />
          <b>{source.brightness}%</b>
        </div>
        <div className="ctl-row nodrag">
          <span>颜色</span>
          <span className="swatches">
            <button
              className={`swatch none ${!source.color ? "on" : ""}`}
              title="自然白光（不指定颜色）"
              onClick={() => updateLight({ color: "" })}
            />
            {SWATCHES.map((c) => (
              <button
                key={c}
                className={`swatch ${source.color === c ? "on" : ""}`}
                style={{ background: c }}
                title={c}
                onClick={() => updateLight({ color: c })}
              />
            ))}
            <label
              className={`swatch custom ${source.color && !SWATCHES.includes(source.color) ? "on" : ""}`}
              title="自定义光色"
              style={source.color && !SWATCHES.includes(source.color) ? { background: source.color } : undefined}
            >
              <input
                type="color"
                value={source.color || "#ffffff"}
                onChange={(e) => updateLight({ color: e.target.value })}
              />
            </label>
          </span>
        </div>
        <details className="cl-details nodrag nopan nokey" data-node-interactive>
          <summary>光源属性与遮挡</summary>
          <div className="cl-fields">
            <label className="cl-field"><span>名称</span><input className="input sm" aria-label="光源名称" maxLength={60} placeholder="可选名称" value={source.name ?? ""} onChange={e => updateLight({ name: e.target.value })} /></label>
            <div className="cl-field"><span>属性</span><PopSelect triggerIcon aria-label="光源属性" value={source.preset ?? "daylight"} options={LIGHT_PRESETS.map(p => ({ ...p, icon: lightIcons[p.value] }))} onChange={preset => updateLight({ preset: preset as LightProperties["preset"] })} /></div>
            {source.preset === "custom" ? <label className="cl-field"><span>属性说明</span><input className="input sm" aria-label="光源属性说明" maxLength={160} placeholder="如柔光箱漫射、暖色壁面反射" value={source.description ?? ""} onChange={e => updateLight({ description: e.target.value })} /></label> : null}
            {([['azimuth', '水平', -180, 180], ['elevation', '俯仰', -85, 85]] as const).map(([key, label, min, max]) => <div className="slider-row" key={key}>
              <span>{label}</span><input aria-label={`当前光源${label}`} type="range" className="range nodrag" min={min} max={max} step="any" value={source[key]} style={{ backgroundSize: `${(source[key] - min) / (max - min) * 100}% var(--sp-1), 100% var(--sp-1)` }} onChange={e => updateLight({ [key]: +e.target.value })} /><b>{Math.round(source[key])}°</b>
            </div>)}
            <div className="cl-field"><span>光路遮挡</span><PopSelect triggerIcon aria-label="光路遮挡" value={source.occlusion ?? "none"} options={[{ value: "none", label: "无", icon:<IcEye size={14}/> }, { value: "partial", label: "局部遮挡", icon:<IcLayers size={14}/> }, { value: "strong", label: "明显遮挡", icon:<IcEyeOff size={14}/> }]} onChange={occlusion => updateLight({ occlusion: occlusion as LightProperties["occlusion"] })} /></div>
            {source.occlusion && source.occlusion !== "none" ? <label className="cl-field"><span>遮挡物</span><input className="input sm" aria-label="光路遮挡物" maxLength={120} placeholder="如树叶、百叶窗、人物" value={source.occluder ?? ""} onChange={e => updateLight({ occluder: e.target.value })} /></label> : null}
          </div>
        </details>
        <div className="ctl-row nodrag" title="在主体边缘加一圈轮廓光，把主体从背景里分离出来">
          <span>轮廓光</span>
          <Switch on={d.rim} onChange={(v) => upd(id, { rim: v })} />
        </div>
        <div className="ctl-row nodrag" title="开启后由模型分析画面，自动设计最佳打光方案">
          <span>智能模式</span>
          <Switch on={d.smart} onChange={(v) => upd(id, { smart: v })} />
        </div>
        <div className="gen-sum">
          <IcBulb size={13} />
          <span>
            {d.smart
              ? "智能打光：模型自动设计布光方案"
              : `${lightLevel(sources.findIndex(l => l.id === sourceId))}：${lightPhrase(source.azimuth, source.elevation)}（${Math.round(source.azimuth)}° / ${Math.round(source.elevation)}°）`}
          </span>
        </div>
        {mode === "image" ? (
          <>
            <details className="prompt-out prompt-preview nodrag nopan" data-node-interactive>
              <summary>出图提示词（随参数实时更新）</summary>
              <div className="po-head"><span>{d.smart ? "智能模式由模型设计布光" : "当前亮度、光色与方向"}</span><button className="icon-btn" title="复制提示词" aria-label="复制提示词" onClick={() => void copyPrompt()}><IcCopy size={14} /></button></div>
              <textarea className="textarea nowheel" rows={5} readOnly value={promptPreview} />
            </details>
            <ModelPicker role="image" value={d.modelId} onChange={(v) => upd(id, { modelId: v })} />
            <button className="btn primary nodrag" disabled={running} onClick={() => void runFlow(id)}>
              {running ? <IcLoading size={17} /> : <IcBulb size={17} />}
              {running ? "打光中…" : "生成打光效果"}
            </button>
            {main ? (
              <EditSurface id={id} src={main}>
                <Thumb className="img-main" src={main} alt="" res />
              </EditSurface>
            ) : running ? (
              <div className="skeleton">
                <span>正在重新布光…</span>
              </div>
            ) : null}
            {summary ? <div className="enh-report" aria-label="图片处理说明">{summary}</div> : null}
            {summary ? <p className="gp-hint">使用已选绘画模型，原图保留；生成新结果会按次计费。</p> : null}
            {detail ? <details className="nodrag nowheel"><summary className="gp-hint">详细记录</summary><p className="gp-hint">{detail}</p></details> : null}
            {running && main ? (
              <div className="progress-line">
                <IcLoading size={14} />
                正在重新布光…
              </div>
            ) : null}
          </>
        ) : (
          <div className="prompt-out nodrag">
            <div className="po-head">
              <span>输出的打光提示词（随参数实时更新）</span>
              <button className="icon-btn" title="复制提示词" aria-label="复制提示词" onClick={() => void copyPrompt()}>
                <IcCopy size={14} />
              </button>
            </div>
            <textarea className="textarea nowheel" rows={5} readOnly value={promptPreview} />
          </div>
        )}
      </div>
      <PortIn />
      <PortOut kind={mode === "prompt" ? "text" : "image"} />
    </NodeShell>
  );
});

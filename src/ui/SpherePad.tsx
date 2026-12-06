/**
 * 球面方位编辑器（LibLib 式大球） — 打光（光源）与多角度（机位）节点共用
 *  中央大圆内嵌上游参考图（= 主体所在的「星球」），太阳/相机图标在球面轨道上环绕；
 *  轨迹球交互：从当前角度连续拖动，Shift 精调；点击在当前半球定位，可切换前后半球。
 *  light 模式额外做「打光实时预演」：光色从光源方向晕染到画面上、亮度压暗/提亮、逆光或轮廓光时亮边。
 *  camera 模式额外做「取景预演」：景别驱动画面推拉（特写放大 / 远景缩小）+ 视线锥。
 */
import { useId, useRef, useState } from "react";
import { useThumb } from "./Thumb";
import { advanceSphereDrag, dragSpherePoint, projectSpherePoint } from "../core/cameraLight";

const R = 96; // 球面轨道半径
const CORE = 58; // 内嵌画面圆半径
const RAD = Math.PI / 180;

/** 景别 → 画面推拉比例（特写拉近 / 远景推远） */
const SHOT_SCALE = [1.34, 1.16, 1, 0.86, 0.74];

export function SpherePad({
  az,
  el,
  image,
  mode,
  lightColor,
  brightness = 50,
  rim,
  shot,
  dimmed,
  markers,
  selectedId,
  onSelect,
  onMarkerChange,
  onChange,
}: {
  /** 水平方位角：0 正前方，负左正右，±180 背后 */
  az: number;
  /** 垂直仰角：正上负下 */
  el: number;
  /** 中央展示的参考图（上游图片） */
  image?: string;
  /** light = 光源（太阳）；camera = 机位（相机） */
  mode: "light" | "camera";
  /** light：光色（空 = 自然白光） */
  lightColor?: string;
  /** light：亮度 0-100（50 正常），驱动预演的压暗/提亮 */
  brightness?: number;
  /** light：轮廓光开关（逆光时自动有亮边） */
  rim?: boolean;
  /** camera：景别 0-4（特写→远景），驱动画面推拉 */
  shot?: number;
  /** 智能模式：参数不生效，标记弱化显示 */
  dimmed?: boolean;
  markers?: { id: string; az: number; el: number; label: string; enabled: boolean }[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onMarkerChange?: (id: string, az: number, el: number) => void;
  onChange: (az: number, el: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<{ pointerId: number; az: number; el: number; x: number; y: number; moved: boolean; marker: boolean; fine: boolean; sourceId?: string; atRim?: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const thumb = useThumb(image);

  const cosE = Math.cos(el * RAD);
  const projected = projectSpherePoint(az, el);
  const x = projected.x * R;
  const y = projected.y * R;
  /** 深度（朝向观察者为正）：决定前/背面表现 */
  const depth = Math.cos(az * RAD) * cosE;
  const front = depth >= 0;
  const len = Math.hypot(x, y) || 1;
  /**  tether：从图标到画面圆边缘 */
  const tx = (x / len) * (CORE + 5);
  const ty = (y / len) * (CORE + 5);

  const glowColor = lightColor || "#FFE9C4";
  const glowA = 0.12 + (brightness / 100) * 0.4;
  const veil = brightness < 50 ? { c: "#06080F", a: ((50 - brightness) / 50) * 0.42 } : { c: "#FFFFFF", a: ((brightness - 50) / 50) * 0.22 };
  const showRim = mode === "light" && (rim || !front);
  const zoom = mode === "camera" ? (SHOT_SCALE[shot ?? 2] ?? 1) : 1;

  // 按下不改角度，区分拖动和点击，避免抓住已有标记时跳回前面。
  const limitEl = mode === "camera" ? 60 : 85;
  const oppositeAz = Math.round(Math.abs(az) === 90 ? az + Math.sign(az) : az >= 0 ? 180 - az : -180 - az);
  const toVb = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * 240 - 120, y: ((e.clientY - b.top) / b.height) * 240 - 120 };
  };
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const marker = (e.target as Element).closest(".sp-mark");
    const sourceId = marker?.getAttribute("data-source-id") ?? selectedId;
    const source = markers?.find(m => m.id === sourceId);
    if (sourceId) onSelect?.(sourceId);
    drag.current = { pointerId: e.pointerId, az: source?.az ?? az, el: source?.el ?? el, x: e.clientX, y: e.clientY, moved: false, marker: !!marker, fine: e.shiftKey, sourceId };
    setDragging(true);
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    const b = ref.current?.getBoundingClientRect();
    if (!d || d.pointerId !== e.pointerId || !b?.width) return;
    e.stopPropagation();
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    const speed = d.fine ? 0.25 : 1;
    const next = advanceSphereDrag(d, dx / b.width * 240 / R * speed, dy / b.height * 240 / R * speed, limitEl);
    const a = Math.round(next.az * 100) / 100, e1 = Math.round(next.el * 100) / 100;
    if (d.sourceId && onMarkerChange) onMarkerChange(d.sourceId, a, e1);
    else onChange(a, e1);
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    drag.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (e.type !== "pointerup" || d.moved || d.marker) return;
    const p = toVb(e), start = projectSpherePoint(d.az, d.el);
    const next = dragSpherePoint(d.az, d.el, p.x / R - start.x, p.y / R - start.y, limitEl);
    onChange(Math.round(next.az * 100) / 100, Math.round(next.el * 100) / 100);
  };

  const mark = (
    <g data-source-id={selectedId} transform={`translate(${x},${y}) scale(${front ? 1 : 0.9})`} className={`sp-mark ${mode} ${front ? "" : "back"}${markers?.find(m => m.id === selectedId)?.enabled === false ? " off" : ""}`}>
      <title>
        {`${mode === "light" ? "光源" : "机位"} · 水平 ${Math.round(az)}° / 垂直 ${Math.round(el)}°${front ? "" : "（背面）"} —— 拖动标记，前后切换保留投影位置`}
      </title>
      <circle r={17} className="sp-hit" />
      {!front ? <circle r={14} className="sp-back-ring" /> : null}
      {mode === "light" ? (
        <>
          {front ? <circle r={17} fill={`url(#spHalo${uid})`} /> : null}
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line
              key={a}
              x1={Math.cos(a * RAD) * 7.4}
              y1={Math.sin(a * RAD) * 7.4}
              x2={Math.cos(a * RAD) * 11.4}
              y2={Math.sin(a * RAD) * 11.4}
              className="sp-ray"
            />
          ))}
          <circle r={5.4} className="sp-sun" style={lightColor ? { fill: lightColor } : undefined} />
        </>
      ) : (
        <>
          <rect x={-3.6} y={-9.4} width={7.2} height={3.4} rx={1.4} className="sp-cam" />
          <rect x={-8.8} y={-6.4} width={17.6} height={12.8} rx={2.8} className="sp-cam" />
          <circle r={3.5} className="sp-lens" />
          <circle r={1.4} className="sp-lens-core" />
        </>
      )}
      {markers ? <text x={13} y={-12} className="sp-number">{markers.findIndex(m => m.id === selectedId) + 1}</text> : null}
    </g>
  );

  return (
    <div className="sphere-control nodrag nopan nokey" data-node-interactive>
    <div className="sp-status"><span>{mode === "light" ? "光源方位" : "相机机位"}</span><b className={`sp-side${front ? "" : " back"}`}>{front ? "正面半球" : mode === "light" ? "背面 · 逆光" : "背面半球"}</b></div>
    <svg
      ref={ref}
      className={`sphere-pad nodrag nopan ${dimmed ? "dim" : ""}`}
      viewBox="-120 -120 240 240"
      style={{ cursor: dragging ? "grabbing" : "grab", touchAction: "none" }}
      aria-label={mode === "light" ? "拖动调整光源方位" : "拖动调整相机机位"}
      tabIndex={0}
      onKeyDown={e => {
        const offsets: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
        const delta = offsets[e.key];
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        const step = e.shiftKey ? 1 : 5;
        onChange(((az + delta[0] * step + 540) % 360) - 180, Math.max(-limitEl, Math.min(limitEl, el + delta[1] * step)));
      }}
      data-dragging={dragging || undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onLostPointerCapture={onUp}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => { e.stopPropagation(); onChange(0, 0); }}
    >
      <defs>
        <clipPath id={`spClip${uid}`}>
          <circle r={CORE} />
        </clipPath>
        {/* 球体体积感：左上受光、右下暗部 */}
        <radialGradient id={`spShade${uid}`} cx="0.38" cy="0.34" r="0.85">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.10" />
          <stop offset="62%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#05070f" stopOpacity="0.38" />
        </radialGradient>
        {/* 打光预演：以光源位置为中心的晕染 */}
        <radialGradient id={`spGlow${uid}`} gradientUnits="userSpaceOnUse" cx={x} cy={y} r={120}>
          <stop offset="0%" stopColor={glowColor} stopOpacity={front ? glowA : 0} />
          <stop offset="55%" stopColor={glowColor} stopOpacity={front ? glowA * 0.45 : 0} />
          <stop offset="100%" stopColor={glowColor} stopOpacity={0} />
        </radialGradient>
        {/* 光源图标光晕 */}
        <radialGradient id={`spHalo${uid}`}>
          <stop offset="0%" stopColor={glowColor} stopOpacity="0.85" />
          <stop offset="100%" stopColor={glowColor} stopOpacity="0" />
        </radialGradient>
        <filter id={`spBlur${uid}`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>

      {/* 球面玻璃罩与经纬网格 */}
      <circle r={R} className="sp-dome" />
      <ellipse rx={R} ry={R * 0.32} className="sp-grid" />
      <ellipse rx={R * 0.32} ry={R} className="sp-grid" />
      <circle r={(R + CORE) / 2} className="sp-grid soft" />

      {/* 背面使用虚线；标记始终置顶，避免被参考图完全遮住。 */}
      {!front ? <line x1={x} y1={y} x2={tx} y2={ty} className="sp-tether back" /> : null}

      {/* 中央画面（主体星球） */}
      <g clipPath={`url(#spClip${uid})`}>
        {thumb ? (
          <g transform={`scale(${zoom})`}>
            <image href={thumb} x={-CORE} y={-CORE} width={CORE * 2} height={CORE * 2} preserveAspectRatio="xMidYMid slice" />
          </g>
        ) : (
          <circle r={CORE} className="sp-photo" />
        )}
        <circle r={CORE} fill={`url(#spShade${uid})`} />
        {mode === "light" ? (
          <>
            <circle r={CORE} fill={`url(#spGlow${uid})`} />
            {veil.a > 0.005 ? <circle r={CORE} fill={veil.c} opacity={veil.a} /> : null}
          </>
        ) : null}
      </g>
      <circle r={CORE} className="sp-core-ring" />
      {!thumb && <g className="sp-subject-guide" pointerEvents="none">
        <path d="M-24 25 V15 Q-24 4 0 3 Q24 4 24 15 V25Z" /><circle cy={-11} r={12} />
        <path className="sp-target-ticks" d="M-29 -30h10m-10 0v10m58-10h-10m10 0v10m-58 38h10m-10 0v-10m58 10h-10m10 0v-10" />
      </g>}
      <g className="sp-compass" pointerEvents="none" textAnchor="middle">
        <text y={-R - 8}>上</text><text y={R + 13}>下</text>
        <text x={-R - 11} y={4}>左</text><text x={R + 11} y={4}>右</text>
      </g>
      {/* 轮廓光 / 逆光：画面边缘亮圈 */}
      {showRim ? <circle r={CORE - 1} fill="none" stroke={glowColor} strokeWidth={3.2} opacity={rim ? 0.65 : 0.45} filter={`url(#spBlur${uid})`} /> : null}

      {/* 正面： tether 实线 + 视线锥 + 图标 */}
      {front ? <line x1={x} y1={y} x2={tx} y2={ty} className="sp-tether" /> : null}
      {front && mode === "camera" && len > 12 ? (
        <polygon
          points={`${x},${y} ${(-y / len) * CORE * 0.82},${(x / len) * CORE * 0.82} ${(y / len) * CORE * 0.82},${(-x / len) * CORE * 0.82}`}
          className="sp-cone"
        />
      ) : null}
      {markers?.filter(m => m.id !== selectedId).map(m => {
        const p = projectSpherePoint(m.az, m.el), index = markers.indexOf(m);
        const back = Math.cos(m.az * RAD) < 0;
        return <g key={m.id} data-source-id={m.id} transform={`translate(${p.x * R},${p.y * R})`} className={`sp-mark sp-secondary light${back ? " back" : ""}${m.enabled ? "" : " off"}`}>
          <title>{`${index + 1} · ${m.label}${m.enabled ? "" : "（关闭）"} · 拖动调整方位`}</title>
          <circle r={17} className="sp-hit" /><circle r={11} className="sp-source-dot" />
          <text className="sp-number" textAnchor="middle" dy=".35em">{index + 1}</text>
        </g>;
      })}
      {mark}
    </svg>
    <div className="sp-hemispheres"><button type="button" className={`chip${front ? " on" : ""}`} onClick={() => !front && onChange(oppositeAz, el)}>前面</button><button type="button" className={`chip${front ? "" : " on"}`} onClick={() => front && onChange(oppositeAz, el)}>背面</button><span>水平 {Math.round(az)}° · 俯仰 {Math.round(el)}°</span></div>
    </div>
  );
}

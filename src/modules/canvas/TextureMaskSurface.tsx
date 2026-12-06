import { useLayoutEffect, useRef, type PointerEvent } from 'react';

export type MaskTool = 'paint' | 'protect';
type Point = { x: number; y: number };
export type MaskStroke = { tool: MaskTool; diameter: number; points: Point[] };
type Size = { w: number; h: number };

function drawStroke(ctx: CanvasRenderingContext2D, stroke: MaskStroke) {
  const [start, ...rest] = stroke.points;
  if (!start) return;
  ctx.lineWidth = stroke.diameter;
  ctx.beginPath();
  if (rest.length) {
    ctx.moveTo(start.x, start.y);
    for (const point of rest) ctx.lineTo(point.x, point.y);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(start.x, start.y, stroke.diameter / 2, 0, Math.PI * 2);
  ctx.fill();
}

function rasterize(canvas: HTMLCanvasElement, size: Size, strokes: MaskStroke[], preview: boolean) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法绘制选区');
  ctx.save();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / size.w, canvas.height / size.h);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const tool of ['paint', 'protect'] as const) {
    ctx.strokeStyle = ctx.fillStyle = preview ? tool === 'paint' ? '#fa516c' : '#2cc7b6' : 'white';
    ctx.globalCompositeOperation = !preview && tool === 'protect' ? 'destination-out' : 'source-over';
    for (const stroke of strokes) if (stroke.tool === tool) drawStroke(ctx, stroke);
  }
  ctx.restore();
}

export async function makeTextureMask(size: Size, strokes: MaskStroke[]): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size.w; canvas.height = size.h;
  try {
    rasterize(canvas, size, strokes, false);
    const ctx = canvas.getContext('2d')!;
    let selected = false;
    for (let y = 0; !selected && y < size.h; y += 64) {
      const pixels = ctx.getImageData(0, y, size.w, Math.min(64, size.h - y)).data;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) { selected = true; break; }
    }
    if (!selected) throw Error('请先涂抹要去纹的背景，当前选区为空');
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('无法保存选区')), 'image/png'));
  } finally { canvas.width = canvas.height = 1; }
}

export function TextureMaskSurface({ size, strokes, tool, diameter, onStroke }: {
  size: Size; strokes: MaskStroke[]; tool: MaskTool | null; diameter: number; onStroke: (stroke: MaskStroke) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null), draft = useRef<MaskStroke | null>(null);
  const brush = useRef<HTMLSpanElement>(null);
  const pointer = useRef<number | null>(null), frame = useRef(0);
  const ratio = Math.min(1, 1600 / Math.max(size.w, size.h));
  const redraw = () => {
    if (ref.current) rasterize(ref.current, size, draft.current ? [...strokes, draft.current] : strokes, true);
  };
  useLayoutEffect(() => {
    draft.current = null; pointer.current = null; if (brush.current) brush.current.hidden = true; redraw();
    return () => { cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [strokes, size, tool]);
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) * size.w / r.width, y: (e.clientY - r.top) * size.h / r.height };
  };
  const showBrush = (e: PointerEvent<HTMLCanvasElement>) => {
    const tip = brush.current;
    if (!tip || !tool || e.pointerType === 'touch') return;
    const r = e.currentTarget.getBoundingClientRect();
    tip.hidden = false;
    tip.style.left = (e.clientX - r.left) + 'px';
    tip.style.top = (e.clientY - r.top) + 'px';
  };
  return <><canvas className="mt-mask"  aria-label="背景选区" hidden={!tool} ref={ref}
    width={Math.max(1, Math.round(size.w * ratio))} height={Math.max(1, Math.round(size.h * ratio))}
    onPointerEnter={showBrush}
    onPointerLeave={() => { if (brush.current) brush.current.hidden = true; }}
    onPointerDown={e => {
      if (!tool || pointer.current !== null || e.button !== 0) return;
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
      pointer.current = e.pointerId; draft.current = { tool, diameter, points: [point(e)] }; redraw();
    }}
    onPointerMove={e => {
      showBrush(e);
      if (e.pointerId !== pointer.current || !draft.current) return;
      draft.current.points.push(point(e));
      if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; redraw(); });
    }}
    onPointerUp={e => {
      if (pointer.current !== e.pointerId || !draft.current) return;
      const stroke = draft.current; stroke.points.push(point(e));
      draft.current = null; pointer.current = null; onStroke(stroke);
    }}
    onLostPointerCapture={() => { if (draft.current) { draft.current = null; pointer.current = null; redraw(); } }}
  /><span hidden ref={brush} aria-hidden="true" className={'mt-brush mt-brush-' + tool}
    style={{width: diameter / size.w * 100 + '%', height: diameter / size.h * 100 + '%'}}/></>;
}

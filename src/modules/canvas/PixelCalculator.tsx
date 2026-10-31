import { useRef, useState } from "react";
import { calculatePixels, calculateScale, pixelParamPairs, scaleParamCandidates, scaleValueForParam, type PixelMode, type ScaleBasis } from "../../core/pixelCalculator";
import type { ComfyExposedParam } from "../../core/types";
import { NumberInput } from "../../ui/NumberInput";
import { PopLayer, PopSelect } from "../../ui/PopSelect";
import { toast } from "../../core/stores/uiStore";
import { IcClose, IcCopy, IcImage, IcRows } from "../../ui/icons";

type CalcMode = PixelMode | "scale";

export function PixelCalculator({ params, values, onApply }: { params: ComfyExposedParam[]; values: Record<string, string | number | boolean>; onApply: (patch: Record<string, number>) => void }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CalcMode>("k");
  const [k, setK] = useState(4), [mp, setMp] = useState(8);
  const [ratio, setRatio] = useState("1:1"), [rw, setRw] = useState(1), [rh, setRh] = useState(1);
  const [width, setWidth] = useState(2048), [height, setHeight] = useState(2048);
  const [align, setAlign] = useState(16), [target, setTarget] = useState("");
  // 倍率换算：当前宽高复用 width/height，目标宽高独立保存
  const [tWidth, setTWidth] = useState(4096), [tHeight, setTHeight] = useState(4096);
  const [basis, setBasis] = useState<ScaleBasis>("width");
  const [scaleTarget, setScaleTarget] = useState("");
  const pairs = pixelParamPairs(params);
  const pair = pairs.find(p => p.id === target) ?? pairs[0];
  const scales = scaleParamCandidates(params);
  const scale = scales.find(p => p.key === scaleTarget) ?? scales[0];
  const [a, b] = ratio === "custom" ? [rw, rh] : ratio.split(":").map(Number);
  const result = mode === "scale" ? null : calculatePixels(mode, mode === "k" ? k : mp, a, b, width, height, align);
  const scaleResult = mode === "scale" ? calculateScale(width, height, tWidth, tHeight, basis) : null;
  // 乘后尺寸可能有浮点尾巴，展示保留两位小数；倍率本体用 ratioText 精确小数
  const fmtDim = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : String(Number(n.toFixed(2))));
  const icon = <IcImage size={14}/>;
  const numeric = (label: string, value: number, set: (v: number) => void) => <label>{label}<NumberInput className="input sm" aria-label={label} min={0.001} step="any" value={value} onChange={e => set(Number(e.target.value))}/></label>;
  return <><button ref={anchor} className={`gd-up-toggle${open ? " on" : ""}`} onClick={() => {
    if (!open && pair) {
      const w = Number(values[pair.width.key] ?? pair.width.value), h = Number(values[pair.height.key] ?? pair.height.value);
      setWidth(w); setHeight(h);
      // 倍率换算的当前宽高与宽高模式同源；目标缺省翻倍，改起来顺手
      setTWidth(w * 2); setTHeight(h * 2);
    }
    setOpen(v => !v);
  }}>计算器</button>{open && <PopLayer anchorRef={anchor} up onClose={() => setOpen(false)} className="gp-scope pixel-calculator">
    <header><b>尺寸计算器</b><button className="icon-btn" aria-label="关闭计算器" onClick={() => setOpen(false)}><IcClose size={15}/></button></header>
    <div className="pixel-modes">{([["k","长边 K"],["mp","总像素"],["size","宽高换算"],["scale","倍率换算"]] as const).map(([value,label]) => <button key={value} className={mode === value ? "on" : ""} onClick={() => setMode(value)}>{label}</button>)}</div>
    {mode === "scale" ? <div className="pixel-fields">
      {numeric("当前宽（px）",width,setWidth)}{numeric("当前高（px）",height,setHeight)}
      {numeric("目标宽（px）",tWidth,setTWidth)}{numeric("目标高（px）",tHeight,setTHeight)}
      <label>取倍率基准<PopSelect title="取倍率基准" triggerIcon value={basis} onChange={v=>setBasis(v as ScaleBasis)} options={[{value:"width",label:"按宽（目标宽 ÷ 当前宽）",icon:<IcRows size={14}/>},{value:"height",label:"按高（目标高 ÷ 当前高）",icon:<IcRows size={14}/>}]} up/></label>
      {scales.length > 0 && <label>倍率字段<PopSelect title="倍率字段" triggerIcon value={scale?.key ?? ""} onChange={setScaleTarget} options={scales.map(p=>({value:p.key,label:`#${p.nodeId} · ${p.label}`,icon}))} up/></label>}
    </div> : <div className="pixel-fields">
      {mode === "size" ? <>{numeric("宽（px）",width,setWidth)}{numeric("高（px）",height,setHeight)}</> : <>
        {numeric(mode === "k" ? "长边（K）" : "总像素（百万 / MP）",mode === "k" ? k : mp,mode === "k" ? setK : setMp)}
        <label>目标比例<PopSelect title="目标比例" triggerIcon value={ratio} onChange={setRatio} options={["1:1","2:3","3:2","3:4","4:3","9:16","16:9","21:9","custom"].map(v=>({value:v,label:v === "custom" ? "自定义" : v,icon}))}/></label>
        {ratio === "custom" && <>{numeric("比例宽",rw,setRw)}{numeric("比例高",rh,setRh)}</>}
      </>}
      <label>像素对齐<PopSelect title="像素对齐" triggerIcon value={String(align)} onChange={v=>setAlign(Number(v))} options={[1,8,16,32,64].map(v=>({value:String(v),label:v === 1 ? "整数像素" : `${v} 的倍数`,icon:<IcRows size={14}/>}))}/></label>
      {pairs.length > 0 && <label>填入位置<PopSelect title="填入位置" triggerIcon value={pair.id} onChange={setTarget} options={pairs.map(p=>({value:p.id,label:`#${p.width.nodeId} · ${p.width.label}`,icon}))}/></label>}
    </div>}
    {mode === "scale" ? <p className="gp-hint">按所选基准取精确倍率，乘另一维得实际尺寸；倍率不做像素对齐截断。两维比例不同时，单一等比倍率无法同时命中目标宽高。</p>
      : <p className="gp-hint">1K = 长边 1024 像素；1 MP = 100 万像素。对齐后比例可能略变。</p>}
    {mode === "scale" ? <div className="pixel-result" aria-live="polite">{scaleResult ? <>
      <b>× {scaleResult.approx ? "≈ " : ""}{scaleResult.ratioText}</b>
      <span>乘后实际：{fmtDim(scaleResult.width)} × {fmtDim(scaleResult.height)} px（按{scaleResult.basisLabel}取倍率）</span>
      {scaleResult.approx ? <small>倍率是循环小数，显示为 6 位近似；回填/复制使用完整精度 {String(scaleResult.ratio)}。</small> : null}
      {scaleResult.aspectMismatch ? <small className="pixel-warn">两维比例不同：按{scaleResult.basisLabel}的倍率乘出{scaleResult.otherLabel} = {fmtDim(scaleResult.otherActual)} px，与目标 {scaleResult.otherTarget.toLocaleString()} px 不一致——无法用单一倍率同时命中两维。</small>
        : <small>宽高同时命中目标，等比倍率成立。</small>}
    </> : <span>请输入正数宽高。</span>}</div> : <div className="pixel-result" aria-live="polite">{result ? <><b>{result.width} × {result.height}</b><span>{result.mp.toFixed(3)} MP · {result.k.toFixed(2)}K · {result.ratio}</span><small>{result.pixels.toLocaleString()} 像素</small></> : <span>请输入正数，单边最大 65536 像素。</span>}</div>}
    {mode === "scale" ? <>
      {scale ? <button className="btn primary" disabled={!scaleResult} title={scaleResult ? `回填 × ${scaleResult.approx ? "≈ " : ""}${scaleResult.ratioText}（乘后 ${fmtDim(scaleResult.width)} × ${fmtDim(scaleResult.height)} px）` : undefined} onClick={() => { if (scaleResult) { onApply({[scale.key]: scaleValueForParam(scaleResult.ratio)}); setOpen(false); } }}>填写倍率 → {scale.label}</button>
        : <button className="btn primary" disabled={!scaleResult} onClick={() => { if (scaleResult) { void navigator.clipboard.writeText(String(scaleResult.ratio)).then(() => toast(`已复制倍率 × ${scaleResult.approx ? "≈ " : ""}${scaleResult.ratioText}（完整精度）`, "ok")).catch(() => toast("复制失败，请手动选择文本复制", "err")); } }}><IcCopy size={14}/> 复制倍率数值</button>}
      {!scale && <p className="gp-hint">当前模板未暴露可靠的放大倍数字段（如 scale_by / upscale_by / scale_factor）——可复制数值后手动粘贴，或在模板编辑器勾选该参数。</p>}
    </> : <>
      {!pair && <p className="gp-hint">模板未暴露同一节点的宽、高数值参数，可先计算，再到模板中配置。</p>}
      <button className="btn primary" disabled={!result || !pair} onClick={() => { if (result && pair) { onApply({[pair.width.key]:result.width,[pair.height.key]:result.height}); setOpen(false); } }}>填写宽高</button>
    </>}
  </PopLayer>}</>;
}

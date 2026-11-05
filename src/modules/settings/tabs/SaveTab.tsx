/**
 * 设置面板 · 图片保存页
 */
import { useState, type DragEvent } from "react";
import { Switch, TxBadge } from "../../../ui/kit";
import { PopSelect } from "../../../ui/PopSelect";
import { useSettings } from "../../../core/stores/settingsStore";
import { toast } from "../../../core/stores/uiStore";
import { isTauri } from "../../../core/utils";
import { IcFolder, IcArrowL, IcArrowR, IcClose, IcPlus } from "../../../ui/icons";
import { openFolder } from "../../../core/external";
import { appendPatternBlock, movePatternBlock, parsePattern, removePatternBlock, serializePattern, type NamePattern } from "../../../core/namePattern";
import { type Settings } from "../../../core/types";
import { SetCard, SetCollapse, SetPage, SetRow } from "../SetUI";

/** 命名模板可用变量 */
const NAME_VARS: { token: string; label: string; sample: string }[] = [
  { token: "{date}", label: "日期", sample: "20260718" },
  { token: "{time}", label: "时间", sample: "153042" },
  { token: "{model}", label: "模型", sample: "gpt-image-2" },
  { token: "{prompt}", label: "提示词", sample: "赛博朋克城市夜景" },
  { token: "{size}", label: "分辨率", sample: "2560x1440" },
  { token: "{ratio}", label: "比例", sample: "16x9" },
  { token: "{n}", label: "序号", sample: "1" },
  { token: "{seed}", label: "随机种子", sample: "12345" },
];

const PATTERN_DRAG = "application/x-momo-name-block";
const SEPARATORS = ["_", "-", ".", " ", ""];
const separatorLabel = (value: string) => value === "" ? "无" : value === " " ? "空格" : value;

/** 模板实时示例：把变量替换成样例值，直观看到最终文件名 */
function PatternPreview({ pattern }: { pattern: string }) {
  let out = pattern;
  for (const v of NAME_VARS) out = out.split(v.token).join(v.sample);
  return (
    <div className="save-preview">
      <span className="save-preview-lab">示例</span>
      <b className="save-preview-name">{out || "（空模板将使用 momo_日期_时间）"}.png</b>
      <span className="save-preview-note">序号按同前缀文件依次递增</span>
    </div>
  );
}

export function SaveTab() {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const patch = (part: Partial<Settings["save"]>) => update("save", { ...settings.save, ...part });
  const [patternEdit, setPatternEdit] = useState<{ source: string; value: NamePattern } | null>(null);
  const pattern = patternEdit?.source === settings.save.pattern ? patternEdit.value : parsePattern(settings.save.pattern);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const savePattern = (next: NamePattern) => {
    const source = serializePattern(next);
    setPatternEdit({ source, value: next });
    patch({ pattern: source });
  };
  const editPatternText = (source: string) => {
    setPatternEdit(null);
    patch({ pattern: source });
  };
  const addVariable = (token: string) => {
    if (!NAME_VARS.some((v) => v.token === token) || pattern.blocks.some((b) => b.kind === "variable" && b.value === token)) return;
    savePattern(appendPatternBlock(pattern, { kind: "variable", value: token }));
  };
  const acceptDrop = (e: DragEvent, index: number) => {
    if (!e.dataTransfer.types.includes(PATTERN_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    setDropIndex(index);
  };
  const onDrop = (e: DragEvent, index: number) => {
    if (!e.dataTransfer.types.includes(PATTERN_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    setDropIndex(null);
    const data = e.dataTransfer.getData(PATTERN_DRAG);
    if (data.startsWith("variable:")) {
      const token = data.slice(9);
      if (NAME_VARS.some((v) => v.token === token) && !pattern.blocks.some((b) => b.kind === "variable" && b.value === token)) {
        savePattern(movePatternBlock(appendPatternBlock(pattern, { kind: "variable", value: token }), pattern.blocks.length, index));
      }
    } else if (/^block:\d+$/.test(data)) savePattern(movePatternBlock(pattern, Number(data.slice(6)), index));
  };
  const openSaveDir = async () => {
    if (!isTauri || !settings.save.dir.trim()) return;
    try {
      let exists: boolean | undefined;
      try {
        const fs = await import("@tauri-apps/plugin-fs");
        exists = await fs.exists(settings.save.dir);
      } catch {
        // 文件系统权限不足时，交由系统打开结果判断，不扩大权限范围。
      }
      if (exists === false) throw new Error("文件夹不存在");
      await openFolder(settings.save.dir);
    } catch {
      toast(`文件夹不存在或无法打开：${settings.save.dir}`, "err");
    }
  };

  const pickDir = async () => {
    if (!isTauri) {
      toast("浏览器预览模式无法选择文件夹", "err");
      return;
    }
    const { open } = await import("@tauri-apps/plugin-dialog");
    const dir = await open({ directory: true, title: "选择图片保存文件夹" });
    if (typeof dir === "string") patch({ dir });
  };

  return (
    <SetPage title="图片保存" desc="“另存为”和自动保存写入磁盘的位置、格式与命名。画布生成的内容另外会自动收录进资产库，两者互不影响。">
      <SetCard title="位置与格式">
        <SetRow label="保存文件夹" stack>
          <input className="input sm set-input-grow" aria-label="保存文件夹" value={settings.save.dir} placeholder="尚未选择…" onChange={(e) => patch({ dir: e.target.value })} />
          <button className="btn sm" onClick={() => void pickDir()}>
            <IcFolder size={14} /> 浏览…
          </button>
          <button className="btn sm" disabled={!isTauri || !settings.save.dir.trim()} title={!isTauri ? "需要桌面版才能打开文件夹" : !settings.save.dir.trim() ? "尚未选择文件夹" : "在资源管理器中打开保存文件夹"} onClick={() => void openSaveDir()}>
            <IcFolder size={14} /> 打开文件夹
          </button>
        </SetRow>
        <SetRow label="保存格式">
          <PopSelect
            aria-label="保存格式"
            triggerIcon
            value={settings.save.format}
            options={[
              { value: "png", label: "PNG", desc: "无损", icon: <TxBadge t="PNG" /> },
              { value: "jpeg", label: "JPG", desc: "体积小", icon: <TxBadge t="JPG" /> },
              { value: "webp", label: "WebP", desc: "兼顾两者", icon: <TxBadge t="WEBP" wide /> },
            ]}
            onChange={(v) => patch({ format: v as Settings["save"]["format"] })}
          />
        </SetRow>
        <SetRow label="写入 PNG 元信息" desc="把提示词、模型、seed、生成时间写进 PNG 文件" help="以 iTXt 文本块写入，不重新编码图像、画质零损失，所有看图软件都兼容。仅对 PNG 生效。">
          <Switch label="写入 PNG 元信息" on={settings.save.embedMeta} onChange={(v) => patch({ embedMeta: v })} />
        </SetRow>
        <SetRow label="生成后自动保存" desc="每次生成成功都按上面的规则写入保存文件夹">
          <Switch label="生成后自动保存" on={settings.save.autoSave} onChange={(v) => patch({ autoSave: v })} />
        </SetRow>
      </SetCard>

      <SetCard title="命名模板" desc="拖动区块排序，点击区块之间的连接符切换。" help="也可用每个区块的左右按钮排序。可选区块点击或拖入即可加入；自定义文字原样保留。" actions={<button className="btn sm" disabled={!settings.save.pattern} onClick={() => editPatternText("")}>清空</button>}>
        <div className="save-pattern-label">已用区块</div>
        <div className={`save-pattern-used${dropIndex === pattern.blocks.length ? " over" : ""}`} aria-label="已用命名区块" onDragOver={(e) => acceptDrop(e, pattern.blocks.length)} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropIndex(null); }} onDrop={(e) => onDrop(e, pattern.blocks.length)}>
          {pattern.blocks.map((block, i) => {
            const name = block.kind === "variable" ? NAME_VARS.find((v) => v.token === block.value)?.label ?? block.value : "自定义文字";
            return (
              <div className="save-pattern-pair" key={i}>
                {i > 0 ? <button className="save-pattern-separator" title={`连接符：${separatorLabel(pattern.separators[i - 1])}，点击切换`} aria-label={`第 ${i} 个连接符：${separatorLabel(pattern.separators[i - 1])}`} onClick={() => {
                  const separators = [...pattern.separators];
                  separators[i - 1] = SEPARATORS[(SEPARATORS.indexOf(separators[i - 1]) + 1) % SEPARATORS.length];
                  savePattern({ ...pattern, separators });
                }}>{separatorLabel(pattern.separators[i - 1])}</button> : null}
                <div className={`save-pattern-block${dropIndex === i ? " over" : ""}`} onDragOver={(e) => acceptDrop(e, i)} onDrop={(e) => onDrop(e, i)}>
                  <span className="save-pattern-handle" draggable title={`拖动排序：${name}`} onDragStart={(e) => { e.dataTransfer.setData(PATTERN_DRAG, `block:${i}`); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDropIndex(null)}>⠿</span>
                  {block.kind === "text" ? <input className="input sm save-pattern-text" aria-label={`自定义文字 ${i + 1}`} value={block.value} onChange={(e) => savePattern({ ...pattern, blocks: pattern.blocks.map((b, n) => n === i ? { ...b, value: e.target.value } : b) })} /> : <span className="save-pattern-name" title={block.value}>{name}</span>}
                  <div className="save-pattern-actions">
                    <button className="icon-btn" title={`左移${name}`} aria-label={`左移第 ${i + 1} 个区块`} disabled={i === 0} onClick={() => savePattern(movePatternBlock(pattern, i, i - 1))}><IcArrowL size={12} /></button>
                    <button className="icon-btn" title={`右移${name}`} aria-label={`右移第 ${i + 1} 个区块`} disabled={i === pattern.blocks.length - 1} onClick={() => savePattern(movePatternBlock(pattern, i, i + 1))}><IcArrowR size={12} /></button>
                    <button className="icon-btn" title={`移除${name}`} aria-label={`移除第 ${i + 1} 个区块`} onClick={() => savePattern(removePatternBlock(pattern, i))}><IcClose size={12} /></button>
                  </div>
                </div>
              </div>
            );
          })}
          {!pattern.blocks.length ? <span className="save-pattern-empty">点击或拖入下方区块</span> : null}
        </div>
        <div className="save-pattern-label">可选区块</div>
        <div className="save-pattern-options">
          {NAME_VARS.filter((v) => !pattern.blocks.some((b) => b.kind === "variable" && b.value === v.token)).map((v) => <button key={v.token} className="btn sm" draggable title={`加入${v.label}（${v.token}）`} onClick={() => addVariable(v.token)} onDragStart={(e) => { e.dataTransfer.setData(PATTERN_DRAG, `variable:${v.token}`); e.dataTransfer.effectAllowed = "copy"; }} onDragEnd={() => setDropIndex(null)}><IcPlus size={12} />{v.label}</button>)}
          <button className="btn sm" onClick={() => savePattern(appendPatternBlock(pattern, { kind: "text", value: "自定义文字" }))}><IcPlus size={12} />自定义文字</button>
        </div>
        <PatternPreview pattern={settings.save.pattern} />
        <SetCollapse title="直接编辑文本">
          <input className="input sm" aria-label="命名模板" value={settings.save.pattern} onChange={(e) => editPatternText(e.target.value)} />
        </SetCollapse>
      </SetCard>
    </SetPage>
  );
}

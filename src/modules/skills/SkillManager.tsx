/**
 * Skill 管理器 — 导入 / 查看 / 启停 / 收藏 / 删除
 *  - 导入 SKILL.md（快速 Skill）或 .momoskill 包（需 JSZip，懒加载）
 *  - 列表显示名称、版本、来源、适用位置、启用状态
 *  - 查看完整指令、变量定义
 *  - 内置 Skill 可删除，重启不补回；可手动恢复已删除内置项
 */
import { useEffect, useRef, useState } from "react";
import { Modal, Row } from "../../ui/kit";
import {InfoTip} from "../../ui/InfoTip";
import {AskCard} from "../director/AskCard";
import "../director/director.css";
import { newSkill, useSkills } from "../../core/stores/skillStore";
import { useUi } from "../../core/stores/uiStore";
import { toast } from "../../core/stores/uiStore";
import { importSkillMd } from "../../core/skillImport";
import { analyzeSkillMeta, type SkillKindAnalysis } from "../../core/skillAnalyzer";
import { errMsg } from "../../core/utils";
import { SkillDirectoryTools } from './SkillDirectoryTools';
import { purposesOfSkill } from '../../core/skillPurpose';
import {compatibilitySkillWarning} from '../../core/skillSystem';
import { IcWarn, IcWand, IcStar, IcTrash, IcUpload, IcCheck, IcSparkles, IcGrid, IcText, IcImage, IcVideo, IcTag, IcEdit, IcPlus } from "../../ui/icons";
import { SKILL_CONTEXTS, SKILL_CONTEXT_LABEL, SKILL_PURPOSE_LABEL, type SkillPurpose, type MomoSkill, type SkillContext } from "../../core/skillTypes";

/** 标签与合法表统一走 skillTypes 的单一来源（新增工位上下文只改那里） */
const CONTEXT_LABEL: Record<SkillContext, string> = SKILL_CONTEXT_LABEL;
const ALL_CONTEXTS = SKILL_CONTEXTS;

type SkillFilter = "all" | "text" | "image" | "video" | "uncategorized";
export const SKILL_FILTER_CONTEXTS: Record<"text" | "image" | "video", readonly SkillContext[]> = {
  text: ["prompt.text"],
  image: ["prompt.image", "agent.image", "studio.image", "poster.layout", "ecom.layout"],
  video: ["prompt.video", "agent.video", "director.project", "director.segment", "studio.director", "studio.mv"],
};

export function skillMatchesFilter(skill: Pick<MomoSkill, "contexts">, filter: SkillFilter): boolean {
  if (filter === "all") return true;
  if (filter === "uncategorized") return skill.contexts.length === 0;
  return skill.contexts.some((context) => SKILL_FILTER_CONTEXTS[filter].includes(context));
}

export function countSkillFilters(skills: readonly Pick<MomoSkill, "contexts">[]): Record<SkillFilter, number> {
  const counts = { all: skills.length, text: 0, image: 0, video: 0, uncategorized: 0 };
  for (const skill of skills) {
    for (const filter of ["text", "image", "video", "uncategorized"] as const) {
      if (skillMatchesFilter(skill, filter)) counts[filter]++;
    }
  }
  return counts;
}

const SKILL_FILTER_OPTIONS = [
  { value: "all", label: "全部", icon: IcGrid },
  { value: "text", label: "文本", icon: IcText },
  { value: "image", label: "图片", icon: IcImage },
  { value: "video", label: "视频", icon: IcVideo },
  { value: "uncategorized", label: "未分类", icon: IcTag },
] as const;

const PHASE_LABEL: Record<string, string> = {
  analyze: "分析",
  authoring: "创作",
  "model-adapter": "模型适配",
  validate: "校验",
};

export function SkillManager() {
  const open = useUi((s) => s.skillMgrOpen);
  const close = () => useUi.getState().setSkillMgrOpen(false);
  const skills = useSkills((s) => s.skills);
  const loaded = useSkills((s) => s.loaded);
  const deletedBuiltinCount = useSkills((s) => s.deletedBuiltinIds.length);
  const toggleEnabled = useSkills((s) => s.toggleEnabled);
  const toggleStarred = useSkills((s) => s.toggleStarred);
  const remove = useSkills((s) => s.remove);
  const install = useSkills((s) => s.install);
  const [viewing, setViewing] = useState<MomoSkill | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ name: string; description: string; instructions: string; command?: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [filter, setFilter] = useState<SkillFilter>("all");
  const [pendingDelete,setPendingDelete]=useState<MomoSkill|null>(null);
  const [imports, setImports] = useState<MomoSkill[]>([]);
  const savingImport=useRef(false);
  const reviewImport = (skill: MomoSkill) => setImports(old => [...old, { ...skill, purposes: purposesOfSkill(skill) }]);
  useEffect(()=>{if(!open)setPendingDelete(null);},[open]);
  /** AI 分型分析（kind/triggers）：分析 → 预览 → 用户点应用才写入 */
  const [analysis, setAnalysis] = useState<SkillKindAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // 打开管理器时确保 store 已加载（未加载就导入会把内置 Skill 与已存数据整体覆盖落盘）
  useEffect(() => {
    if (open && !loaded) void useSkills.getState().init();
  }, [open, loaded]);

  if (!open) return null;
  const counts = countSkillFilters(skills);
  const visibleSkills = skills.filter((s) => skillMatchesFilter(s, filter)).sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || b.updatedAt - a.updatedAt);

  /** 打开详情（同时退出编辑态与上一次的分型分析） */
  const openView = (s: MomoSkill | null) => {
    setViewing(s);
    setEditing(false);
    setAnalysis(null);
    setDraft(null);
  };
  const setSkillMetadata = (skill: MomoSkill) => {
    setViewing(skill);
    if (!editing) void install(skill).catch(error => toast(errMsg(error), "err"));
  };

  /** 导入文件：SKILL.md 直接解析；.momoskill 用 JSZip 解压后调 importSkillPackage */
  const onFiles = async (files: FileList) => {
    setWarnings([]);
    for (const f of Array.from(files)) {
      try {
        if (/\.md$/i.test(f.name)) {
          const text = await f.text();
          const r = importSkillMd(f.name, text);
          reviewImport(r.skill);
          if (r.warnings.length) setWarnings((w) => [...w, ...r.warnings]);
          toast(`请确认 Skill「${r.skill.name}」的职能与位置`, "ok");
        } else if (/\.momoskill$/i.test(f.name) || /\.zip$/i.test(f.name)) {
          // JSZip 懒加载解压成「路径 → 内容」映射；.momoskill 走完整包，普通 zip 按 Claude 风格找 SKILL.md
          const {importSkillArchive}=await import('../../core/skillArchive');
          const r=await importSkillArchive(await f.arrayBuffer(),/\.momoskill$/i.test(f.name));
          reviewImport(r.skill);
          if (r.warnings.length) setWarnings((w) => [...w, ...r.warnings]);
          toast(`已读取 Skill「${r.skill.name}」，确认后入库`, "ok");
          // 打开详情视图让用户确认/勾选适用位置（导入向导轻量版）
        } else {
          toast(`不支持的文件类型：${f.name}（支持 .md 和 .momoskill）`, "err");
        }
      } catch (e) {
        toast(`导入失败：${errMsg(e)}`, "err");
      }
    }
  };

  return (
    <Modal
      title={viewing ? `${editing ? "编辑" : "查看"} Skill · ${viewing.name}` : "Skill 管理"}
      onClose={() => (pendingDelete ? setPendingDelete(null) : viewing ? openView(null) : close())}
      width={viewing ? 720 : 880}
    >
      <div
        className={`skill-drop${dragOver ? " over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) void onFiles(e.dataTransfer.files);
        }}
      >
        {dragOver ? <div className="skill-drop-mask">松开以导入 Skill（.md / .zip / .momoskill）</div> : null}
      {!viewing && <SkillDirectoryTools onImport={reviewImport} onWarnings={ws => setWarnings(old => [...old, ...ws])}/>}
      {imports[0] && <AskCard text={<div className="skill-import-review"><b>确认导入「{imports[0].name}」</b><p className="set-hint">可承担多个职能，确认后入库。</p>{skills.some(s=>s.id===imports[0].id)&&<p className="set-hint warn">库中已有此 Skill，导入将覆盖正文、参考资料与配置。</p>}<span className="set-hint">承担职能</span><div className="skill-import-options">{(Object.keys(SKILL_PURPOSE_LABEL) as SkillPurpose[]).map(p => {const on=imports[0].purposes?.includes(p)??false;return <button type="button" role="checkbox" aria-checked={on} className={`skill-ctx${on?' on':''}`} key={p} onClick={()=>setImports(old => [{...old[0],purposes:on?old[0].purposes?.filter(x=>x!==p):[...(old[0].purposes??[]),p]},...old.slice(1)])}><span className="skill-ctx-box">{on&&<IcCheck size={10}/>}</span>{SKILL_PURPOSE_LABEL[p]}</button>;})}</div><span className="set-hint">适用位置</span><div className="skill-import-options">{ALL_CONTEXTS.map(c => {const on=imports[0].contexts.includes(c);return <button type="button" role="checkbox" aria-checked={on} className={`skill-ctx${on?' on':''}`} key={c} onClick={()=>setImports(old=>[{...old[0],contexts:on?old[0].contexts.filter(x=>x!==c):[...old[0].contexts,c]},...old.slice(1)])}><span className="skill-ctx-box">{on&&<IcCheck size={10}/>}</span>{CONTEXT_LABEL[c]}</button>;})}</div></div>} okText="确认导入" onCancel={()=>setImports(old=>old.slice(1))} onConfirm={async()=>{if(savingImport.current)return;const skill=imports[0];if(!skill.contexts.length||!skill.purposes?.length){toast('请至少保留一个职能与适用位置','err');return;}savingImport.current=true;try{await install({...skill,purpose:skill.purposes[0]});setImports(old=>old.filter(s=>s!==skill));toast(`已导入「${skill.name}」`,'ok');}catch(e){toast(`导入保存失败：${errMsg(e)}`,'err');}finally{savingImport.current=false;}}}/>}
      {warnings.length > 0 ? (
        <div className="set-hint warn">
          {warnings.map((w, i) => (
            <div key={i} className="skill-manager-warning"><IcWarn size={14}/>{w}</div>
          ))}
        </div>
      ) : null}

      {viewing ? (
        /* ---- 查看 / 编辑详情 ---- */
        <div className="nodrag" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Row gap={8}>
            <span className="kind-ic" style={{ background: "var(--accent-soft, rgba(91,140,255,.15))" }}>
              <IcWand size={14} />
            </span>
            {editing && draft ? (
              <input
                className="input sm nodrag"
                aria-label="Skill 名称"
                style={{ minWidth: 220 }}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            ) : (
              <b style={{ fontSize: 15 }}>{viewing.name}</b>
            )}
            <span className="sec-desc">v{viewing.version}</span>
            <span className="sec-desc">· {PHASE_LABEL[viewing.phase] ?? viewing.phase}</span>
            <span className="sec-desc">· {viewing.source === "builtin" ? "内置" : "导入"}</span>
            <span className="spacer" style={{ flex: 1 }} />
            {!editing ? (
              <button
                className="btn sm"
                disabled={analyzing}
                title="用对话模型读指令正文，判定 rule/workflow 分型并提炼触发条件（预览后手动应用）"
                onClick={() => {
                  setAnalyzing(true);
                  setAnalysis(null);
                  void analyzeSkillMeta(viewing)
                    .then((r) => setAnalysis(r))
                    .catch((e) => toast(`分型分析失败：${errMsg(e)}`, "err"))
                    .finally(() => setAnalyzing(false));
                }}
              >
                <IcSparkles size={13} /> {analyzing ? "分析中…" : "AI 分析分型"}
              </button>
            ) : null}
            {editing && draft ? (
              <>
                <button
                  className="btn sm primary"
                  disabled={savingEdit}
                  onClick={async () => {
                    if (!draft.name.trim() || !draft.instructions.trim()) {
                      toast("请填写 Skill 名称和指令正文", "err");
                      return;
                    }
                    const next = { ...viewing, ...draft, name: draft.name.trim(), description: draft.description.trim() };
                    setSavingEdit(true);
                    try {
                      await install(next);
                      setViewing(useSkills.getState().getById(next.id) ?? next);
                      setEditing(false);
                      setDraft(null);
                      toast("已保存 Skill", "ok");
                    } catch (error) { toast(errMsg(error), "err"); }
                    finally { setSavingEdit(false); }
                  }}
                >
                  保存
                </button>
                <button className="btn sm" disabled={savingEdit} onClick={() => {
                  openView(useSkills.getState().getById(viewing.id) ?? null);
                }}>
                  取消
                </button>
              </>
            ) : (
              <button
                className="btn sm"
                title="编辑名称、描述与指令正文"
                onClick={() => {
                  setDraft({ name: viewing.name, description: viewing.description, instructions: viewing.instructions, command: viewing.command });
                  setEditing(true);
                }}
              >
                编辑
              </button>
            )}
          </Row>
          {editing && draft ? <label>快捷指令
            <input className="input sm nodrag" placeholder="/角色" value={draft.command ?? ""}
              onChange={event => setDraft({ ...draft, command: event.target.value })} />
          </label> : viewing.command && <kbd>{viewing.command}</kbd>}
          {editing && draft ? (
            <input
              className="input sm nodrag"
              placeholder="一句话描述（这个 Skill 什么时候用）"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          ) : viewing.description ? (
            <div className="sec-desc">{viewing.description}</div>
          ) : null}
          {viewing.kind || viewing.triggers?.length ? (
            <div className="sec-desc">
              分型：{viewing.kind === "workflow" ? "工作流型（带分步执行计划）" : "规则型"}
              {viewing.triggers?.length ? ` · 触发：${viewing.triggers.join("；")}` : ""}
            </div>
          ) : null}
          {compatibilitySkillWarning(viewing,skills)&&<p className="set-hint warn">{compatibilitySkillWarning(viewing,skills)}</p>}
          <div className="skill-import-review"><span className="set-hint">承担职能（点击切换）</span><div className="skill-import-options">{(Object.keys(SKILL_PURPOSE_LABEL) as SkillPurpose[]).map(p => {const on=purposesOfSkill(viewing).includes(p);return <button type="button" role="checkbox" aria-checked={on} className={`skill-ctx${on?' on':''}`} key={p} onClick={()=>{const purposes=on?purposesOfSkill(viewing).filter(x=>x!==p):[...purposesOfSkill(viewing),p];if(purposes.length)setSkillMetadata({...viewing,purposes,purpose:purposes[0]});}}><span className="skill-ctx-box">{on&&<IcCheck size={10}/>}</span>{SKILL_PURPOSE_LABEL[p]}</button>;})}</div></div>
          {!!viewing.references?.length && <div className="set-hint">参考资料：{viewing.references.join('、')} <InfoTip>执行时按任务选择，未载入的正文不占列表内存。</InfoTip></div>}
          {analysis ? (
            <div style={{ border: "1px solid var(--border, rgba(128,128,128,.3))", borderRadius: 8, padding: 10, background: "var(--panel)" }}>
              <div style={{ fontSize: 12.5, marginBottom: 4 }}>
                <b>AI 判定：{analysis.kind === "workflow" ? "工作流型" : "规则型"}</b>
                {analysis.note ? <span className="sec-desc"> · {analysis.note}</span> : null}
              </div>
              {analysis.triggers.length ? (
                <div className="sec-desc" style={{ marginBottom: 6 }}>触发条件：{analysis.triggers.join("；")}</div>
              ) : null}
              <Row gap={8}>
                <button
                  className="btn sm primary"
                  onClick={() => {
                    const next = { ...viewing, kind: analysis.kind, triggers: analysis.triggers };
                    install(next);
                    setViewing(next);
                    setAnalysis(null);
                    toast(`已应用分型：${analysis.kind === "workflow" ? "工作流型" : "规则型"}`, "ok");
                  }}
                >
                  应用
                </button>
                <button className="btn sm" onClick={() => setAnalysis(null)}>忽略</button>
                <span className="sec-desc">triggers 只作 Agent 路由提示，不会据此放行任何扣费/写入</span>
              </Row>
            </div>
          ) : null}
          <div>
            <div className="sec-desc" style={{ marginBottom: 4 }}>适用位置</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {ALL_CONTEXTS.map((c) => {
                const on = viewing.contexts.includes(c);
                return (
                  <button
                    type="button"
                    key={c}
                    className={`skill-ctx${on ? " on" : ""}`}
                    aria-pressed={on}
                    onClick={() => {
                      const contexts = on ? viewing.contexts.filter((x) => x !== c) : [...viewing.contexts, c];
                      if (!contexts.length) {
                        toast("至少保留一个适用位置", "err");
                        return;
                      }
                      setSkillMetadata({ ...viewing, contexts });
                    }}
                  >
                    <span className="skill-ctx-box">{on ? <IcCheck size={10} /> : null}</span>
                    {CONTEXT_LABEL[c]}
                  </button>
                );
              })}
            </div>
          </div>
          {viewing.variables.length ? (
            <div>
              <div className="sec-desc" style={{ marginBottom: 4 }}>变量</div>
              {viewing.variables.map((v) => (
                <div key={v.key} style={{ fontSize: 12.5, marginBottom: 2 }}>
                  <b>{v.label}</b>（{v.key}）— {v.type}
                  {v.required ? " · 必填" : ""}
                  {v.hint ? <span className="sec-desc"> · {v.hint}</span> : null}
                </div>
              ))}
            </div>
          ) : null}
          <div>
            <div className="sec-desc" style={{ marginBottom: 4 }}>指令</div>
            {editing && draft ? (
              <textarea
                className="textarea nodrag nowheel"
                aria-label="Skill 指令"
                rows={14}
                style={{ fontSize: 12.5, lineHeight: 1.6 }}
                value={draft.instructions}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
              />
            ) : (
              <pre style={{ whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: 1.6, background: "var(--panel)", padding: 12, borderRadius: "var(--r-md)", maxHeight: 360, overflow: "auto" }}>
                {viewing.instructions || "（空）"}
              </pre>
            )}
          </div>
        </div>
      ) : (
        /* ---- 列表视图 ---- */
        <div className="nodrag">
          <div className="skill-manager-toolbar">
            <button className="btn sm" disabled={!loaded} onClick={() => {
              openView(newSkill({ contexts: ["prompt.text", "agent.image", "agent.video"] }));
              setDraft({ name: "", instructions: "", description: "" });
              setEditing(true);
            }}><IcPlus size={14} />新建 Skill</button>
            <button className="btn sm" onClick={() => fileRef.current?.click()}>
              <IcUpload size={14} /> 导入 Skill
            </button>
            {deletedBuiltinCount > 0 && <button className="btn sm" onClick={()=>useSkills.getState().restoreDeletedBuiltins()}>恢复已删除内置（{deletedBuiltinCount}）</button>}
            <input
              ref={fileRef}
              type="file"
              accept=".md,.momoskill,.zip"
              multiple
              style={{ display: "none" }}
              onChange={(e) => e.target.files && onFiles(e.target.files)}
            />
          </div>
          <div className="skill-manager-filters" role="group" aria-label="Skill 分类筛选">
            {SKILL_FILTER_OPTIONS.map(({ value, label, icon: Icon }) => <button key={value} className={`skill-manager-filter${filter === value ? " on" : ""}`} aria-pressed={filter === value} onClick={() => setFilter(value)}><Icon size={14} /><span>{label}</span><span className="skill-manager-count">{counts[value]}</span></button>)}
          </div>

          {!loaded ? (
            <div className="sec-desc" style={{ padding: "24px 0", textAlign: "center" }}>
              正在加载 Skill 列表…
            </div>
          ) : skills.length === 0 ? (
            <div className="sec-desc" style={{ padding: "24px 0", textAlign: "center" }}>
              还没有 Skill。可以导入 SKILL.md，或在上方恢复已删除的内置 Skill。
            </div>
          ) : visibleSkills.length === 0 ? (
            <div className="skill-manager-empty">此分类还没有 Skill</div>
          ) : (
            <div className="skill-manager-grid">
              {/* 收藏置顶 */}
              {visibleSkills.map((s) => (
                <article
                  key={s.id}
                  className={`skill-manager-card${s.enabled ? "" : " disabled"}`}
                >
                  <div className="skill-manager-card-head">
                    <button className="skill-manager-title" title={`查看 Skill「${s.name}」`} onClick={() => openView(s)}>{s.name}</button>
                    <button
                      className="icon-btn"
                      title={s.starred ? "取消收藏" : "收藏置顶"}
                      aria-label={`${s.starred ? "取消收藏" : "收藏"} Skill「${s.name}」`}
                      aria-pressed={!!s.starred}
                      onClick={() => toggleStarred(s.id)}
                    >
                      <IcStar size={14} style={s.starred ? { fill: "var(--accent)", color: "var(--accent)" } : {}} />
                    </button>
                  </div>
                  <div className="skill-manager-meta">{s.source === "builtin" ? "内置" : "个人"} · v{s.version} · {PHASE_LABEL[s.phase] ?? s.phase} {s.command && <kbd>{s.command}</kbd>}</div>
                  <p className="skill-manager-description" title={s.description || s.instructions.slice(0, 160)}>{s.description || s.instructions.slice(0, 160) || "暂无简介"}</p>
                  <div className="skill-manager-tags">
                    {SKILL_FILTER_OPTIONS.filter((f) => f.value !== "all" && skillMatchesFilter(s, f.value)).map(({ value, label, icon: Icon }) => <span className="skill-manager-tag category" key={value}><Icon size={12} />{label}</span>)}
                    {s.contexts.map((c) => <span className="skill-manager-tag" key={c}>{CONTEXT_LABEL[c] ?? c}</span>)}
                  </div>
                  <div className="skill-manager-card-actions">
                    <button
                      className={`btn sm${s.enabled ? "" : " ghost"}`}
                      title={s.enabled ? "点击禁用" : "点击启用"}
                      aria-pressed={s.enabled}
                      onClick={() => toggleEnabled(s.id)}
                    >
                      {s.enabled ? <IcCheck size={12} /> : null}
                      {s.enabled ? "已启用" : "已禁用"}
                    </button>
                    <button className="btn sm" onClick={() => openView(s)}>查看</button>
                    <button className="btn sm" onClick={() => { openView(s); setDraft({ name: s.name, description: s.description, instructions: s.instructions, command: s.command }); setEditing(true); }}><IcEdit size={12} />编辑</button>
                    <button
                      className="icon-btn danger"
                      title="删除"
                      aria-label={`删除 Skill「${s.name}」`}
                      onClick={() => setPendingDelete(s)}
                    >
                      <IcTrash size={15} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="skill-manager-import-note">支持 SKILL.md（单文件）、Skill zip（Claude 风格）和 .momoskill（完整包）；可把文件直接拖进本窗口导入；当前版本不执行脚本</p>
        </div>
      )}
      </div>
      {pendingDelete && <AskCard danger okText="删除 Skill"
        text={`确定删除 Skill「${pendingDelete.name}」吗？历史生成记录中的快照不受影响。${pendingDelete.source === "builtin" ? "内置项删除后重启不会自动恢复，可通过列表顶部恢复。" : ""}`}
        onCancel={()=>setPendingDelete(null)}
        onConfirm={()=>{remove(pendingDelete.id);setViewing(v=>v?.id===pendingDelete.id?null:v);toast(`已删除「${pendingDelete.name}」`,"ok");setPendingDelete(null);}} />}
    </Modal>
  );
}

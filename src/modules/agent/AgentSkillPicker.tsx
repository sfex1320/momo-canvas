import { useRef, useState } from "react";
import { defaultSkillValues, buildSkillSystemDetailed, prepareSkillReferences } from "../../core/skillEngine";
import type { MomoSkill, SkillContext, SkillVariable } from "../../core/skillTypes";
import type { AppliedPromptSkill } from "../../core/types";
import { useAgent } from "../../core/stores/agentStore";
import { useBoard } from "../../core/stores/boardStore";
import { useSkills } from "../../core/stores/skillStore";
import { errMsg } from "../../core/utils";
import { IcText, IcWand } from "../../ui/icons";
import { PopLayer, PopSelect } from "../../ui/PopSelect";
import "./appliedSkills.css";

type Values = Record<string, string | number | boolean>;
type SkillReview = { instruction: string; boardId: string; conversationId: string; warnings: string[] };

function missingValue(variable: SkillVariable, values: Values) {
  const value = values[variable.key];
  return variable.required && (value === undefined || typeof value === "string" && !value.trim());
}

function SkillFields({ skill, values, set }: { skill: MomoSkill; values: Values; set: (key: string, value: Values[string]) => void }) {
  return <div className="ag-skill-fields">
    {skill.variables.map(variable => <div key={variable.key}>
      <label htmlFor={`agent-skill-${variable.key}`}>{variable.label}{variable.required && " *"}</label>
      {variable.type === "select"
        ? <PopSelect size="sm" aria-label={variable.label} value={String(values[variable.key] ?? "")} triggerIcon
          options={(variable.options ?? []).map(value => ({ value, label: value, icon: <IcText size={14} /> }))} onChange={value => set(variable.key, value)} />
        : variable.type === "boolean" ? <input id={`agent-skill-${variable.key}`} type="checkbox" checked={Boolean(values[variable.key])} onChange={e => set(variable.key, e.target.checked)} />
        : <input id={`agent-skill-${variable.key}`} className="input sm" type={variable.type === "number" ? "number" : "text"}
          value={String(values[variable.key] ?? "")} placeholder={variable.hint} onChange={e => set(variable.key, variable.type === "number" && e.target.value !== "" ? e.target.valueAsNumber : e.target.value)} />}
    </div>)}
  </div>;
}

export function AppliedSkills({ skills, onRemove }: { skills: readonly Pick<AppliedPromptSkill, "id" | "name" | "version">[]; onRemove?: (id: string) => void }) {
  if (!skills.length) return null;
  return <div className="applied-skills nodrag momo-node-control" aria-label="已应用的 Skills">
    {skills.map(skill => <span key={skill.id} title={`${skill.name} · ${skill.version}`}><IcWand size={12} />{skill.name}
      {onRemove && <button aria-label={`移除 Skill ${skill.name}`} type="button" onClick={() => onRemove(skill.id)}>×</button>}
    </span>)}
  </div>;
}

export function AgentSkillPicker({ disabled, onApply, canvas = false, command }: {
  disabled: boolean; onApply: (instruction: string, skill: AppliedPromptSkill, command?: string) => void; canvas?: boolean; command?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const reviewSequence = useRef(0);
  const all = useSkills(s => s.skills);
  const boardId = useBoard(s => s.activeId);
  const [open, setOpen] = useState(false);
  const [skill, setSkill] = useState<MomoSkill>();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "agent.image" | "agent.video">("all");
  const [values, setValues] = useState<Values>({});
  const [review, setReview] = useState<SkillReview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imageContexts: SkillContext[] = canvas ? ["prompt.text", "prompt.image", "poster.layout", "agent.image"] : ["agent.image"];
  const videoContexts: SkillContext[] = canvas ? ["prompt.video", "agent.video"] : ["agent.video"];
  const contexts = scope === "agent.image" ? imageContexts : scope === "agent.video" ? videoContexts : [...imageContexts, ...videoContexts];
  const matches = all.filter(item => item.enabled && item.output === "text" && item.contexts.some(context => contexts.includes(context))
    && [item.name, item.description, item.command].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const quickSkill = command ? all.find(item => item.command === command && item.enabled && item.output === "text"
    && item.contexts.some(context => context === "agent.image" || context === "agent.video")) : undefined;
  const missing = skill?.variables.filter(v => missingValue(v, values)) ?? [];

  function reset() {
    reviewSequence.current++;
    setReview(undefined);
    setBusy(false);
    setError("");
  }
  function close() {
    reset();
    setOpen(false);
    setSkill(undefined);
    setQuery("");
  }
  function apply(item: MomoSkill, draft: SkillReview) {
    if (disabled || (!canvas && useAgent.getState().running) || draft.boardId !== useBoard.getState().activeId
      || (!canvas && draft.conversationId !== useAgent.getState().conversationId)
      || useSkills.getState().getById(item.id) !== item) {
      reset();
      setError("画布、任务或 Skill 已变化，请重新选择");
      return;
    }
    onApply(draft.instruction, { id: item.id, name: item.name, version: item.version, instruction: draft.instruction }, item.command);
    close();
  }

  async function prepare(item: MomoSkill, fieldValues: Values, direct: boolean) {
    if (item.variables.some(v => missingValue(v, fieldValues)) || busy || disabled) return;
    const sequence = ++reviewSequence.current;
    const conversationId = useAgent.getState().conversationId;
    setBusy(true);
    setError("");
    try {
      const prepared = await prepareSkillReferences(item);
      if (sequence !== reviewSequence.current || useBoard.getState().activeId !== boardId || (!canvas && useAgent.getState().conversationId !== conversationId)) return;
      if (useSkills.getState().getById(item.id) !== item) throw Error("Skill 已变化，请重新选择");
      const detail = buildSkillSystemDetailed(prepared, fieldValues, { availableSkills: all });
      const draft = {
        boardId,
        conversationId,
        instruction: `【任务 Skill · ${item.name} · ${item.version}】\n${detail.system}`,
        warnings: [...detail.warnings, ...detail.omittedReferences.map(reference => `${reference.name} · ${reference.reason}`)],
      };
      if (direct && !draft.warnings.length) apply(item, draft);
      else {
        setSkill(item);
        setValues(fieldValues);
        setReview(draft);
        setOpen(true);
      }
    } catch (e) {
      if (sequence === reviewSequence.current) setError(errMsg(e));
    } finally { if (sequence === reviewSequence.current) setBusy(false); }
  }
  return <div className="pop-wrap nodrag momo-node-control" ref={anchor}>
    <button className="ag-reference-action" type="button" disabled={disabled} aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      <IcWand size={13} />应用 Skill
    </button>
    {quickSkill && <button className="ag-reference-action" type="button" disabled={disabled || busy} onClick={() => {
      const defaults = defaultSkillValues(quickSkill);
      setOpen(true);
      setSkill(quickSkill);
      setValues(defaults);
      if (!quickSkill.variables.some(v => missingValue(v, defaults))) void prepare(quickSkill, defaults, true);
    }}>应用 {quickSkill.command}</button>}
    {open && <PopLayer anchorRef={anchor} up onClose={close} className="ag-skill-pop">
      {skill ? <>
        <button className="btn sm" type="button" onClick={() => { reset(); setSkill(undefined); }}>返回 Skill 列表</button>
        <strong>{skill.name} · {skill.version}</strong>
        <p>{skill.description}</p>
        <SkillFields skill={skill} values={values} set={(key, value) => { reset(); setValues(old => ({ ...old, [key]: value })); }} />
        {error && <p role="alert">{error}</p>}
        {review ? <>
          <textarea className="input" aria-label="Skill 本次指令" readOnly value={review.instruction} rows={8} />
          {review.warnings.map(warning => <small key={warning}>{warning}</small>)}
          <button className="btn primary sm" disabled={disabled || review.boardId !== boardId} onClick={() => apply(skill, review)}>{canvas ? "应用到提示词" : "加入草稿"}</button>
        </> : <div className="ag-skill-card-actions">
          <button className="btn sm" disabled={disabled || busy || !!missing.length} onClick={() => void prepare(skill, values, false)}>预览本次 Skill</button>
          <button className="btn primary sm" disabled={disabled || busy || !!missing.length} onClick={() => void prepare(skill, values, true)}>{busy ? "读取指令…" : canvas ? "应用到提示词" : "加入草稿"}</button>
        </div>}
    </> : <>
        <div className="ag-skill-scope" aria-label="创作任务类型">
          {([["all", "全部"], ["agent.image", "平面"], ["agent.video", "视频"]] as const).map(([value, label]) =>
            <button type="button" className="btn sm" key={value} aria-pressed={scope === value} onClick={() => setScope(value)}>{label}</button>)}
        </div>
        <input className="input sm" aria-label="搜索创作 Skill" placeholder="搜索创作 Skill" value={query} onChange={e => setQuery(e.target.value)} />
        {!matches.length && <p>当前没有匹配的 Skill</p>}
        {error && <p role="alert">{error}</p>}
        <div className="ag-skill-cards">
          {matches.map(item => <article className="ag-skill-card" key={item.id}>
            <strong>{item.name}</strong>
            <p>{item.description}</p>
            {item.command && <kbd>{item.command}</kbd>}
            <div className="ag-skill-card-actions">
              <button className="btn sm" type="button" aria-label={`预览 ${item.name}`} disabled={busy}
                onClick={() => { setSkill(item); setValues(defaultSkillValues(item)); }}>预览</button>
              <button className="btn primary sm" type="button" disabled={busy || disabled} onClick={() => {
                const defaults = defaultSkillValues(item);
                if (item.variables.some(variable => missingValue(variable, defaults))) {
                  setSkill(item);
                  setValues(defaults);
                } else void prepare(item, defaults, true);
              }}>应用</button>
            </div>
          </article>)}
        </div>
      </>}
    </PopLayer>}
  </div>;
}

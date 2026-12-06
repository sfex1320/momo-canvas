/**
 * 节点内模型选择器 — LibLib 式浮层：图标 + 模型名 + 服务商描述 + 选中勾。
 * 值为复合键「providerId::model」；兼容旧数据里只存服务商 id 的情况。
 * 列表经 providersOfRole 取数：本地 GGUF 模型（虚拟服务商 local-gguf）也一并列出。
 */
import type { ReactNode } from "react";
import { isMockModelKey } from "../core/mockProviderPolicy";
import { describeModelSelection, flattenCard, modelKey, splitModelKey, providersOfRole } from "../core/stores/settingsStore";
import { cloudModelLabel } from "../platform/cloudModelBridge";
import { useSettings } from "../core/stores/settingsStore";
import { useLocalGguf } from "../core/stores/localGgufStore";
import { useLocalAsr } from "../core/stores/localAsrStore";
import type { ModelRole } from "../core/types";
import { chatCaps, gptImageVariant } from "../core/modelMeta";
import { PopSelect, type PopOption } from "./PopSelect";
import { IcBrain, IcImage, IcMic, IcMusic, IcSparkles, IcVideo } from "./icons";

const ROLE_ICON: Record<ModelRole, ReactNode> = {
  chat: <IcBrain size={16} />,
  image: <IcImage size={16} />,
  video: <IcVideo size={16} />,
  audio: <IcMusic size={16} />,
  asr: <IcMic size={16} />,
};

export function ModelPicker({
  role,
  value,
  onChange,
  up,
  compact,
  disabled,
}: {
  role: ModelRole;
  value?: string;
  onChange: (key?: string) => void;
  /** 向上弹出（底部生成栏等贴近屏幕下缘的场景） */
  up?: boolean;
  /** 会话工具条的紧凑触发器；选择语义不变。 */
  compact?: boolean;
  disabled?: boolean;
}) {
  // 订阅整份模型配置：服务商增删/改名/改槽位都要刷新列表
  const modelSettings = useSettings((s) => s.settings.models);
  const grouped=useSettings(s=>s.settings.modelPickerMode==="provider");
  // 本地 GGUF 注册表增删也触发刷新（providersOfRole 内部注入虚拟服务商）
  useLocalGguf((s) => s.models);
  const asr = useLocalAsr(s => s.status);
  const providers = providersOfRole(role);

  const entries = providers.flatMap((p) =>
    (p.models[role]?.models ?? []).map((m) => ({ key: modelKey(p.id, m), model: cloudModelLabel(p, m) ?? (p.id === "local-asr" ? (asr?.models.find(v => v.id === m)?.name ?? m) : p.id === "codex-membership" ? (m === "codex-chat" ? "Codex 对话" : "Codex 生图") : m), provider: p.name, variant: role === "image" ? gptImageVariant(m) : "", vision: role === "chat" && chatCaps(flattenCard(p, role, m)!).vision })),
  );
  const def = describeModelSelection(role);
  const defVision = entries.find(e => e.key === def.key)?.vision;

  // 旧数据只存了服务商 id → 映射到该服务商的第一个模型，保证能正确回显
  let current = value ?? "";
  if (current && !current.includes("::")) {
    const { pid } = splitModelKey(current);
    const first = providers.find((p) => p.id === pid)?.models[role]?.models[0];
    current = first ? modelKey(pid!, first) : current;
  }
  const missing = current && !entries.some(e => e.key === current);
  const actual = missing ? describeModelSelection(role, value) : undefined;
  const selected = entries.find(e => e.key === current);
  // 触发器只显示模型名；服务商不占有限宽度（Codex 等保留已有易读模型名），完整来源放在悬停提示。
  // 失效项同时说明实际回退，避免把旧选择误认为当前使用的模型。
  const invalid = splitModelKey(value);
  const invalidProvider = providers.find(p => p.id === invalid.pid)?.name ?? modelSettings.providers.find(p => p.id === invalid.pid)?.name ?? invalid.pid;
  const invalidName = invalid.model ? [invalidProvider, invalid.model].filter(Boolean).join(" · ") : value;
  const actualName = actual?.modelLabel ? [actual.providerName, actual.modelLabel].filter(Boolean).join(" · ") : undefined;
  const triggerTitle = !current
    ? def.error ? `跟随默认 · ${role === "asr" ? "本地 ASR（未就绪） · " : ""}${def.error}`
      : def.modelLabel ? ["跟随默认", def.providerName, def.modelLabel].filter(Boolean).join(" · ") + (def.missing ? "（默认配置已失效）" : "")
      : "跟随默认 · 未配置"
    : selected ? ["已指定", selected.provider, selected.model].join(" · ")
    : `已失效 · ${invalidName}；${actual?.error ?? (actualName ? `实际使用 ${actualName}` : "无可用模型")}`;

  const options: PopOption[] = [
    {
      value: "",
      label: `默认 · ${def.error ? role === "asr" ? "本地 ASR（未就绪）" : "请选择模型" : def.modelLabel ?? "未配置"}`,
      badge: import.meta.env?.DEV && isMockModelKey(def.key) ? "测试" : undefined,
      desc: def.error ?? ((def.source === "fallback" && def.missing ? "默认已失效，实际使用第一个可用"
        : def.codex ? "Codex 会员 · 模型由 Codex 决定" : def.providerName ?? "尚未配置模型") + (defVision && !def.codex ? " · 视觉" : "") + (role === "image" && gptImageVariant(def.modelLabel ?? "") ? ` · ${gptImageVariant(def.modelLabel)}` : "")),
      icon: <IcSparkles size={16} />,
    },
    ...(missing ? [{
      value: current,
      label: `已失效 · ${splitModelKey(value).model || value}`,
      desc: actual?.error ?? `运行时将改用 ${actual?.modelLabel ?? "未配置（无可用模型）"}`,
      icon: ROLE_ICON[role],
      disabled: true,
    }] : []),
    ...(grouped?providers.map(p=>({value:`provider:${p.id}`,label:p.name,badge:import.meta.env?.DEV&&isMockModelKey(p.id)?"测试":undefined,desc:`${p.models[role]?.models.length??0} 个模型`,icon:ROLE_ICON[role],children:entries.filter(e=>splitModelKey(e.key).pid===p.id).map(e=>({value:e.key,label:e.model,badge:import.meta.env?.DEV&&isMockModelKey(e.key)?"测试":undefined,desc:[e.variant,e.vision?"视觉":""].filter(Boolean).join(" · ")||undefined,icon:ROLE_ICON[role]}))})):entries.map((e) => ({
      value: e.key,
      label: e.model,
      badge: import.meta.env?.DEV && isMockModelKey(e.key) ? "测试" : undefined,
      desc: [e.provider, e.variant, e.vision ? "视觉" : ""].filter(Boolean).join(" · "),
      icon: ROLE_ICON[role],
    }))),
  ];

  return (
    <PopSelect
      className={`nodrag model-picker${compact ? " model-picker-compact" : ""}`}
      layerClassName="mp-layer"
      title="模型选择"
      triggerTitle={triggerTitle}
      value={current}
      options={options}
      placeholder="选择模型…"
      onChange={(v) => onChange(v || undefined)}
      up={up}
      disabled={disabled}
      triggerIcon
    />
  );
}

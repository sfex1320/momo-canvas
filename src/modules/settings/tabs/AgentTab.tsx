import { AGENT_MAX_COST } from '../../../core/agentRuntime/callLimitPolicy';
import { useState } from 'react';
import type { AgentRunLimits, AgentTextRoutingPolicy } from '../../../core/types';
import { useAgent } from '../../../core/stores/agentStore';
import { type AgentAssistantPreferences } from '../../../core/agentRuntime/preferences';
import { agentLocalTextRoutingModels } from '../../../core/agentRuntime/models';
import { createAgentTextRouting } from '../../../core/agentRuntime/modelRouting';
import { agentFingerprint } from '../../../core/agentRuntime/fingerprint';
import { ModelPicker } from '../../../ui/ModelPicker';
import { NumberInput } from '../../../ui/NumberInput';
import { PopSelect } from '../../../ui/PopSelect';
import { Switch } from '../../../ui/kit';
import { IcBrain, IcCheckSquare, IcHand, IcSparkles } from '../../../ui/icons';
import { SetCard, SetCollapse, SetPage, SetRow } from '../SetUI';

const MODE_OPTIONS = [
  { value: 'autonomous', label: '自主处理，关键处确认', icon: <IcSparkles size={14} /> },
  { value: 'confirm', label: '规划后确认', icon: <IcCheckSquare size={14} /> },
  { value: 'manual', label: '手动协作', icon: <IcHand size={14} /> },
];

/** 新目标的默认偏好；逐任务采用、返工和恢复仍留在原任务入口。 */
export function AgentTab() {
  const state = useAgent(), prefs = state.autonomousPrefs;
  const patch = (value: Partial<AgentAssistantPreferences>) => state.setAutonomousPrefs({ ...prefs, ...value });
  const limits = (value: Partial<AgentRunLimits>) => patch({ limits: { ...prefs.limits, ...value } });
  const [routingOn, setRoutingOn] = useState(!!prefs.textRouting);
  const [policy, setPolicy] = useState<AgentTextRoutingPolicy>(() => prefs.textRouting ? structuredClone(prefs.textRouting) : { schemaVersion: 1, planningModelKey: '', allowlist: [], excludeKeys: [], excludeProviders: [] });
  const [notice, setNotice] = useState('');
  const models = agentLocalTextRoutingModels();
  const modelOptions = models.map(model => ({ value: model.key, label: model.name, icon: <IcBrain size={14} /> }));
  const changePolicy = (value: Partial<AgentTextRoutingPolicy>) => { setPolicy(p => ({ ...p, ...value })); setNotice(''); };
  const toggle = (key: 'allowlist' | 'excludeKeys' | 'excludeProviders', value: string, checked: boolean) => {
    setPolicy(p => ({ ...p, [key]: checked ? [...new Set([...p[key], value])] : p[key].filter(k => k !== value) })); setNotice('');
  };
  const saveRouting = () => {
    if (!routingOn) return;
    try {
      const checked = createAgentTextRouting(policy, agentLocalTextRoutingModels(), 'assistant-preferences', agentFingerprint);
      patch({ textRouting: checked.policy }); setNotice('已保存本地文字策略；仅用于新目标，已有任务的名单和预算保持不变。');
    } catch (error) { setNotice(String(error).replace(/^Error:\s*/, '')); }
  };
  const num = (label: string, value: number, onChange: (v: number) => void, attrs: { min?: number; max?: number; step?: number }) =>
    <NumberInput className="input sm" aria-label={label} {...attrs} value={value} onChange={e => onChange(Number(e.target.value))} />;
  return <SetPage title="创作助手" desc="直接在对话中说出目标即可。这里保存长期偏好，不启动任务，也不修改已有成果。">
    {state.autonomousPrefsError ? <div className="set-card"><p className="set-hint danger" role="alert">{state.autonomousPrefsError}</p><button className="btn sm" aria-label="清除失效自动选模策略" onClick={() => { state.setAutonomousPrefs({ ...prefs, textRouting: undefined }); setRoutingOn(false); }}>明确清除失效策略，使用原默认模型</button></div> : null}

    <SetCard title="模型" help="未单独指定时，沿用「模型与服务商」中的默认模型；这里的选择不改变服务商、协议或计费来源。">
      <SetRow label="对话模型"><ModelPicker role="chat" value={state.modelId} onChange={state.setModelId} /></SetRow>
      <SetRow label="绘画模型"><ModelPicker role="image" value={state.imageModelId} onChange={state.setImageModelId} /></SetRow>
      <SetRow label="视频模型"><ModelPicker role="video" value={state.videoModelId} onChange={state.setVideoModelId} /></SetRow>
    </SetCard>

    <SetCard title="回答方式">
      <SetRow label="联网搜索" desc="需要最新信息时自动搜索网页">
        <Switch label="助手联网搜索" on={state.webSearch} onChange={value => { if (value !== state.webSearch) state.toggleWebSearch(); }} />
      </SetRow>
      <SetRow label="思考模式" desc="模型支持时先思考再回答">
        <Switch label="助手思考模式" on={state.thinkingOn} onChange={value => { if (value !== state.thinkingOn) state.toggleThinking(); }} />
      </SetRow>
    </SetCard>

    <SetCollapse title="高级：运行默认、预算与调度" hint="只作为新目标的默认值">
      <fieldset className="set-fieldset set-card" disabled={!!state.autonomousPrefsError}>
        <SetRow label="默认运行方式" help="未知结果不会自动重提；费用、输入变化和硬约束仍经过原检查。">
          <PopSelect aria-label="默认运行模式" triggerIcon value={prefs.mode} options={MODE_OPTIONS} onChange={v => patch({ mode: v as AgentAssistantPreferences['mode'] })} />
        </SetRow>
        <SetRow label="最多调用次数" desc="含规划与审核">{num('默认最多调用', prefs.limits.maxCalls, v => limits({ maxCalls: v }), { min: 1, max: 100, step: 1 })}</SetRow>
        <p className="set-hint">任务需要更多次时会在任务卡上询问；对话里写「最多 N 次请求」可直接设为 N（最高 100）。</p>
        <SetRow label="已知估价上限" desc="任务需要更多费用时会在任务卡上询问。"><span className="set-unit-input">¥{num('默认估价上限', prefs.limits.maxCost, v => limits({ maxCost: v }), { min: 0, max: AGENT_MAX_COST })}</span></SetRow>
        <SetRow label="总时限"><span className="set-unit-input">{num('默认总时限分钟', prefs.limits.timeoutMs / 60000, v => limits({ timeoutMs: v * 60000 }), { min: 1, max: 120 })}分钟</span></SetRow>
        <SetRow label="同时执行任务">{num('默认总并发', prefs.limits.maxParallel, v => limits({ maxParallel: v }), { min: 1, max: 4, step: 1 })}</SetRow>
        <SetRow label="每个模型同时执行">{num('默认每模型并发', prefs.limits.perModelParallel, v => limits({ perModelParallel: v }), { min: 1, max: 2, step: 1 })}</SetRow>
        <SetRow label="最多修正次数" desc="明确失败或内容违规时">{num('默认修正次数', prefs.limits.maxRetries, v => limits({ maxRetries: v }), { min: 0, max: 3, step: 1 })}</SetRow>
        <SetRow label="允许未知价格或会员额度" desc="仍受总调用次数限制">
          <Switch label="允许未知价格或会员额度" on={prefs.limits.allowUnknownCost} onChange={value => limits({ allowUnknownCost: value })} />
        </SetRow>
        <SetRow label="同模型调用间隔" desc="0 表示关闭" help="间隔只约束加入原准入政策的调用；ComfyUI 沿用原服务队列，不新增 Token 配额或自动熔断。全局用量与重试在「预算与重试」。">
          <span className="set-unit-input">{num('默认同模型间隔', prefs.modelAdmissionIntervalMs, v => patch({ modelAdmissionIntervalMs: v }), { min: 0, max: 600000, step: 1 })}毫秒</span>
        </SetRow>
      </fieldset>
    </SetCollapse>

    <SetCollapse title="高级：本地文字模型策略" hint="只从你选定的本地模型中自动选择">
      <div className="set-card">
        <SetRow label="启用本地文字自动选择" help="仅支持本机回环地址上的纯文字正文；不为媒体或未知费用增加备用服务。启用后须明确保存名单、规划模型和排除项。">
          <Switch label="启用本地文字自动选择" on={routingOn} onChange={value => { setRoutingOn(value); setNotice(''); if (!value) patch({ textRouting: undefined }); }} />
        </SetRow>
        {routingOn ? <>
          {models.map(model => <SetRow key={model.key} label={model.name}>
            <label className="set-check"><input type="checkbox" aria-label={`候选模型 ${model.key}`} checked={policy.allowlist.includes(model.key)} onChange={e => toggle('allowlist', model.key, e.target.checked)} />候选</label>
            <label className="set-check"><input type="checkbox" aria-label={`排除模型 ${model.key}`} checked={policy.excludeKeys.includes(model.key)} onChange={e => toggle('excludeKeys', model.key, e.target.checked)} />排除</label>
          </SetRow>)}
          {!models.length ? <p className="set-hint">当前没有明确配置的本机回环文字模型，不能保存自动选择。</p> : null}
          <SetRow label="规划模型">
            <PopSelect aria-label="默认规划模型" triggerIcon placeholder="请明确选择" value={policy.planningModelKey} options={modelOptions} onChange={v => changePolicy({ planningModelKey: v })} />
          </SetRow>
          <SetRow label="正文锁定">
            <PopSelect aria-label="默认正文锁定" triggerIcon value={policy.lockKey ?? ''} options={[{ value: '', label: '按原已知占用与本轮分配选择', icon: <IcSparkles size={14} /> }, ...modelOptions]} onChange={v => changePolicy({ lockKey: v || undefined })} />
          </SetRow>
          {[...new Set(models.map(model => model.key.split('::')[0]))].map(provider => <SetRow key={provider} label={`供应商 ${provider}`}>
            <label className="set-check"><input type="checkbox" aria-label={`排除供应商 ${provider}`} checked={policy.excludeProviders.includes(provider)} onChange={e => toggle('excludeProviders', provider, e.target.checked)} />排除</label>
          </SetRow>)}
          <div className="set-actions set-actions-end"><button className="btn sm primary" aria-label="保存本地文字模型策略" onClick={saveRouting}>保存策略</button></div>
        </> : null}
        {notice ? <p className="set-hint" role="status">{notice}</p> : null}
      </div>
    </SetCollapse>
  </SetPage>;
}

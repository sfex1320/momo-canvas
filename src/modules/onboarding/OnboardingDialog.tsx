import { useEffect, useState, type ReactNode } from 'react';
import { codexStatus } from '../../core/codexBridge';
import { codexAvailability, detectOnboardingServices, onboardingModels, onboardingProviders, type ServiceCheck } from '../../core/onboarding';
import { useComfy } from '../../core/stores/comfyStore';
import { useSettings } from '../../core/stores/settingsStore';
import { useUi } from '../../core/stores/uiStore';
import { isTauri } from '../../core/utils';
import { IcArrowR, IcCheck, IcLayers, IcOrbit, IcPlus, IcRefresh, IcSparkles } from '../../ui/icons';
import { Modal } from '../../ui/kit';
import '../settings/settings.css';
import './onboarding.css';

function CheckRow({ icon, title, check }: { icon: ReactNode; title: string; check?: ServiceCheck }) {
  return <div className="onboarding-check">
    <span className="onboarding-icon">{icon}</span>
    <div className="onboarding-copy"><b>{title}</b><p className="set-hint">{check?.reason ?? '正在读取连接状态…'}</p></div>
    <span className={`set-badge ${check?.state === 'ready' ? 'ok' : 'dim'}`}>{check?.label ?? '检测中…'}</span>
  </div>;
}

/** 首次启动、设置和错误通知共用；前往设置时暂收起，返回后继续选择。 */
export function OnboardingDialog() {
  const settingsOpen = useUi(s => s.settingsOpen);
  const providers = useSettings(s => s.settings.models.providers);
  const host = useSettings(s => s.settings.comfy.host);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [checks, setChecks] = useState<{ codex: ServiceCheck; comfy: ServiceCheck }>();
  const [checking, setChecking] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [chosen, setChosen] = useState('');
  const [partial, setPartial] = useState(false);
  const choices = onboardingProviders(providers);

  useEffect(() => {
    if (settingsOpen) return;
    let active = true;
    setChecking(true);
    setChecks(undefined);
    void detectOnboardingServices(isTauri, codexStatus, () => useComfy.getState().test(host)).then(result => {
      if (active) { setChecks(result); setChecking(false); }
    });
    return () => { active = false; };
  }, [settingsOpen, host, refresh]);

  const close = () => {
    const state = useSettings.getState();
    if (!state.settings.onboarding?.doneAt) state.update('onboarding', { version: 1, skipped: true });
    useUi.getState().closeOnboarding();
  };
  const choose = (id: string, label: string) => {
    const state = useSettings.getState();
    const models = onboardingModels(state.settings.models, id);
    if (!models) return;
    state.update('models', models);
    setChosen(label);
    const provider = models.providers.find(p => p.id === id);
    setPartial(id !== 'codex-membership' && (!provider?.models.chat?.models.length || !provider.models.image?.models.length));
    setStep(3);
  };
  const finish = () => {
    useSettings.getState().update('onboarding', { version: 1, doneAt: Date.now(), skipped: false });
    useUi.getState().closeOnboarding();
  };
  const configure = (target: 'codex' | 'providers') => {
    useUi.setState({ settingsProviderCreate: target === 'providers' });
    useUi.getState().openSettings(target);
  };

  if (settingsOpen) return null;
  const codex = checks?.codex ?? (!isTauri ? codexAvailability(false) : undefined);
  return <Modal title="新手引导" width={560} className="onboarding-dialog" onClose={close} footer={<div className="onboarding-footer">
    <button className="btn sm" onClick={close}>跳过</button>
    <span />
    {step > 1 ? <button className="btn sm" onClick={() => setStep(step === 3 ? 2 : 1)}>上一步</button> : null}
    {step === 1 ? <button className="btn primary" onClick={() => setStep(2)}>下一步 <IcArrowR size={14} /></button> : null}
    {step === 3 ? <button className="btn primary" onClick={finish}>开始使用 <IcCheck size={14} /></button> : null}
  </div>}>
    <ol className="onboarding-steps" aria-label="引导步骤">
      {['检测', '选择生成服务', '完成'].map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined} className={step >= index + 1 ? 'on' : ''}><span>{index + 1}</span>{label}</li>)}
    </ol>
    {step === 1 ? <section aria-label="服务检测" className="onboarding-section">
      <div className="onboarding-heading"><h3>检查生成服务</h3><button className="btn sm" disabled={checking} onClick={() => setRefresh(n => n + 1)}><IcRefresh size={13} /> 重新检测</button></div>
      <div className="onboarding-checks" aria-live="polite">
        <CheckRow icon={<IcOrbit size={18} />} title="Codex 会员" check={codex} />
        <CheckRow icon={<IcSparkles size={18} />} title="其他服务商" check={choices.length ? { state: 'ready', label: '已配置', reason: `已有 ${choices.length} 家服务商配置了对话或绘画模型。` } : { state: 'missing', label: '未配置', reason: '还没有其他对话或绘画模型，可在下一步添加。' }} />
        <CheckRow icon={<IcLayers size={18} />} title="ComfyUI" check={checks?.comfy} />
      </div>
      <p className="set-hint">仅检查连接，不安装或启动服务，也不发送生成请求。</p>
    </section> : null}
    {step === 2 ? <section aria-label="选择生成服务" className="onboarding-section">
      <h3>选择生成服务</h3>
      <div className="onboarding-options">
        {choices.map(provider => <div className="onboarding-option" key={provider.id}>
          <div className="onboarding-copy"><b>{provider.name}</b><p className="set-hint">{[provider.models.chat?.models.length ? '对话' : '', provider.models.image?.models.length ? '绘画' : ''].filter(Boolean).join('、')}使用该服务商的第一个模型</p></div>
          <button className="btn primary sm" onClick={() => choose(provider.id, provider.name)}>使用此服务商</button>
        </div>)}
        {codex?.state === 'ready' ? <div className="onboarding-option">
          <div className="onboarding-copy"><b>Codex 会员</b><p className="set-hint">默认对话和绘画都使用本机会员桥接。</p></div>
          <button className="btn primary sm" onClick={() => choose('codex-membership', 'Codex 会员')}>用 Codex 会员</button>
        </div> : <div className="onboarding-option">
          <div className="onboarding-copy"><b>连接 Codex 会员</b><p className="set-hint">先安装 Codex 桌面端或 CLI，用 ChatGPT 登录，再到此卡片检查连接。</p></div>
          <button className="btn sm" onClick={() => configure('codex')}><IcOrbit size={14} /> 安装/登录 Codex</button>
        </div>}
        <div className="onboarding-option">
          <div className="onboarding-copy"><b>添加服务商</b><p className="set-hint">填写服务商地址、API Key 和模型。</p></div>
          <button className="btn sm" onClick={() => configure('providers')}><IcPlus size={14} /> 添加服务商</button>
        </div>
      </div>
      {checking ? <p className="set-hint" role="status">正在检查连接，Codex 可用后会显示会员选项。</p> : null}
      <p className="set-hint">配置后关闭设置，即可回到这里继续。</p>
    </section> : null}
    {step === 3 ? <section aria-label="引导完成" className="onboarding-section onboarding-done">
      <span className="onboarding-done-icon"><IcCheck size={26} /></span>
      <h3>已选择{chosen}</h3>
      {partial ? <p className="set-hint">已设置该服务商提供的用途；其余用途保留原默认，请使用前先配置。</p> : null}
      <p className="set-hint">以后可在「设置 → 模型与服务商」修改，也可从「设置 → 关于与更新」重新打开新手引导。</p>
    </section> : null}
  </Modal>;
}

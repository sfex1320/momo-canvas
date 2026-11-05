import { useSettings } from '../stores/settingsStore';
import { agentFingerprint } from './fingerprint';

/** 独立全局签名读取，避免本地范围经models/agentStore/preferences形成模块环。 */
export function agentModelsSignature() { const s = useSettings.getState().settings; return agentFingerprint({ models: s.models, protocols: s.customProtocols, comfy: s.comfy.host }); }

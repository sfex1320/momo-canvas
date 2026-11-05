import { useEffect } from 'react';
import { useVectorParts, openVectorPartsSettings } from '../../core/stores/vectorPartsStore';
import { InfoTip } from '../../ui/InfoTip';
export function VectorPartsStatus({disabled=false,onOpenSettings=openVectorPartsSettings}:{disabled?:boolean;onOpenSettings?:()=>void}) {
  const status=useVectorParts(s=>s.status);
  useEffect(()=>{void useVectorParts.getState().refresh();},[]);
  const installed=status.state==='installed';
  if(status.state==='checking') return <div className="vr-setting-row"><span>部件识别</span><span className="vr-badge" role="status">检查中…</span></div>;
  return <div className="vr-setting-row"><span>部件识别</span>{installed?<span className="vr-badge">部件识别：已启用</span>:<button type="button" className="vr-badge" disabled={disabled} onClick={onOpenSettings}>{status.state==='installing'?'安装中 · 查看进度':status.state==='damaged'?'需修复 · 去设置':status.state==='needsUpdate'?'需更新 · 去设置':'未安装 · 去设置安装'}</button>}<InfoTip>{installed?'使用本地 Grounded SAM 2 识别手、鞋、鞋带等部件；原图在本机处理。':'当前使用几何自动分块；可在模型配置中安装部件识别。'}</InfoTip></div>;
}

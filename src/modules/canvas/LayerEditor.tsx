import {useEffect} from 'react';
/** 元素入口保留海报精修，并接入逐件素材拆解。两种草稿互不覆盖。 */
import {useBackgroundSession} from '../../core/backgroundSession';
import {useBoard} from '../../core/stores/boardStore';
import {useUi} from '../../core/stores/uiStore';
import {PosterRebuildPanel} from './PosterRebuildPanel';
import {QuickElementsPanel} from './QuickElementsPanel';
export function LayerEditor(){
 const nodeId=useUi(s=>s.layerEditorNodeId);
 if(!nodeId)return null;
 return <ElementEditor key={nodeId} nodeId={nodeId}/>;
}
function ElementEditor({nodeId}:{nodeId:string}){
 const {useState}=useBackgroundSession(`elements:${nodeId}`);
 const requested=useUi(s=>s.layerEditorMode);
 const node=useBoard(s=>s.nodes.find(n=>n.id===nodeId));
 const data=node?.data as Record<string,unknown>|undefined;
 const [mode,setMode]=useState<'quick'|'poster'>(()=>requested??(!data?.quickElementJob&&(data?.posterDraft||data?.posterJob)?'poster':'quick'));
 useEffect(()=>{if(requested){setMode(requested);useUi.setState({layerEditorMode:null});}},[requested]);
 const close=()=>useUi.getState().setLayerEditorNodeId(null);
 return mode==='quick'?<QuickElementsPanel nodeId={nodeId} onClose={close} onPoster={()=>setMode('poster')}/>:
  <PosterRebuildPanel nodeId={nodeId} onClose={close} onBack={()=>setMode('quick')}/>;
}

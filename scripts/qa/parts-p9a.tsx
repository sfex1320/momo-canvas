/** 复用真实拆件入口，额外挂载共享提示测试宿主。 */
import './quick-elements';
import {createRoot} from 'react-dom/client';
import {ErrorNotice} from '../../src/ui/ErrorNotice';
import {PosterRebuildPanel} from '../../src/modules/canvas/PosterRebuildPanel';
import {partTextJob} from '../../src/core/partsText';
const host=document.createElement('div');host.id='p9a-notices';host.style.cssText='position:fixed;top:24px;left:40%;width:300px;z-index:3000';document.body.append(host);const root=createRoot(host);
let closed=0;
Object.assign(window,{p9aNotice:{show:(props:Record<string,unknown>)=>root.render(<ErrorNotice message="共享提示" {...props} onClose={()=>{closed++;root.render(null);}}/>),closed:()=>closed,clear:()=>root.render(null)}});
const posterHost=document.createElement('div');posterHost.id='p9a-poster';document.body.append(posterHost);const posterRoot=createRoot(posterHost);let posterClosed=0;
Object.assign(window,{p9aPoster:{show:(message:string)=>{const q=(window as any).qeQA,j=q.job(),job={...partTextJob(j.items[0]),sourceNodeId:'qa-source',boardId:j.boardId,sourceSrc:j.sourceSrc};posterRoot.render(<PosterRebuildPanel nodeId="qa-source" fixture={{job,fonts:[],error:message}} onClose={()=>{posterClosed++;posterRoot.render(null);}}/>);},closed:()=>posterClosed,clear:()=>posterRoot.render(null)}});
import.meta.hot?.dispose(()=>{root.unmount();posterRoot.unmount();});

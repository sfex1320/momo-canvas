import {createRoot} from "react-dom/client";
import {ReactFlow, ReactFlowProvider} from "@xyflow/react";
import {MultiAngleNode} from "../../src/modules/canvas/nodes/MultiAngleNode";
import {RelightNode} from "../../src/modules/canvas/nodes/RelightNode";
import {prepareNodeDrag} from "../../src/core/nodeDrag";
import {useBoard} from "../../src/core/stores/boardStore";
import {buildRelightPrompt} from "../../src/core/cameraLight";
import type {RelightData} from "../../src/core/types";
import "@xyflow/react/dist/style.css";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";
if(location.hostname!=="[::1]")throw Error("仅允许独立测试来源");
document.documentElement.dataset.theme="dark";
const pic="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#8fa8c4"/><circle cx="150" cy="120" r="55" fill="#f2d4b9"/><path d="M60 400V270Q150 150 240 270V400" fill="#596c9c"/></svg>');
useBoard.setState({activeId:"qa-sphere",nodes:[
 {id:"ref",type:"image",position:{x:-500,y:0},data:{src:pic,name:"参考",status:"done"}},
 {id:"light",type:"relight",position:{x:60,y:40},data:{azimuth:150,elevation:10,brightness:50,color:"",smart:false,rim:false,status:"idle",outMode:"image"}},
 {id:"camera",type:"multiAngle",position:{x:470,y:40},data:{preset:"custom",yaw:150,pitch:10,shot:2,status:"idle",outMode:"image"}}
],edges:[{id:"a",source:"ref",target:"light"},{id:"b",source:"ref",target:"camera"}]});
const nodeTypes={relight:RelightNode,multiAngle:MultiAngleNode};
function App(){const nodes=useBoard(s=>s.nodes),change=useBoard(s=>s.onNodesChange);return <ReactFlowProvider><div style={{width:"100vw",height:"100vh"}} onMouseDownCapture={e=>{prepareNodeDrag(e.target)}} onTouchStartCapture={e=>{prepareNodeDrag(e.target)}}><ReactFlow nodes={nodes.filter(n=>n.type!=="image")} edges={[]} nodeTypes={nodeTypes} onNodesChange={change} noDragClassName="momo-node-control" panOnDrag={[0,1]} panActivationKeyCode="Space" zoomOnDoubleClick={false} defaultViewport={{x:0,y:0,zoom:1}}/></div></ReactFlowProvider>}
(window as any).__sphereQA={state:()=>useBoard.getState().nodes.map(n=>({id:n.id,position:n.position,data:n.data})),update:(id:string,data:Record<string,unknown>)=>useBoard.getState().updateData(id,data),prompt:()=>buildRelightPrompt(useBoard.getState().nodes.find(n=>n.id==='light')!.data as RelightData,[]),theme:(theme:string)=>document.documentElement.dataset.theme=theme};
const root=createRoot(document.getElementById("root")!);root.render(<App/>);import.meta.hot?.dispose(()=>root.unmount());

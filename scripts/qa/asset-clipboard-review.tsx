import {createRoot} from "react-dom/client";
import {ReactFlowProvider} from "@xyflow/react";
import {AssetLibrary} from "../../src/modules/assets/AssetLibrary";
import {GalleryDock} from "../../src/modules/shell/GalleryDock";
import {useAssets} from "../../src/core/stores/assetStore";
import {useBoard} from "../../src/core/stores/boardStore";
import {useSettings} from "../../src/core/stores/settingsStore";
import {useUi} from "../../src/core/stores/uiStore";
import {copyImageToClipboard, imageToPngBlob} from "../../src/core/services/imageClipboard";
import {assetDragPreview} from "../../src/modules/assets/assetDragPreview";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/canvas/canvas.css";
import "../../src/modules/shell/shell.css";
if(location.hostname!=="[::1]")throw Error("仅允许隔离验收来源");
document.documentElement.dataset.theme="dark";
const make=(color:string,w:number,h:number)=>{const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d")!;ctx.fillStyle=color;ctx.fillRect(8,8,w-16,h-16);return c.toDataURL("image/png")};
const original=make("rgba(210,40,80,.4)",640,360),second=make("#2563eb",480,720),thumb=make("#10b981",48,30);
const items=[{id:"review-a",boardId:"review",kind:"image" as const,name:"原图A",path:original,thumb,mime:"image/png",size:100,createdAt:2,source:"canvas" as const,folderId:null,prompt:"A 提示词，亮度85%，光源#A8C8FF"},{id:"review-b",boardId:"review",kind:"image" as const,name:"原图B",path:second,mime:"image/png",size:110,createdAt:1,source:"canvas" as const,folderId:null,prompt:"B 提示词"}];
useBoard.setState({activeId:"review",nodes:[],edges:[]});
useAssets.setState({loaded:false,open:true,items,trash:[],folders:[]});
useUi.setState({galleryOpen:true,gallery:[{id:"ga",src:original,kind:"image",prompt:"生成记录提示词",model:"本地测试",nodeId:"none",ts:2}]});
useSettings.setState(s=>({settings:{...s.settings,shortcuts:[{id:"review-folder",kind:"folder",name:"验收文件夹",path:"G:/CodexData/tmp"}]}}));
let copied:Blob|undefined,fail=false,text="";
Object.defineProperty(navigator,"clipboard",{configurable:true,value:{write:async(items:ClipboardItem[])=>{if(fail)throw new DOMException("denied","NotAllowedError");copied=await items[0].getType("image/png")},writeText:async(value:string)=>{text=value}}});
const decode=async(blob:Blob)=>{const bitmap=await createImageBitmap(blob),c=document.createElement("canvas");c.width=bitmap.width;c.height=bitmap.height;c.getContext("2d")!.drawImage(bitmap,0,0);bitmap.close();return{width:c.width,height:c.height,pixel:[...c.getContext("2d")!.getImageData(20,20,1,1).data],edge:[...c.getContext("2d")!.getImageData(0,0,1,1).data],type:blob.type}};
(window as any).__assetReview={
 open:(v:boolean)=>useAssets.getState().setOpen(v),copied:async()=>copied?decode(copied):null,text:()=>text,fail:(v:boolean)=>{fail=v},toasts:()=>useUi.getState().toasts.map(t=>({type:t.type,msg:t.msg})),dragPreview:()=>assetDragPreview(document.querySelector('[data-sel-ids="review-a"]') as HTMLElement,"原图A",1),
 conversion:async()=>decode(await imageToPngBlob("data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect x="8" y="8" width="284" height="164" fill="#f00" fill-opacity=".5"/></svg>'))),
 error:async()=>{try{await copyImageToClipboard("data:image/png;base64,invalid");return "unexpected success"}catch(e){return (e as Error).message}},
 mountApp:async()=>{const {default:App}=await import('../../src/App');root.render(<App/>);},
 lightbox:(which:number)=>{useAssets.getState().setOpen(false);useUi.getState().setLightbox(which===1?original:second,null,'image');},
 promptRun:async()=>{
  const {runRelight}=await import('../../src/core/runner');
  const realFetch=window.fetch,submitted:string[]=[];
  window.fetch=async(input,init)=>{
   const url=String(input);
   if(url.startsWith(location.origin+'/__review-image/')){
    const prompt=init?.body instanceof FormData?String(init.body.get('prompt')):JSON.parse(String(init?.body??'{}')).prompt;submitted.push(prompt);
    return new Response(JSON.stringify({data:[{b64_json:original.split(',')[1]}]}),{headers:{'content-type':'application/json'}});
   }
   if(/^(data:|blob:)/.test(url))return realFetch(input,init);
   throw Error('隔离验收禁止真实联网');
  };
  try{
   useSettings.setState(s=>({settings:{...s.settings,save:{...s.settings.save,autoSave:false},models:{providers:[{id:'qa',name:'隔离服务',baseUrl:location.origin+'/__review-image/v1',apiKey:'qa-test-only',models:{image:{protocol:'openai',models:['qa-image']}}}],defaults:{image:'qa::qa-image'}}}}));
   useBoard.setState({nodes:[{id:'input',type:'image',position:{x:0,y:0},data:{src:original,status:'done'}},{id:'relight',type:'relight',position:{x:400,y:0},data:{azimuth:20,elevation:10,brightness:85,color:'#A8C8FF',rim:false,smart:false,status:'idle',outMode:'image',modelId:'qa::qa-image'}}],edges:[{id:'ref',source:'input',target:'relight'}]});
   await runRelight('relight');
   for(let i=0;i<30&&!useAssets.getState().items.some(a=>a.model==='隔离服务 · qa-image');i++)await new Promise(r=>setTimeout(r,30));
   return {submitted,node:useBoard.getState().nodes.find(n=>n.id==='relight')?.data,gallery:useUi.getState().gallery.filter(g=>g.nodeId==='relight').map(g=>g.prompt),assets:useAssets.getState().items.filter(a=>a.id!=='review-a'&&a.id!=='review-b').map(a=>a.prompt)};
  }finally{window.fetch=realFetch;}
 },
};
const root=createRoot(document.getElementById("root")!);root.render(<ReactFlowProvider><AssetLibrary/><GalleryDock/></ReactFlowProvider>);import.meta.hot?.dispose(()=>root.unmount());

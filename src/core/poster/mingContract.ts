import type {ComfyImageOutput,ComfyTemplate} from '../types';
export function selectMingLayers(outputs:ComfyImageOutput[],nodeId:string,promptId:string,expectedCount:number){
 const selected=outputs.filter(o=>o.nodeId===nodeId&&o.promptId===promptId).sort((a,b)=>a.batchIndex-b.batchIndex);
 if(!Number.isInteger(expectedCount)||expectedCount<2||expectedCount>6||selected.length!==expectedCount||selected.some((o,i)=>o.batchIndex!==i))throw Error(`MING图层数量或编号不符：需要${expectedCount}层，收到${selected.length}层`);
 return selected;
}
export function validateMingWorkflow(wf:ComfyTemplate['workflow']){
 const required:Record<string,[string,string]>={'4':['LoadImage','image'],'8':['PrimitiveInt','value'],'10':['PrimitiveStringMultiline','value'],'16':['KSampler','seed'],'21':['SaveImage','images'],'22':['SaveImage','images']};
 for(const [id,[kind,input]]of Object.entries(required))if(wf[id]?.class_type!==kind||!(input in (wf[id]?.inputs??{})))throw Error(`MING模板绑定不符：节点${id}应为${kind}.${input}，请重新选择模板`);
}

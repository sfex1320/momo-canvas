import {create} from 'zustand';
import {loadJSON,saveJSON} from '../persist';

type State={loaded:boolean;byProject:Record<string,Record<string,boolean>>;init:()=>Promise<void>;setEnabled:(projectId:string,id:string,enabled:boolean)=>void;enabledFor:(projectId:string)=>Record<string,boolean>};
let loading:Promise<void>|undefined;
export const useH3ValidatorSettings=create<State>((set,get)=>({
  loaded:false,byProject:{},
  init:()=>loading??=(async()=>{const saved=await loadJSON<Record<string,Record<string,boolean>>>('h3-validator-settings.json','v1');set({loaded:true,byProject:saved??{}});})(),
  setEnabled:(projectId,id,enabled)=>{const byProject={...get().byProject,[projectId]:{...get().byProject[projectId],[id]:enabled}};set({byProject});void saveJSON('h3-validator-settings.json','v1',byProject);},
  enabledFor:projectId=>get().byProject[projectId]??{},
}));

import { droppedFileEntries } from "../../core/studio/dropFiles";
import { toast } from "../../core/stores/uiStore";
import { errMsg } from "../../core/utils";
import { getNativeDragAsset } from "../assets/dragState";

export function directorDropKind(dt: DataTransfer): "assets"|"files"|undefined {
  const types=Array.from(dt.types);
  if(types.includes("momo/asset-id")||getNativeDragAsset())return "assets";
  if(types.includes("Files")&&!types.some(type=>type.startsWith("momo/")))return "files";
}

/** Read the browser's drag payload before the first await. Loading the importer stays off the canvas startup path. */
export async function acceptDirectorDrop(projectId:string,dt:DataTransfer,autoSendScripts=false){
  try{
    if(directorDropKind(dt)==="assets"){
      const raw=dt.getData("momo/asset-id")||getNativeDragAsset()||"";
      const ids=raw.split(",").filter(Boolean);
      const {bindDroppedReferences}=await import("../../core/studio/dropImport");
      const {added,recognized}=bindDroppedReferences(projectId,ids);
      const skipped=ids.length-recognized;
      const message=added?`已接入 ${added} 项项目参考`:recognized?"所选素材已在项目参考中":"请选择图片、视频或音频资产";
      toast(message+(recognized&&skipped?`，跳过 ${skipped} 项`:""),recognized?"ok":"err");
      return recognized?"media":undefined;
    }
    const files=await droppedFileEntries(dt);
    if(!files?.length)return;
    const {importDroppedEntries}=await import("../../core/studio/dropImport");
    return await importDroppedEntries(projectId,files,{autoSendScripts,bindProjectMedia:true});
  }catch(error){toast("导入失败："+errMsg(error),"err");}
}

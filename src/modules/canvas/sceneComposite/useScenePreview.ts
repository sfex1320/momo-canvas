import {imageFingerprint} from '../../../core/sceneComposite/fingerprint';
import { useEffect, useMemo, useRef, useState } from "react";
import type { SceneCompositeData } from "../../../core/types";
import { useBoard } from "../../../core/stores/boardStore";
import { resolveSceneInputs, sceneSources } from "../../../core/sceneComposite/bindings";
import { sceneSignature } from "../../../core/sceneComposite/state";
import { createScenePreviewRenderer } from "../../../core/sceneComposite/render";
import { compactError } from "../../../core/errorText";
import { backgroundSourceKey } from "../../../core/sceneComposite/background";

export function sceneUiError(error: unknown): string {
  const clean = compactError(error instanceof Error ? error.message : String(error));
  return clean.length > 180 ? `${clean.slice(0, 180)}…` : clean;
}

/** 先解析上游再渲染，避免等待异步写回期间仍把旧输入当作最新画面。 */
export function useResolvedScene(id: string, data: SceneCompositeData) {
  const nodes = useBoard(s => s.nodes), edges = useBoard(s => s.edges);
  return useMemo(() => resolveSceneInputs(data, sceneSources(nodes, edges, id), true), [id, data, nodes, edges]);
}

/** 同一来源最多一个渲染在途，只排队最新参数；持续拖动也能逐帧显示。换源立即取消。 */
export function useScenePreview(data: SceneCompositeData, options: { maxEdge?: number; delay?: number } = {}) {
  const { maxEdge = 720, delay = 140 } = options;
  const key = useMemo(()=>sceneSignature(data),[data]);
  const latest = useRef(data); latest.current = data;
  const config=useRef({key,maxEdge,delay});config.current={key,maxEdge,delay};
  const kick=useRef<()=>void>(()=>{});
  const sourceKey=backgroundSourceKey(data)+(imageFingerprint(data.fusedBackground?.src)??'')+JSON.stringify(data.layers.map(l=>[l.id,imageFingerprint(l.source.src)!]).sort((a,b)=>a[0].localeCompare(b[0])));
  const [revision, setRevision] = useState(0);
  const [frame, setFrame] = useState<{ src: string; key: string; width: number; height: number }>();
  const [lastAspect,setLastAspect]=useState(1);
  useEffect(()=>{const image=new Image();image.onload=()=>{if(image.naturalWidth&&image.naturalHeight)setLastAspect(image.naturalWidth/image.naturalHeight);};image.src=data.fusedBackground?.src??data.background?.src??'';return()=>{image.onload=null;};},[data.background?.src,data.fusedBackground?.src]);
  const [failure, setFailure] = useState<{ key: string; error: string }>();
  const bindingError = data.error?.includes("来源") || data.error?.startsWith("数据无效：") ? data.error : undefined;
  useEffect(() => {
    const ctrl = new AbortController();
    const renderer=createScenePreviewRenderer();
    let busy=false,timer:number|undefined,completed='';
    setFrame(undefined);setFailure(undefined);
    const schedule=()=>{
      if(ctrl.signal.aborted||busy||timer!==undefined||!latest.current.background?.src)return;
      if(completed===`${config.current.key}:${config.current.maxEdge}`)return;
      timer=window.setTimeout(()=>{timer=undefined;void run();},config.current.delay);
    };
    const run=async()=>{
      const {key,maxEdge}=config.current,snapshot=latest.current,request=`${key}:${maxEdge}`;
      busy=true;
      try {
        const error=snapshot.error;
        if(error?.includes('来源')||error?.startsWith('数据无效：'))throw Error(error);
        const value=await renderer.render(snapshot,{maxEdge,signal:ctrl.signal});
        if (ctrl.signal.aborted){URL.revokeObjectURL(value.src);return;}
        setFrame({ ...value, key });setLastAspect(value.width/value.height); setFailure(undefined);
      }catch(error){
        if (!ctrl.signal.aborted) setFailure({ key, error: `本地预览失败：${sceneUiError(error)}` });
      }finally{busy=false;completed=request;schedule();}
    };
    kick.current=schedule;schedule();
    return () => { ctrl.abort();renderer.dispose(); window.clearTimeout(timer);kick.current=()=>{}; };
  }, [sourceKey, revision]);
  useEffect(()=>kick.current(),[key,maxEdge,delay,bindingError]);
  useEffect(() => () => { if (frame?.src.startsWith("blob:")) URL.revokeObjectURL(frame.src); }, [frame?.src]);
  const error = failure?.key === key ? failure.error : undefined;
  const stale = !!frame && (frame.key !== key || !!bindingError);
  return { src: data.background?.src ? frame?.src : undefined, aspect: frame ? frame.width / frame.height : lastAspect, stale,
    updating: !!data.background?.src && (frame?.key !== key || !!bindingError) && !error, error,
    retry: () => { setFailure(undefined); setRevision(value => value + 1); } };
}

import {useEffect,useState,type RefObject} from 'react';
/** 在非等比 SVG 坐标系里仍保持固定屏幕半径。 */
export function useSceneHandleSize(ref:RefObject<SVGSVGElement|null>,zoom=1){
  const [size,setSize]=useState({width:1000,height:1000});
  useEffect(()=>{const el=ref.current;if(!el)return;const ro=new ResizeObserver(([e])=>{if(e.contentRect.width&&e.contentRect.height)setSize({width:e.contentRect.width,height:e.contentRect.height});});ro.observe(el);return()=>ro.disconnect();},[ref]);
  return {rx:6000/size.width/zoom,ry:6000/size.height/zoom};
}

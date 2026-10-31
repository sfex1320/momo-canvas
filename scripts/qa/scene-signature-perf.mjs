import {performance} from 'node:perf_hooks';
import {normalizeScene,createSceneLayer,sceneSignature} from '../../src/core/sceneComposite/state.ts';
const src='data:image/png;base64,'+'A'.repeat(6000000);
const d=normalizeScene({background:{src,label:'背景'},layers:[createSceneLayer({src:src+'B',label:'产品'})]});
sceneSignature(d);
const start=performance.now();for(let i=0;i<60;i++)sceneSignature({...d,layers:d.layers.map(l=>({...l,quad:l.quad.map(([x,y])=>[x+i*.001,y])}))});
console.log(JSON.stringify({frames:60,signatureMs:Math.round(performance.now()-start)}));


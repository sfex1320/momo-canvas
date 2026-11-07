/** Chromium 采样按 timeDeltas 加权；总占比含等待，active 占比剔除 idle。 */
export function summarizeProfile(profile){
 const nodes=new Map(profile.nodes.map(n=>[n.id,n])),parents=new Map();
 for(const node of profile.nodes)for(const child of node.children??[])parents.set(child,node.id);
 const functions=new Map();let sampledUs=0,idleUs=0;
 for(let i=0;i<profile.samples.length;i++){
  const weight=profile.timeDeltas[i]??0;sampledUs+=weight;const leaf=nodes.get(profile.samples[i]);
  if(leaf?.callFrame.functionName==='(idle)')idleUs+=weight;
  const seen=new Set();let id=leaf?.id;
  while(id!==undefined){const node=nodes.get(id),frame=node.callFrame,key=frame.functionName+'@'+frame.url+':'+frame.lineNumber;
   if(!seen.has(key)){
    seen.add(key);let row=functions.get(key);if(!row){row={function:frame.functionName||'(anonymous)',url:frame.url,line:frame.lineNumber+1,selfUs:0,inclusiveUs:0};functions.set(key,row);}
    row.inclusiveUs+=weight;if(id===leaf.id)row.selfUs+=weight;
   }id=parents.get(id);
  }
 }
 const activeUs=sampledUs-idleUs,rows=[...functions.values()].map(({selfUs,inclusiveUs,...row})=>({...row,selfMs:selfUs/1000,inclusiveMs:inclusiveUs/1000,selfPercent:selfUs/sampledUs*100,inclusivePercent:inclusiveUs/sampledUs*100,activeSelfPercent:selfUs/activeUs*100}));
 return {sampledMs:sampledUs/1000,idleMs:idleUs/1000,activeMs:activeUs/1000,bySelf:rows.sort((a,b)=>b.selfMs-a.selfMs).slice(0,35),byInclusive:[...rows].sort((a,b)=>b.inclusiveMs-a.inclusiveMs).slice(0,35)};
}

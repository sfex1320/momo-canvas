import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript');
const {transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const source=await readFile('src/core/nodeEdit.ts','utf8');
const tree=ts.createSourceFile('nodeEdit.ts',source,ts.ScriptTarget.Latest,true);
const names=['collectEditResults','saveNodeImageToAssets','editSourceLabel','collectGridResults','finishNodeEdit','applyCropToNewNodeInner','applyGridSplitFractionalInner','createStoryboardGroupInner','storyboardInfo','stitchStoryboardGroup','applyResizeInner','applyDenoiseLocalInner','applyMarkInner','writeMainImage','mediaBoard','assertMediaCurrent'];
names.push('imageSlot');
const declarations=names.map(name=>{const s=tree.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name);return s?.getText(tree).replace(/^export /,'').replace("import('./resizeOrigin')",'Promise.resolve({resizeWithOrigin: hostResize})')??'';});
const code=(await transform(declarations.join('\n'),{loader:'ts',format:'cjs',target:'es2022'})).code;
let seq=0;
function host(background=false){
 const assets=[],errors=[],toasts=[],scopes=new Map(),controller=new AbortController();
 const original={id:'source',type:'image',position:{x:0,y:0},data:{src:'original',name:'春日海报',status:'done'}};
 const board={activeId:'board-a',nodes:[original],edges:[],boards:{},addNode(type,position,data){const id='out-'+(++seq);this.nodes.push({id,type,position,data});return id;},connectNodes(){},updateData(id,patch){Object.assign(this.nodes.find(n=>n.id===id).data,patch);},insertFragment(nodes,edges){this.nodes.push(...nodes);this.edges.push(...edges);},onNodesChange(changes){for(const c of changes){const n=this.nodes.find(n=>n.id===c.id);if(n)Object.assign(n,c);}},groupSelected(){const members=this.nodes.filter(n=>n.selected),id=this.addNode('group',{x:0,y:0},{});members.forEach(n=>n.parentId=id);},placeGroupMembers(){}};
 let current=board;
 scopes.set('source',{boardId:'board-a',src:'original',signal:controller.signal});
 const cells=[{r:0,c:0,w:100,h:100,dataUrl:'tile-a'},{r:0,c:1,w:100,h:100,dataUrl:'tile-b'}];
 let beforeResolve=()=>{if(background)current={...board,activeId:'board-b',nodes:[],boards:{'board-a':board}};};
 const bindings={useBoard:{getState:()=>current},mediaScopes:scopes,nodeMainImage:n=>n?.data.src??n?.data.result,
 useAssets:{getState:()=>({collect:async (input,guard)=>{await bindings.onCollect?.();guard?.assertCurrent();if(bindings.rejectCollect)throw Error('收录失败');assets.push(input);return {id:'asset',...input};}})},
 pushError:(...v)=>errors.push(v),toast:(...v)=>toasts.push(v),errMsg:e=>e.message,uid:()=>String(++seq),
 cropByRect:async()=>{beforeResolve();return {dataUrl:'cropped',w:100,h:100};},splitGridCells:async()=>{beforeResolve();return cells;},
 tileLayout:items=>({positions:items.map((_,i)=>({x:i*100,y:0,w:100,h:100})),w:200,h:100}),
 stitchGrid:async()=>{beforeResolve();return {dataUrl:'stitched',w:200,h:100};},
 hostResize:async(_src,_params,_binding,_prior,check)=>{beforeResolve();check();return {dims:{w:100,h:100},target:{w:2048,h:2048},result:'resized'};},
 imageDims:async()=>({w:100,h:100}),
 denoiseLocal:async()=>{beforeResolve();return {url:'denoised',width:100,height:100,model:'local/denoise'};},findNodePlacement:()=>({x:0,y:0}),estimateNodeSize:()=>({w:100,h:100}),
 mediaRequest:()=>({signal:controller.signal}),updateTask:()=>{},isAbortError:e=>e.name==='AbortError',
 useUi:{getState:()=>({mediaEdit:{mark:'mark'},closeMediaEdit(){},addGallery(){}})},composeMarkedImage:async()=>{beforeResolve();return 'marked';},
 maybeAutoSave:async()=>{},notifyDone:()=>{},CHAR_DELIVERABLES:[],setStatus:(id,p)=>board.updateData(id,p)};
 const api=new Function(...Object.keys(bindings),code+'\nreturn {'+names.filter(n=>!['mediaBoard','assertMediaCurrent'].includes(n)&&source.includes('function '+n+'(')).join(',')+'};')(...Object.values(bindings));
 return {api,assets,board,controller,errors,toasts,bindings,scopes,setBefore(fn){beforeResolve=fn;}};
}
let checks=0;
for(const background of [false,true]){
 for(const [method,args,label,count] of [
 ['applyCropToNewNodeInner',[{x:0,y:0,w:1,h:1}],'裁剪',1],
 ['applyGridSplitFractionalInner',[[.5],[]],'宫格切分 1×2',2],
 ['createStoryboardGroupInner',[['0-0','0-1'],[.5],[]],'创建分镜组',2],
 ['applyResizeInner',[{}],'调整尺寸 2048×2048',1],
 ['applyDenoiseLocalInner',[50],'本地去噪',1],
 ['applyMarkInner',[],'标记合成',1],
 ]){
  if(background&&['applyResizeInner','applyDenoiseLocalInner','applyMarkInner'].includes(method))continue;
  const q=host(background);await q.api[method]('source',...args);
  assert.equal(q.assets.length,count,`${method} 新成品收录 ${count} 张（后台=${background}）`);
  for(const asset of q.assets){assert.equal(asset.kind,'image');assert.equal(asset.boardId,'board-a');assert.equal(asset.model,label);assert.match(asset.prompt,/春日海报/);assert.equal(asset.deduplicate,true);}
  if(count>1){assert.equal(new Set(q.assets.map(a=>a.group.groupId)).size,1);assert.equal(new Set(q.assets.map(a=>a.group.groupSlot)).size,count);assert.equal(q.assets[0].group.groupCover,true);assert.match(q.assets[0].group.groupSlot,/tile-r1c1/);
   if(!background){const group=q.assets[0].group.groupId;await q.api[method]('source',...args);assert.equal(q.assets[count].group.groupId,group,'重做使用同一资产组');}}
  checks++;
 }
}
for(const method of ['applyCropToNewNodeInner','applyGridSplitFractionalInner','createStoryboardGroupInner','applyResizeInner','applyDenoiseLocalInner','applyMarkInner']){
 const q=host();q.setBefore(()=>q.controller.abort());const args=method==='applyCropToNewNodeInner'?[{}]:method==='createStoryboardGroupInner'?[['0-0'],[.5],[]]:method==='applyGridSplitFractionalInner'?[[.5],[]]:method==='applyDenoiseLocalInner'?[50]:method==='applyMarkInner'?[]:[{}];
 await q.api[method]('source',...args);assert.equal(q.assets.length,0,`${method} 取消不收录`);checks++;
}
for(const stale of [false,true]){
 const q=host();if(stale)q.bindings.onCollect=()=>q.board.nodes[0].data.src='changed';
 await q.api.saveNodeImageToAssets('source');assert.equal(q.assets.length,stale?0:1);
 if(!stale){assert.equal(q.assets[0].boardId,'board-a');assert.equal(q.assets[0].nodeId,'source');assert.equal(q.assets[0].deduplicate,true);assert(q.toasts.some(t=>t[0]==='已保存到资产库'));}
 checks++;
}
{
 const q=host();q.bindings.onCollect=()=>q.board.nodes.at(-1).data.src='new-user-image';
 await q.api.applyCropToNewNodeInner('source',{});assert.equal(q.assets.length,0,'成品在收录期间被用户改动，守卫拒绝旧内容');assert.equal(q.errors.length,0);checks++;
}
for(const stale of [false,true]){
 const q=host();q.board.nodes.push({id:'story',type:'group',position:{x:0,y:0},data:{frameless:true,storyOrder:['source'],storyCols:1}});
 if(stale)q.setBefore(()=>q.board.nodes[0].data.src='changed');
 await q.api.stitchStoryboardGroup('story');assert.equal(q.assets.length,stale?0:1);checks++;
}
{
 const q=host();q.board.nodes.push({id:'story',type:'group',position:{x:0,y:0},data:{frameless:true,storyOrder:['source'],storyCols:1,title:'分镜组 · 春日海报'}});
 await q.api.stitchStoryboardGroup('story');assert.equal(q.assets.length,1);assert.equal(q.assets[0].model,'分镜拼接');assert.equal(q.assets[0].boardId,'board-a');checks++;
}
{
 const q=host();q.bindings.rejectCollect=true;await q.api.applyCropToNewNodeInner('source',{});assert(q.board.nodes.some(n=>n.data.src==='cropped'));assert.equal(q.errors[0]?.[0],'资产收录');checks++;
}
for(const method of ['applyResizeInner','applyDenoiseLocalInner']){
 const q=host(),group={groupId:'edit:batch',groupLabel:'批量编辑',groupKind:'generation',groupSlot:'source-a',groupCover:true};
 q.scopes.get('source').assetGroup=group;await q.api[method]('source',method==='applyResizeInner'?{}:50);
 assert.equal(q.assets.length,1);assert.deepEqual(q.assets[0].group,group);assert.equal(q.assets[0].deduplicate,true);assert.match(q.assets[0].model,method==='applyResizeInner'?/调整尺寸/:/本地去噪/);checks++;
}
console.log(`PASS 编辑结果资产收录 ${checks} 场景：操作标签、来源、画布、稳定组槽、后台切板、取消与失败隔离`);

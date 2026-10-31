import type {AppNode} from '../types';
import {isAgentMemberGroup,agentGroupMemberMode} from './groupTraversal';
type Board={nodes:AppNode[];edges:Array<{id:string;source:string;target:string;sourceHandle?:string|null;targetHandle?:string|null}>};
const ordinary=isAgentMemberGroup;
/** 普通布局/图层成员及其嵌套树复用原输出CAS；画板/海报仍拒绝。旧普通组快照字面格式保留。 */
export function agentOutputGroupScope(board:Board,nodeId:string,allowedConsumerIds?:readonly string[]):string{
 const node=board.nodes.find(n=>n.id===nodeId);if(!node)throw Error('原生产节点不存在');if(!node.parentId)return 'flat';
 const group=board.nodes.find(n=>n.id===node.parentId);
 if(!ordinary(group)||group!.data.ignored)throw Error('只支持空闲成员组；画板或海报须单独核对影响');
 if(group!.parentId||board.nodes.some(n=>n.parentId===group!.id&&n.type==='group'))return nestedScope(board,node,allowedConsumerIds);
 const members=board.nodes.filter(n=>n.parentId===group.id);if(members.length>64||members.some(n=>n.type==='group'))throw Error('分组成员超出64项或含嵌套组，保留待核对');
 const outgoing=board.edges.filter(e=>e.source===group.id);if(outgoing.length&&(!allowedConsumerIds||outgoing.some(e=>!allowedConsumerIds.includes(e.target))||new Set(outgoing.map(e=>e.target)).size!==outgoing.length))throw Error(`分组已有未明确映射的聚合消费者，须核对后再采用：${outgoing.map(e=>e.target).slice(0,5).join('、')}`);
 const memberIds=new Set(members.map(n=>n.id)),edges=board.edges.filter(e=>e.source===group.id||e.target===group.id||memberIds.has(e.source)||memberIds.has(e.target));
 const snapshot={group:{id:group.id,type:group.type,parentId:group.parentId,ignored:group.data.ignored,position:group.position,...agentGroupMemberMode(group)},members:members.map(n=>({id:n.id,type:n.type,parentId:n.parentId,ignored:n.data.ignored,position:n.position})).sort((a,b)=>a.id.localeCompare(b.id)),edges:edges.map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??null,targetHandle:e.targetHandle??null})).sort((a,b)=>a.id.localeCompare(b.id))};
 const signature=JSON.stringify(snapshot);if(signature.length>16384)throw Error('分组作用域超过16KiB，保留待核对');return signature;
}
function nestedScope(board:Board,node:AppNode,allowedConsumerIds?:readonly string[]):string{
 if(!allowedConsumerIds)throw Error('普通嵌套组须经原run明确映射消费者');
 const ancestors=new Set<string>();let parentId=node.parentId,root:AppNode|undefined;
 while(parentId){if(ancestors.has(parentId)||ancestors.size>=4)throw Error('普通嵌套组父级循环或超过4层');ancestors.add(parentId);root=board.nodes.find(n=>n.id===parentId);if(!ordinary(root)||root!.data.ignored)throw Error('原生产节点祖先须为空闲有效普通组');parentId=root!.parentId;}
 const groups:AppNode[]=[],members:AppNode[]=[],seen=new Set<string>();
 const visit=(g:AppNode,depth:number)=>{if(!ordinary(g)||depth>4||groups.length>=16||seen.has(g.id))throw Error('普通嵌套组类型/循环或4层/16组限制不符');seen.add(g.id);groups.push(g);for(const n of board.nodes.filter(n=>n.parentId===g.id)){if(n.type==='group')visit(n,depth+1);else{if(seen.has(n.id))throw Error('普通嵌套组成员ID重复');seen.add(n.id);members.push(n);}if(seen.size>65)throw Error('普通嵌套组成员超过64项');}};visit(root!,1);
 if(!seen.has(node.id))throw Error('原生产节点不在已核对组树内');
 const groupIds=new Set(groups.map(g=>g.id)),outgoing=board.edges.filter(e=>groupIds.has(e.source)),pairs=outgoing.map(e=>e.source+'\u0000'+e.target);
 if(outgoing.some(e=>!allowedConsumerIds.includes(e.target))||new Set(pairs).size!==pairs.length)throw Error('嵌套组含未明确映射或重复的聚合消费者');
 const facts=(n:AppNode)=>({id:n.id,type:n.type,parentId:n.parentId,ignored:n.data.ignored,position:n.position,...agentGroupMemberMode(n)});
 const snapshot={schemaVersion:2,rootGroupId:root!.id,nodeId:node.id,groups:groups.map(facts).sort((a,b)=>a.id.localeCompare(b.id)),members:members.map(facts).sort((a,b)=>a.id.localeCompare(b.id)),edges:board.edges.filter(e=>seen.has(e.source)||seen.has(e.target)).map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??null,targetHandle:e.targetHandle??null})).sort((a,b)=>a.id.localeCompare(b.id))};
 const signature=JSON.stringify(snapshot);if(signature.length>16384)throw Error('嵌套组作用域超过16KiB，保留待核对');return signature;
}

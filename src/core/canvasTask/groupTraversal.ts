import type {AppNode,AgentGroupMemberOutputMode} from '../types';

/** 与runner.nodeOutput(group)一致的成员传值；图层合成仍走原显式合成操作。 */
export function isAgentMemberGroup(node:AppNode|undefined):node is AppNode {
 return !!node&&node.type==='group'&&node.data.status!=='running'&&!node.data.artboard&&!node.data.posterJob
  &&(node.data.layerGroup===undefined||typeof node.data.layerGroup==='boolean');
}

/** 普通组省略字段以保留旧签名字面格式；图层组必须声明其原成员传值语义。 */
export function agentGroupMemberMode(node:AppNode):{outputMode?:AgentGroupMemberOutputMode} {
 if(node.type!=='group')return {};
 if(!isAgentMemberGroup(node))throw Error('组类型或运行状态不支持成员传值');
 return node.data.layerGroup?{outputMode:'layer-members-v1'}:{};
}

async function runAgentLocalEdit(id: string, policy?: CanvasRunnerPolicy) {
  const board = useBoard.getState(), node = board.nodes.find(n => n.id === id); if (!node) throw Error('处理节点已不存在');
  const data = node.data, frozen = sigOf(id), signal = taskSignal(id);
  const assertCurrent = () => { signal?.throwIfAborted(); assertRunnerWrite(id); policy?.assertCurrent?.(); if (useBoard.getState().activeId !== board.activeId || sigOf(id) !== frozen) throw Error('原素材或处理参数已变化，已停止本次处理'); };
  const upstream = collectUpstream(id), sources = getAgentDerivedCapability(node.type!)?.source.media === 'video' ? upstream.videos : upstream.images;
  const { runAgentNewDerivedNode } = await import('./agentRuntime/derivedNodeHost');
  await runAgentNewDerivedNode(id, sources, { signal, assertCurrent, userText: policy?.derivedUserText, enhanceNative: async () => {
    if (data.factor !== undefined) { const size = await imageDims(sources[0]); if (!size) throw Error('无法读取原图尺寸'); const target = (await import('./agentRuntime/derivedTask')).resolveAgentEnhanceTarget(data, size); useBoard.getState().updateData(id, { target: target.target, agentFactorTarget: target.target }, { result: true }); }
    useBoard.getState().updateData(id, { status: 'idle' }, { result: true });
    await runEnhanceLocal(id); assertCurrent(); const output = useBoard.getState().nodes.find(n => n.id === id)!.data;
    if (output.status !== 'done' || typeof output.result !== 'string') throw Error(String(output.error ?? '分区放大未完成'));
    return { src: output.result, w: Number(output.resultW), h: Number(output.resultH), productionReady: output.productionReady as boolean | undefined, qualityGate: output.qualityGate as string | undefined, hybridUsedLocal: output.hybridUsedLocal as boolean | undefined, report: output.report as string | undefined, reportDetail: output.reportDetail as string | undefined };
  } });
}

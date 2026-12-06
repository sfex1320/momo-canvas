const outputFields=(value,keys)=>Object.fromEntries(keys.filter(key=>value[key]!==undefined).map(key=>[key,value[key]]));
/** 读取共享路径表和范围编号；兼容旧清单及 verbose 的完整数组，返回独立副本。 */
export function restoreInputSet(inputSets,fileSet){
 if(!inputSets?.format&&Array.isArray(inputSets?.[fileSet]))return [...inputSets[fileSet]];
 const files=inputSets?.files,encoded=inputSets?.sets?.[fileSet];
 const invalid=()=>Error('输入清单缺失或范围编号无效：'+fileSet);
 if(inputSets?.format!=='path-ranges-v1'||!Array.isArray(files)||typeof encoded!=='string')throw invalid();
 const restored=[];let last=-1;
 if(encoded)for(const range of encoded.split(',')){
  if(!/^[0-9a-z]+(?:-[0-9a-z]+)?$/.test(range))throw invalid();
  const [from,to=from]=range.split('-').map(value=>parseInt(value,36));
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<=last||to<from||to>=files.length)throw invalid();
  for(let index=from;index<=to;index++){if(typeof files[index]!=='string')throw invalid();restored.push(files[index]);}
  last=to;
 }
 return restored;
}
/** 每条路径只存一次；已排序输入的连续编号合并为范围，避免重复列出整个保守清单。 */
function compactInputSets(inputSets){
 const unique=new Set();for(const files of Object.values(inputSets))for(const file of files)unique.add(file);
 const files=[...unique].sort(),indices=new Map(files.map((file,index)=>[file,index]));
 const sets=Object.fromEntries(Object.entries(inputSets).map(([key,paths])=>{
  const ranges=[];let from,end;
  const flush=()=>{if(from!==undefined)ranges.push(from===end?from.toString(36):from.toString(36)+'-'+end.toString(36));};
  for(const path of paths){
   const index=indices.get(path);if(from===undefined)from=index;else if(index!==end+1){flush();from=index;}end=index;
  }
  flush();return [key,ranges.join(',')];
 }));
 return {format:'path-ranges-v1',files,sets};
}
/** 仅投影标准输出；完整计划和缓存判定仍使用原对象，不丢校验输入。 */
export function planOutput(plan,verbose){
 if(verbose)return plan;
 const fields=['root','cache','evidence','dist','resultsFile','baseline','port','portEnd','speed','logicalCores','concurrency','args','noCache','excluded','exclusionDetails','discovery','selection','requiresDist','expectedFailures','node','configFiles','driverInputs','buildEstimates','bundleEstimate','quick','hashCounts','compilation','fingerprintsComputed'];
 const testFields=['script','baseScript','family','outside','isolateEvidence','expectedFailure','requiresDist','shard','group','timeoutMs','timingSensitive','exclusive','timingReason','dependencies','lane','audit','redirects','expectedCases','estimatedMs','durationSource','smoke','alwaysRun','hashCounts'];
 const tests=plan.tests.map(test=>({...outputFields(test,testFields),inputs:outputFields(test.inputs,['mode','fixtureRoots','fixturesDeclared','fileSet','fixtureSet','forceRawReason'])}));
 const inputSets=compactInputSets(Object.fromEntries([...new Set(tests.map(t=>t.inputs.fileSet))].map(key=>[key,plan.inputSets[key]])));
 const fixtureSets=Object.fromEntries(Object.entries(plan.fixtureSets).map(([key,fixture])=>[key,{...outputFields(fixture,['roots','excluded','missing','mode']),fileCount:fixture.files.length}]));
 return {...outputFields(plan,fields),tests,inputSets,fixtureSets,outputNote:'输入清单共享路径表与范围编号，可用 restoreInputSet 还原；夹具仅列根路径和数量，省略指纹证据与逐项输入；完整内容请加 --verbose。'};
}
export function cacheOutput(report,verbose){
 if(verbose)return report;
 return {...report,tests:report.tests.map(test=>({...test,changes:test.changes.map(change=>{
  if(!change.files)return change;
  return {...change,files:change.files.slice(0,10),fileCount:change.files.length,omittedFiles:Math.max(0,change.files.length-10)};
 })})),outputNote:'文件差异每个分项最多列 10 条；fileCount 为总数，完整差异请加 --verbose。'};
}

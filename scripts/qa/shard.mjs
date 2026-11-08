/** 零基分片；调用者先确定稳定用例顺序，各分片只执行属于自己的序号。 */
export function shardCases(cases){
 const rawIndex=process.env.MOMO_QA_SHARD_INDEX,rawCount=process.env.MOMO_QA_SHARD_COUNT;
 if(rawIndex===undefined&&rawCount===undefined)return cases.slice();
 const index=Number(rawIndex),count=Number(rawCount);
 if(rawIndex===undefined||rawCount===undefined||!/^\d+$/.test(rawIndex)||!/^\d+$/.test(rawCount)||!Number.isSafeInteger(index)||!Number.isSafeInteger(count)||count<1||index<0||index>=count)throw Error('MOMO_QA_SHARD_INDEX/COUNT 必须成对设置，INDEX 为零基且小于 COUNT');
 return cases.filter((_,i)=>i%count===index);
}

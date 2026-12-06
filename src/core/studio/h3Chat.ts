import type {ModelCard} from '../types';
import {chatStream} from '../services/llm';

/** 保持原对话用量链；可取消的导演任务把信号传到实际传输层。 */
export async function chatH3Once(card:ModelCard,system:string,user:string,signal:AbortSignal):Promise<string>{
  signal.throwIfAborted();
  const text=(await chatStream(card,[{role:'user',text:user}],{system,signal})).text;
  signal.throwIfAborted();
  return text.trim();
}

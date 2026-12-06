import { resolveModelCard } from './stores/settingsStore';
import { useUsage } from './stores/usageStore';
import { chatCaps } from './modelMeta';
import { prepareImageUpload } from './imageUpload';
import { chatPromptResult } from './services/llm';

export async function recognizeTextureSource(src: string, signal: AbortSignal) {
  const card = resolveModelCard('chat');
  if (!chatCaps(card).vision) throw Error('当前对话模型不能看图，请在模型设置中选择支持识图的对话模型。');
  const { refImages } = await prepareImageUpload([src], undefined, { enabled: true, maxEdge: 1280, maxMP: 1.6, maxMB: 2 }, signal);
  signal.throwIfAborted();
  const system = '为原图的保真去纹理重绘写一段中文画面描述。只写可见的主体、动作与朝向、衣装与道具、构图和背景光色，优先记录能区分原图的特征。看不清的性别、身份和文字不要猜测。不加创作建议、清晰度修饰、模型参数或操作步骤。输出一段不超过240字的纯文本。';
  const user = '仔细观察这张原图，写出本次重绘必须保留的画面特征。';
  const started = Date.now();
  try {
    const text = (await chatPromptResult(card, [{ role: 'user', text: user, images: refImages }], system, signal)).trim();
    signal.throwIfAborted();
    if (!text) throw Error('模型没有返回画面描述。');
    useUsage.getState().record(card, { ok: true, inTok: Math.ceil((system.length+user.length)/2)+1600, outTok: Math.ceil(text.length/2), durMs: Date.now()-started });
    return { text: text.slice(0, 1200), model: card.model };
  } catch (error) {
    if (!signal.aborted) useUsage.getState().record(card, { ok: false, durMs: Date.now()-started });
    throw error;
  }
}

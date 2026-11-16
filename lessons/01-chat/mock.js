// 剧本模式：没有设置 LLM_API_KEY 时，用固定规则代替模型回复。
// 只用来在没有 key 的时候把程序跑起来，课文里的机制（messages 怎么变化）照样看得到。
if (!process.env.LLM_API_KEY) {
  console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。');
}

export function mockChat(messages) {
  const userMessages = messages.filter((m) => m.role === 'user');
  const last = userMessages.at(-1).content;
  return {
    role: 'assistant',
    content: `[剧本] 你刚才说的是「${last}」。这次请求里一共带了 ${messages.length} 条消息，其中 ${userMessages.length} 条是你说的。`,
  };
}

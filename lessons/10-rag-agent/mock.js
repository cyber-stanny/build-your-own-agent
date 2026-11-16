// 剧本模式：没有设置 LLM_API_KEY 时，用固定规则代替模型回复。
// 剧本不会真的读懂课文，只会两件事：
//   1. 没有检索结果时（默认模式），拿你的原话调用 search_docs；
//   2. 看到检索结果以后，说出排在第一的那一块，并标上它的编号。
// 检索是真的执行的，只有「下一步做什么」是写死的。
if (!process.env.LLM_API_KEY) {
  console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。');
}

function reply(content, toolName, args) {
  const message = { role: 'assistant', content: `[剧本] ${content}` };
  if (toolName) {
    message.tool_calls = [
      { id: `call_${Date.now()}`, type: 'function', function: { name: toolName, arguments: JSON.stringify(args) } },
    ];
  }
  return message;
}

export function mockChat(messages) {
  const last = messages.at(-1);
  // 检索结果的第一行长这样：[04-context#12] 第 4 课：…… > 忘事是裁出来的
  const first = last.content.match(/\[([^\]]+#\d+)\] .+ > (.+)/);

  if (first) return reply(`检索到的第一块是「${first[2]}」，答案应该在这一节里 [${first[1]}]。`);
  // --pre 模式下请求里没有工具，不能去调 search_docs。
  const preRetrieved = last.content.startsWith('下面是从课文里检索到的内容');
  if (last.role === 'user' && !preRetrieved) return reply('我先查一下课文。', 'search_docs', { query: last.content });
  return reply('没有检索到相关的内容，课文里可能没有讲。');
}

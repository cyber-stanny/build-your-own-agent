// 剧本模式：没有设置 LLM_API_KEY 时，用固定规则代替模型回复。
// 规则：你的话里出现文件路径（比如 src/cart.js），就请求读取它；读到以后，报告文件有几行。
if (!process.env.LLM_API_KEY) {
  console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。');
}

export function mockChat(messages) {
  const last = messages.at(-1);

  if (last.role === 'tool') {
    const lineCount = last.content.trimEnd().split('\n').length;
    return {
      role: 'assistant',
      content: `[剧本] 文件读到了，一共 ${lineCount} 行。真实模型会在这里根据文件内容回答你的问题。`,
    };
  }

  const path = last.content.match(/[\w./-]+\.\w+/)?.[0];
  if (path) {
    return {
      role: 'assistant',
      content: `[剧本] 我需要先看一下 ${path}。`,
      tool_calls: [
        { id: 'call_1', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path }) } },
      ],
    };
  }

  return {
    role: 'assistant',
    content: '[剧本] 这个问题不需要读文件，我直接回答。（在问题里写上文件路径，比如 src/cart.js，剧本会演示一次工具调用。）',
  };
}

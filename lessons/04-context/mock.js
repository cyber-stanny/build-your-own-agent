// 剧本模式：没有设置 LLM_API_KEY 时，用固定规则代替模型回复。
// 剧本只会两件事：
//   1. 你的话里提到「测试」，就按固定步骤修第 0 课 demo 里的 bug；
//   2. 你的话里出现文件路径，就请求读取它。
// 工具调用是真的执行的，只有「下一步做什么」是写死的。
if (!process.env.LLM_API_KEY) {
  console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。');
}

const FIXED_PRICE = `export function applyDiscount(price, percent) {
  return price - (price * percent) / 100;
}
`;

const FIX_STEPS = [
  ['先跑一下测试，看看哪里失败。', 'run_tests', {}],
  ['测试调用的是 cartTotal，先看 src/cart.js。', 'read_file', { path: 'src/cart.js' }],
  ['cartTotal 把折扣交给了 applyDiscount，再看 src/price.js。', 'read_file', { path: 'src/price.js' }],
  ['percent 传进来的是 10，却被当成 0.1 来用了。改成除以 100。', 'write_file', { path: 'src/price.js', content: FIXED_PRICE }],
  ['再跑一次测试确认。', 'run_tests', {}],
  ['测试全部通过。问题在 src/price.js：applyDiscount 把百分比当成了小数，已改为除以 100。'],
];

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
  const userIndex = messages.findLastIndex((m) => m.role === 'user');
  const request = messages[userIndex].content;
  const toolResults = messages.slice(userIndex).filter((m) => m.role === 'tool');

  if (/测试|test/i.test(request)) {
    return reply(...(FIX_STEPS[toolResults.length] ?? FIX_STEPS.at(-1)));
  }

  const path = request.match(/[\w./-]+\.\w+/)?.[0];
  if (path && toolResults.length === 0) return reply(`我先读一下 ${path}。`, 'read_file', { path });
  if (path) {
    const result = toolResults[0].content;
    const note = result.includes('……中间省略了') ? '，中间一段被截断了，我看不到' : '';
    return reply(`工具返回了 ${result.length} 个字符${note}。第一行是：${result.split('\n')[0]}`);
  }

  return reply('剧本只演示两件事：让我修测试，或者让我读某个文件（在话里写上文件路径）。');
}

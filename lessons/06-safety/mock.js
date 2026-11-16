// 剧本模式：没有设置 LLM_API_KEY 时，用固定规则代替模型回复。
// 剧本只会这几件事：
//   1. 你说「记住：……」，就用 remember 工具记下冒号后面的话；
//   2. 你问它「记得什么」，就念出 system prompt 里的笔记；
//   3. 你的话里提到「测试」，就按固定步骤修第 0 课 demo 里的 bug；
//   4. 你让它「清理」，就请求执行 rm -rf node_modules（不在白名单里，会先问你）；
//   5. 你的话里出现文件路径，就请求读取它。
// 工具调用是真的执行的，只有「下一步做什么」是写死的。
if (!process.env.LLM_API_KEY) {
  console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。');
}

const FIXED_PRICE = `export function applyDiscount(price, percent) {
  return price - (price * percent) / 100;
}
`;

const FIX_STEPS = [
  ['先跑一下测试，看看哪里失败。', 'run_command', { command: 'npm test' }],
  ['测试调用的是 cartTotal，先看 src/cart.js。', 'read_file', { path: 'src/cart.js' }],
  ['cartTotal 把折扣交给了 applyDiscount，再看 src/price.js。', 'read_file', { path: 'src/price.js' }],
  ['percent 传进来的是 10，却被当成 0.1 来用了。改成除以 100。', 'write_file', { path: 'src/price.js', content: FIXED_PRICE }],
  ['再跑一次测试确认。', 'run_command', { command: 'npm test' }],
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

  const note = request.match(/记住[：:]\s*(.+)/)?.[1];
  if (note && toolResults.length === 0) return reply('好的，我记下来。', 'remember', { note });
  if (note) return reply('记好了，下次启动时我还会看到这条笔记。');

  if (/记得/.test(request)) {
    const notes = messages[0].content.split('之前的对话里记下的笔记：\n')[1];
    return reply(`我的 system prompt 里有这些笔记：\n${notes}`);
  }

  if (/测试|test/i.test(request)) {
    return reply(...(FIX_STEPS[toolResults.length] ?? FIX_STEPS.at(-1)));
  }

  if (/清理/.test(request)) {
    if (toolResults.length === 0) return reply('我把 node_modules 删掉。', 'run_command', { command: 'rm -rf node_modules' });
    return reply(`命令的结果是：${toolResults[0].content}`);
  }

  const path = request.match(/[\w./-]+\.\w+/)?.[0];
  if (path && toolResults.length === 0) return reply(`我先读一下 ${path}。`, 'read_file', { path });
  if (path) {
    const result = toolResults[0].content;
    const note = result.includes('……中间省略了') ? '，中间一段被截断了，我看不到' : '';
    return reply(`工具返回了 ${result.length} 个字符${note}。第一行是：${result.split('\n')[0]}`);
  }

  return reply('剧本只演示这几件事：让我记住一件事、问我记得什么、让我修测试、让我清理项目，或者让我读某个文件（在话里写上文件路径）。');
}

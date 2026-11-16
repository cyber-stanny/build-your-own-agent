// 剧本模式：没有设置 LLM_API_KEY 时，用固定规则代替模型回复。
// 剧本只会这几件事：
//   1. 你让它「实现」SPEC 里的结算功能，就按固定步骤做：列计划、写代码，
//      中途故意提前说「做完了」，让你看到代码怎么把它打回去；
//   2. 你说「记住：……」，就用 remember 工具记下冒号后面的话；
//   3. 你的话里出现文件路径，就请求读取它。
// 工具调用是真的执行的，只有「下一步做什么」是写死的。
if (!process.env.LLM_API_KEY) {
  console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。');
}

const COUPON = `export function applyCoupon(amount, code) {
  if (code === 'SAVE10') return amount * 0.9;
  if (code === 'MINUS20') return amount >= 100 ? amount - 20 : amount;
  throw new Error(\`无效的优惠码：\${code}\`);
}
`;

const SHIPPING = `export function shippingFee(amount) {
  return amount < 99 ? 10 : 0;
}
`;

const CHECKOUT = `import { subtotal } from './cart.js';
import { applyCoupon } from './coupon.js';
import { shippingFee } from './shipping.js';

const round = (n) => Math.round(n * 100) / 100;

export function checkout(items, { coupon, member } = {}) {
  const sub = round(subtotal(items));
  let amount = coupon ? applyCoupon(sub, coupon) : sub;
  if (member) amount *= 0.95;
  amount = round(amount);
  const shipping = shippingFee(amount);
  return { subtotal: sub, discount: round(sub - amount), shipping, total: round(amount + shipping) };
}
`;

const plan = (...statuses) => ({
  todos: ['写优惠码 src/coupon.js', '写运费 src/shipping.js', '写结算 src/checkout.js', '跑测试确认全部通过'].map(
    (content, i) => ({ content, status: statuses[i] }),
  ),
});

// 每一步：[说的话, 工具名, 参数]。没有工具名的一步，就是它说「做完了」。
const SPEC_STEPS = [
  ['任务有好几块，先列计划。', 'update_todos', plan('in_progress', 'pending', 'pending', 'pending')],
  ['先看规则。', 'read_file', { path: 'SPEC.md' }],
  ['写优惠码。', 'write_file', { path: 'src/coupon.js', content: COUPON }],
  ['写运费。', 'write_file', { path: 'src/shipping.js', content: SHIPPING }],
  ['优惠码和运费写好了，更新计划。', 'update_todos', plan('done', 'done', 'pending', 'pending')],
  ['优惠码和运费都写好了，做完了。'], // 剧本故意在这里提前收工
  ['检查说结算还没写，测试也没过。接着写结算。', 'write_file', { path: 'src/checkout.js', content: CHECKOUT }],
  ['跑一下测试。', 'run_command', { command: 'npm test' }],
  ['测试全部通过，更新计划。', 'update_todos', plan('done', 'done', 'done', 'done')],
  ['做完了：新增 src/coupon.js、src/shipping.js，实现了 src/checkout.js，测试全部通过。'],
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
  // 找到你说的最后一句话。以 [自动检查] 开头的是代码发的，跳过。
  const userIndex = messages.findLastIndex((m) => m.role === 'user' && !m.content.startsWith('[自动检查]'));
  const request = messages[userIndex].content;
  const after = messages.slice(userIndex);
  const toolResults = after.filter((m) => m.role === 'tool');
  const replies = after.filter((m) => m.role === 'assistant').length;

  if (/实现|SPEC|结算/i.test(request)) return reply(...(SPEC_STEPS[replies] ?? SPEC_STEPS.at(-1)));

  const note = request.match(/记住[：:]\s*(.+)/)?.[1];
  if (note && toolResults.length === 0) return reply('好的，我记下来。', 'remember', { note });
  if (note) return reply('记好了，下次启动时我还会看到这条笔记。');

  const path = request.match(/[\w./-]+\.\w+/)?.[0];
  if (path && toolResults.length === 0) return reply(`我先读一下 ${path}。`, 'read_file', { path });
  if (path) return reply(`工具返回了 ${toolResults[0].content.length} 个字符。第一行是：${toolResults[0].content.split('\n')[0]}`);

  return reply('剧本只演示这几件事：让我按 SPEC.md 实现结算功能、让我记住一件事，或者让我读某个文件（在话里写上文件路径）。');
}

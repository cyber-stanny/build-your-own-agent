// 链式（prompt chaining）：把任务拆成固定的几步，每一步处理上一步的结果。
// 例子：根据第 2 课到第 3 课的代码改动，写一段给读者看的更新说明。
//   第 1 步：模型从 diff 里列出改动要点；
//   检查：代码检查要点的格式，不对就停下；
//   第 2 步：模型把要点写成一段面向读者的说明。
import { spawnSync } from 'node:child_process';
import { llm, calls } from './llm.js';

const diff = spawnSync('git', ['diff', '--no-index', '../02-tools/agent.js', '../03-loop/agent.js'], {
  cwd: import.meta.dirname,
  encoding: 'utf8',
}).stdout;
console.log(`输入：第 2 课到第 3 课的 diff，${diff.length} 个字符\n`);

// 第 1 步
const points = await llm(
  `下面是一段代码 diff。用 3 到 6 条要点列出改了什么，每条一行，以「- 」开头。只写事实，不要评价。\n\n${diff}`,
  { mock: () => '\n- 只调用一次工具的 if 换成了 runAgent() 里的循环\n- 新增 write_file 和 run_tests 两个工具\n- 加了 MAX_STEPS，最多调用 20 次模型\n- 工具出错时把错误信息交回给模型' },
);
console.log(`第 1 步，改动要点：\n${points}\n`);

// 检查：这一步是代码，不是模型。格式不对就停下，不把错的东西传给下一步。
const lines = points.split('\n').filter((line) => line.trim().startsWith('- '));
if (lines.length < 3 || lines.length > 6) {
  console.log(`检查没通过：要点应该有 3 到 6 条，实际有 ${lines.length} 条。停下。`);
  console.log(`\n一共调用了 ${calls} 次模型`);
  process.exit(1);
}
console.log(`检查通过：${lines.length} 条要点\n`);

// 第 2 步
const note = await llm(
  `下面是课程代码的改动要点。写一段给课程读者看的更新说明，不超过 100 字，不要出现代码。\n\n${lines.join('\n')}`,
  { mock: () => '这一版的 agent 不再只调用一次工具：它会一直读文件、改代码、跑测试，直到它认为做完了，最多调用 20 次模型。工具出错时，错误会交回给它自己处理。' },
);
console.log(`第 2 步，更新说明：\n${note}`);
console.log(`\n一共调用了 ${calls} 次模型`);

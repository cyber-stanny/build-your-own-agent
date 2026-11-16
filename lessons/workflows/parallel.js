// 并行（parallelization）：几次模型调用同时进行，再由代码把结果合起来。有两种用法：
//   分工（sectioning）：把任务拆成互不依赖的几块，各自交给一次调用；
//   投票（voting）：同一个问题问好几次，按多数结果下结论。
// 例子：审查 sample.js 里的一个小函数。
import fs from 'node:fs';
import { llm, calls } from './llm.js';

const code = fs.readFileSync(new URL('./sample.js', import.meta.url), 'utf8');

// 分工：三个审查角度互不依赖，可以同时问。
const aspects = {
  正确性: '只看正确性：有没有输入会让它算错？举出具体的输入和错误结果。',
  可读性: '只看可读性：命名、注释、结构有没有让人看不懂的地方？',
  健壮性: '只看健壮性：遇到空字符串、负数、非数字这类异常输入会怎样？',
};
const mockReview = {
  正确性: '"12.3" 会得到 1203，应该是 1230：小数部分只有一位时没有补 0。',
  可读性: '命名清楚，注释有例子。可以说明 fen 默认值为什么是 \'0\'。',
  健壮性: '"abc" 会得到 NaN，"-1.5" 会得到 -95。没有校验输入。',
};

let start = Date.now();
const reviews = await Promise.all(
  Object.entries(aspects).map(([name, ask]) =>
    llm(`${ask}最多三句话。\n\n${code}`, { mock: () => mockReview[name] }).then((text) => `【${name}】${text}`),
  ),
);
console.log(`分工：三个角度同时审查，用了 ${((Date.now() - start) / 1000).toFixed(1)} 秒\n`);
console.log(`${reviews.join('\n\n')}\n`);

// 投票：同一个问题问三次，按多数下结论。
start = Date.now();
const votes = await Promise.all(
  [1, 2, 3].map(() =>
    llm(`这段代码有没有会让结果算错的 bug？只回答「有」或「没有」。\n\n${code}`, { mock: () => '有' }),
  ),
);
const yes = votes.filter((v) => v.includes('有') && !v.includes('没有')).length;
console.log(`投票：问了三次，用了 ${((Date.now() - start) / 1000).toFixed(1)} 秒`);
console.log(`回答：${votes.join('、')}`);
console.log(`结论：${yes >= 2 ? '有 bug' : '没有 bug'}（${yes} 票认为有）`);
console.log(`\n一共调用了 ${calls} 次模型`);

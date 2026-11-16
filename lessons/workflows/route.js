// 路由（routing）：先给输入分类，再按类别交给不同的处理方式。
// 例子：分拣读者对这门课的反馈。分类用一次模型调用；不同类别的后续处理不一样，有的根本不用模型。
import { llm, calls } from './llm.js';

// 编出来的四条示例反馈。
const feedback = [
  '第 3 课跑 agent.js 报错：TypeError: fetch failed，cause 是 ECONNREFUSED',
  '为什么第 4 课按整轮裁剪对话，而不是一条一条删？',
  '能不能加一课讲 MCP？',
  '第 5 课有个错别字，「记住」写成了「记往」，应该是「记住」',
];

const CATEGORIES = ['运行报错', '概念提问', '内容勘误', '新课建议'];

// 剧本模式下按关键词分类，代替模型。
function mockClassify(prompt) {
  const text = prompt.split('反馈：')[1];
  if (/报错|Error/.test(text)) return '运行报错';
  if (/为什么|怎么/.test(text)) return '概念提问';
  if (/应该是|错别字/.test(text)) return '内容勘误';
  return '新课建议';
}

// 每个类别一种处理方式。运行报错和概念提问要模型来写回复，各用一个专门的 prompt；另外两类只要记下来。
const handlers = {
  运行报错: (text) =>
    llm(`读者运行课程代码时遇到了下面的报错。给出最多 3 条排查步骤，每条一句话。\n\n${text}`, {
      system: '你是这门 agent 课程的助教。课程代码通过环境变量 LLM_API_KEY、LLM_BASE_URL、LLM_MODEL 连接模型服务。',
      mock: () => '1. 检查 LLM_BASE_URL 是否写对。2. 用 curl 访问这个地址，确认网络能通。3. 如果用了代理，确认 Node 也走了代理。',
    }),
  概念提问: (text) =>
    llm(`用两三句话回答读者的问题，并说明可以回到哪一课复习。\n\n${text}`, {
      system: '你是这门 agent 课程的助教。课程第 4 课讲上下文管理：估算 token、截断工具结果、按整轮裁剪旧对话。',
      mock: () => '一条带 tool_calls 的消息后面必须跟着对应的工具结果，一条一条删会把它们拆开。按整轮删能保证结构完整。可以回到第 4 课复习。',
    }),
  内容勘误: async () => '已记进勘误表，下次更新课文时改。',
  新课建议: async () => '已记进选题列表。',
};

for (const text of feedback) {
  const answer = await llm(`把下面这条读者反馈分到一个类别里，只回答类别名：${CATEGORIES.join('、')}。\n\n反馈：${text}`, {
    mock: mockClassify,
  });
  // 模型的回答要在类别列表里，否则按「其他」处理。分类的结果由代码校验，不直接信任。
  const category = CATEGORIES.find((c) => answer.includes(c)) ?? '其他';
  const reply = handlers[category] ? await handlers[category](text) : '需要人工看一下。';
  console.log(`反馈：${text}\n类别：${category}\n回复：${reply}\n`);
}
console.log(`一共调用了 ${calls} 次模型`);

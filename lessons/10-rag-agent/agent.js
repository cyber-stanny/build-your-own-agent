// 第 10 课：什么时候检索，该由谁决定？
// 从第 4 课的 agent 改出一个课程答疑 agent：工具换成第 9 课的检索，回答要标出引用了哪一块。
// 两种接法用同一个文件对比：默认把检索做成工具，由模型决定查不查、查什么；加 --pre 就由代码先检索，再把结果放进问题里。
import '../env.js'; // 读取仓库根目录的 .env，要放在最前面，剧本模式要靠它判断有没有 key
import readline from 'node:readline';
import { loadIndex, hybridSearch } from '../09-retrieval/retrieval.js';
import { mockChat } from './mock.js';

const BASE_URL = process.env.LLM_BASE_URL ?? 'https://api.deepseek.com';
const MODEL = process.env.LLM_MODEL ?? 'deepseek-flash';
const API_KEY = process.env.LLM_API_KEY;
const MAX_STEPS = 20; // 最多调用模型多少次，防止它停不下来
const CONTEXT_BUDGET = 20000; // messages 估算超过这么多 token，就裁掉最早的对话
const MAX_TOOL_RESULT = 4000; // 一个工具结果最多保留这么多字符
const TOP_K = 4; // 一次检索返回几块
const MODE = process.argv.includes('--pre') ? 'pre' : 'tool'; // pre：代码先检索；tool：模型自己用工具查

const SYSTEM_PROMPT = `你是这门 agent 课程的答疑助手，回答读者关于课程内容的问题。
只根据检索到的课文回答，回答要简短，先说结论。课文里找不到的，就说课文里没有讲，不要自己编。
引用课文时，在句子后面用方括号标出块的编号，例如 [04-context#12]，每个编号单独用一对方括号。
${
  MODE === 'tool'
    ? '回答之前，先用 search_docs 检索课文。一次没找到，可以换个说法或关键词再查。'
    : '每个问题前面都附上了检索到的课文。'
}`;

// 告诉模型有哪些工具可用。模型只能看到这份说明，看不到下面的实现。
const tools = [
  {
    type: 'function',
    function: {
      name: 'search_docs',
      description: '在这门课的课文里检索和问题相关的段落，返回最相关的几块，每块带编号和它所在的课、小节。',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: '要查什么，写成一个具体的问题或几个关键词' } },
        required: ['query'],
      },
    },
  },
];

// 启动时读入第 9 课建好的索引。还没有的话，这里会先建一次。
const index = await loadIndex();

// 把检索结果排成模型读得懂的样子：每块一个编号，后面是它在哪一课、哪一节，再后面是正文。
async function search(query) {
  const results = await hybridSearch(index, query, TOP_K);
  return results.map(({ chunk }) => `[${chunk.id}] ${chunk.title} > ${chunk.heading}\n${chunk.text}`).join('\n\n');
}

// 工具的实现。出错时不抛出，而是把错误信息当成结果交回给模型，让它自己想办法。
async function runTool(name, argsJson) {
  try {
    const args = JSON.parse(argsJson);
    if (name === 'search_docs') return await search(args.query);
    return `错误：没有叫 ${name} 的工具`;
  } catch (err) {
    return `错误：${err.message}`;
  }
}

// 找出一段文字里的引用编号。方括号里带 # 的都算，这样连 [04-context#忘事] 这种编得不像样的也能抓到；
// 一对方括号里写了好几个的，比如 [04-context#3, 04-context#4]，按逗号、顿号、空格拆开。
function citedIds(text) {
  return [...text.matchAll(/\[([^[\]]*#[^[\]]*)\]/g)]
    .flatMap(([, inside]) => inside.split(/[,，、\s]+/))
    .filter((id) => id.includes('#'));
}

// 检查引用：回答里标的每个编号，模型真的看到过吗？
// 检索结果在工具结果里（默认模式），或者在问题前面（--pre 模式）。编号不在这些地方的，多半是模型编的。
function checkCitations(messages) {
  const last = messages.at(-1);
  if (last.role !== 'assistant') return; // 打满 MAX_STEPS 停下的，没有最后的回答可查
  const retrieved = new Set(messages.filter((m) => m.role === 'tool' || m.role === 'user').flatMap((m) => citedIds(m.content)));
  const cited = [...new Set(citedIds(last.content ?? ''))];
  if (cited.length === 0) return console.log('\n[引用] 回答里没有标引用');
  for (const id of cited) console.log(`\n[引用] ${id} ${retrieved.has(id) ? '检索到过' : '没有检索到过，可能是编的'}`);
}

// 粗略估算 token 数。按 DeepSeek 文档的经验值：1 个中文字符约 0.6 token，1 个英文字符约 0.3 token。
function estimateTokens(messages) {
  const text = JSON.stringify(messages);
  const cjk = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return Math.round(cjk * 0.6 + (text.length - cjk) * 0.3);
}

// 工具结果太长就截断：保留开头和结尾，中间换成一句说明。
function truncate(text) {
  if (text.length <= MAX_TOOL_RESULT) return text;
  const half = MAX_TOOL_RESULT / 2;
  const omitted = text.length - MAX_TOOL_RESULT;
  return `${text.slice(0, half)}\n\n……中间省略了 ${omitted} 个字符……\n\n${text.slice(-half)}`;
}

// 超出预算就从最早的一轮开始裁。一轮 = 一条用户消息，加上它后面直到下一条用户消息之前的所有消息。
// 按整轮裁，才不会把 tool_calls 和它对应的工具结果拆开。
function trimHistory(messages) {
  while (estimateTokens(messages) > CONTEXT_BUDGET) {
    const start = messages.findIndex((m) => m.role === 'user');
    const end = messages.findIndex((m, i) => i > start && m.role === 'user');
    if (end === -1) return; // 只剩正在进行的这一轮，不能再裁了
    messages.splice(start, end - start);
    console.log(`\n[上下文] 超出预算，裁掉了最早的一轮对话（${end - start} 条消息）`);
  }
}

// 把整段对话和工具说明发给模型，拿回它的下一条消息。
async function chat(messages) {
  if (!API_KEY) return mockChat(messages);
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages, tools: MODE === 'tool' ? tools : undefined }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const data = await res.json();
  console.log(`[上下文] 模型实际收到 ${data.usage.prompt_tokens} token`);
  return data.choices[0].message;
}

// agent 循环：调用模型 → 执行它要的工具 → 把结果交回去 → 再调用模型。
async function runAgent(messages) {
  for (let step = 1; step <= MAX_STEPS; step++) {
    trimHistory(messages);
    console.log(`\n[上下文] 估算 ${estimateTokens(messages)} token`);
    const reply = await chat(messages);
    messages.push(reply);
    if (reply.content) console.log(`\n模型：${reply.content}`);

    // 模型不再要工具，说明它认为做完了。
    if (!reply.tool_calls) return;

    for (const call of reply.tool_calls) {
      console.log(`\n[工具] ${call.function.name} ${call.function.arguments.slice(0, 80)}`);
      const result = truncate(await runTool(call.function.name, call.function.arguments));
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  console.log(`\n[停止] 已经调用了 ${MAX_STEPS} 次模型，强制停下。`);
}

// 从终端读一行输入。输入结束（Ctrl+D）时返回 null。
// 传了 output，readline 才会自己处理退格这些编辑键，中文才能一个字一个字地删。
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.on('SIGINT', () => process.exit(130)); // 这样一来 Ctrl+C 也归 readline 管了，要自己退出
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt) {
  rl.setPrompt(prompt);
  rl.prompt();
  const { value, done } = await lines.next();
  return done ? null : value;
}

const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
console.log(`[模式] ${MODE === 'tool' ? '检索是一个工具，由模型决定什么时候查' : '代码先检索，再把结果放进问题里'}`);

while (true) {
  const input = await ask('\n你：');
  if (input === null) break;
  if (input === '/messages') {
    console.log(JSON.stringify(messages, null, 2));
    continue;
  }

  // pre 模式：不管问的是什么，代码都先拿你的原话去检索，把结果放在问题前面。
  const content = MODE === 'pre' ? `下面是从课文里检索到的内容：\n\n${await search(input)}\n\n问题：${input}` : input;
  messages.push({ role: 'user', content });
  await runAgent(messages);
  checkCitations(messages);
}
rl.close();

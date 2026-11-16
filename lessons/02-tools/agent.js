// 第 2 课：模型怎么用工具？
// 在第 1 课的 chatbot 上加一个 read_file 工具：模型提出请求，代码去执行，再把结果交回给模型。
import '../env.js'; // 读取仓库根目录的 .env，要放在最前面，剧本模式要靠它判断有没有 key
import fs from 'node:fs';
import readline from 'node:readline';
import { mockChat } from './mock.js';

const BASE_URL = process.env.LLM_BASE_URL ?? 'https://api.deepseek.com';
const MODEL = process.env.LLM_MODEL ?? 'deepseek-flash';
const API_KEY = process.env.LLM_API_KEY;

// 告诉模型有哪些工具可用。模型只能看到这份说明，看不到下面的实现。
const tools = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取一个文本文件的全部内容。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对于当前目录的文件路径，例如 src/cart.js' },
        },
        required: ['path'],
      },
    },
  },
];

// 工具的实现：真正去读文件的是这里，不是模型。
function runTool(name, args) {
  if (name === 'read_file') return fs.readFileSync(args.path, 'utf8');
}

// 把整段对话和工具说明发给模型，拿回它的下一条消息。
async function chat(messages) {
  if (!API_KEY) return mockChat(messages);
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages, tools }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message;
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

const messages = [{ role: 'system', content: '你是一个简洁的助手，用中文回答。需要看文件内容时，用 read_file 工具读取。' }];

while (true) {
  const input = await ask('\n你：');
  if (input === null) break;
  if (input === '/messages') {
    console.log(JSON.stringify(messages, null, 2));
    continue;
  }

  messages.push({ role: 'user', content: input });
  let reply = await chat(messages);
  messages.push(reply);

  // 模型想用工具：执行它，把结果交回去，再问一次模型。
  if (reply.tool_calls) {
    for (const call of reply.tool_calls) {
      console.log(`\n[工具] ${call.function.name} ${call.function.arguments}`);
      const result = runTool(call.function.name, JSON.parse(call.function.arguments));
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
    reply = await chat(messages);
    messages.push(reply);
  }
  console.log(`\n模型：${reply.content}`);
}
rl.close();

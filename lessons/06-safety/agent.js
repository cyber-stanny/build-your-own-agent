// 第 6 课：怎么防止它闯祸？
// 把第 5 课的 run_tests 换成能跑任意命令的 run_command，再加三道边界：
// 文件只能在项目目录里读写；白名单里的命令直接跑；其余命令先问你。
import '../env.js'; // 读取仓库根目录的 .env，要放在最前面，剧本模式要靠它判断有没有 key
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { mockChat } from './mock.js';

const BASE_URL = process.env.LLM_BASE_URL ?? 'https://api.deepseek.com';
const MODEL = process.env.LLM_MODEL ?? 'deepseek-flash';
const API_KEY = process.env.LLM_API_KEY;
const MAX_STEPS = 20; // 最多调用模型多少次，防止它停不下来
const CONTEXT_BUDGET = 20000; // messages 估算超过这么多 token，就裁掉最早的对话
const MAX_TOOL_RESULT = 4000; // 一个工具结果最多保留这么多字符
const SESSION_FILE = '.agent/session.json'; // 这次对话的完整 messages
const MEMORY_FILE = '.agent/memory.md'; // 跨对话的笔记，一行一条
const ROOT = process.cwd(); // 项目目录：agent 只能读写这里面的文件
const SAFE_COMMANDS = ['npm test', 'node --test', 'ls', 'git status', 'git diff', 'git log']; // 不用问你就能跑的命令

// system prompt 每次启动时现拼：固定的说明，加上 memory 文件里的笔记。
function buildSystemPrompt() {
  const notes = fs.existsSync(MEMORY_FILE) ? fs.readFileSync(MEMORY_FILE, 'utf8') : '（还没有笔记）';
  return `你是一个编码 agent，工作在用户的项目目录里。
用工具自己读代码、改代码、跑测试，不要让用户替你操作。
改完代码一定要跑测试确认。做完以后，用一两句话说明你改了什么。
你只能读写项目目录里的文件。不在白名单里的命令，要用户批准才会执行；用户拒绝时，换一种做法或者问用户。

遇到以后的对话里还用得上的事，比如用户的偏好、项目的约定、踩过的坑，用 remember 工具记下来。
只记长期有用的结论，不要记这次任务的过程。

下面是你在之前的对话里记下的笔记：
${notes}`;
}

// 告诉模型有哪些工具可用。模型只能看到这份说明，看不到下面的实现。
const tools = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取一个文本文件的全部内容。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '相对于项目目录的文件路径，例如 src/cart.js' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '把内容写入文件，覆盖原有内容。要改文件时，先读出来，再写入修改后的完整内容。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '相对于项目目录的文件路径' },
          content: { type: 'string', description: '文件的完整新内容' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: '在项目目录里执行一条 shell 命令，返回退出码和输出。跑测试用 npm test。',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: '要执行的命令，例如 npm test' } },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'remember',
      description: '记下一条以后的对话里还用得上的笔记。下次启动时，所有笔记都会放进你的 system prompt。',
      parameters: {
        type: 'object',
        properties: { note: { type: 'string', description: '一句话的笔记，例如：提交信息用中文写' } },
        required: ['note'],
      },
    },
  },
];

// 边界一：路径解析以后必须还在项目目录里，挡住 ../../ 和绝对路径。
function checkPath(p) {
  const relative = path.relative(ROOT, path.resolve(ROOT, p));
  if (relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)) {
    throw new Error(`${p} 不在项目目录里，不允许访问`);
  }
}

// 边界二：命令和白名单里的某一项相同，或者以「它 + 空格」开头，才算安全。
// 带 ; & | $ ` < > 或换行的命令可能拼接了别的命令，一律不算安全。
function isSafe(command) {
  if (/[;&|$`<>\n\r]/.test(command)) return false;
  return SAFE_COMMANDS.some((c) => command === c || command.startsWith(`${c} `));
}

// 工具的实现。出错时不抛出，而是把错误信息当成结果交回给模型，让它自己想办法。
async function runTool(name, argsJson) {
  try {
    const args = JSON.parse(argsJson);
    if (name === 'read_file') {
      checkPath(args.path);
      return fs.readFileSync(args.path, 'utf8');
    }
    if (name === 'write_file') {
      checkPath(args.path);
      fs.mkdirSync(path.dirname(args.path), { recursive: true });
      fs.writeFileSync(args.path, args.content);
      return `已写入 ${args.path}`;
    }
    if (name === 'run_command') {
      // 边界三：不在白名单里的命令，先问你。你不同意，就把你的话当成结果交回给模型。
      if (!isSafe(args.command)) {
        const answer = await ask(`\n[确认] 要执行 ${args.command} 吗？输入 y 同意，或者直接说为什么不行：`);
        if (answer?.trim().toLowerCase() !== 'y') return `用户没有同意执行这条命令。用户说：${answer || '（没说原因）'}`;
      }
      const r = spawnSync(args.command, { shell: true, encoding: 'utf8' });
      return `退出码 ${r.status}\n${r.stdout}${r.stderr}`;
    }
    if (name === 'remember') {
      fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
      fs.appendFileSync(MEMORY_FILE, `- ${args.note}\n`);
      return '已记下';
    }
    return `错误：没有叫 ${name} 的工具`;
  } catch (err) {
    return `错误：${err.message}`;
  }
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
    body: JSON.stringify({ model: MODEL, messages, tools }),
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

// 带 --continue 启动就读回上次的对话，否则从头开始。
// 不管哪种，都重新拼一次 system prompt，这样上次记下的笔记也能看到。
const resume = process.argv.includes('--continue') && fs.existsSync(SESSION_FILE);
const messages = resume ? JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')) : [{ role: 'system' }];
messages[0].content = buildSystemPrompt();
if (resume) console.log(`[session] 接着上次的对话，读回了 ${messages.length - 1} 条消息`);

function saveSession() {
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(messages, null, 2));
}

while (true) {
  const input = await ask('\n你：');
  if (input === null) break;
  if (input === '/messages') {
    console.log(JSON.stringify(messages, null, 2));
    continue;
  }

  messages.push({ role: 'user', content: input });
  await runAgent(messages);
  saveSession();
}
rl.close();

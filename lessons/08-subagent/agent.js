// 第 8 课：一个 agent 不够用怎么办？
// 在第 7 课的 agent 上加一个 task 工具：把一项调查交给 sub-agent。
// sub-agent 就是同一个 runAgent 循环，只是换了一份全新的 messages 和更少的工具，做完只把结论交回来。
import '../env.js'; // 读取仓库根目录的 .env，要放在最前面，剧本模式要靠它判断有没有 key
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { mockChat } from './mock.js';

const BASE_URL = process.env.LLM_BASE_URL ?? 'https://api.deepseek.com';
const MODEL = process.env.LLM_MODEL ?? 'deepseek-flash';
const API_KEY = process.env.LLM_API_KEY;
const MAX_STEPS = 40; // 最多调用模型多少次，防止它停不下来。任务变长了，从 20 调到 40
const CONTEXT_BUDGET = 20000; // messages 估算超过这么多 token，就裁掉最早的对话
const MAX_TOOL_RESULT = 4000; // 一个工具结果最多保留这么多字符
const SESSION_FILE = '.agent/session.json'; // 这次对话的完整 messages
const MEMORY_FILE = '.agent/memory.md'; // 跨对话的笔记，一行一条
const ROOT = process.cwd(); // 项目目录：agent 只能读写这里面的文件
const SAFE_COMMANDS = ['npm test', 'node --test', 'ls', 'git status', 'git diff', 'git log']; // 不用问你就能跑的命令
const CHECK_COMMAND = 'npm test'; // 它说做完了的时候，代码用这条命令检查
const MAX_CHECKS = 3; // 一次任务里最多打回几次，还不行就停下来交给你
const CHECK_PREFIX = '[自动检查]'; // 代码打回时发的消息以它开头，和你说的话区分开

// system prompt 每次启动时现拼：固定的说明，加上 memory 文件里的笔记。
function buildSystemPrompt() {
  const notes = fs.existsSync(MEMORY_FILE) ? fs.readFileSync(MEMORY_FILE, 'utf8') : '（还没有笔记）';
  return `你是一个编码 agent，工作在用户的项目目录里。
用工具自己读代码、改代码、跑测试，不要让用户替你操作。
改完代码一定要跑测试确认。做完以后，用一两句话说明你改了什么。
任务需要好几步时，先用 update_todos 列出计划，再动手。每开始一项、做完一项，都更新一次。
只有确认做完了（比如相关的测试通过了），才能把那一项标成 done。
以「${CHECK_PREFIX}」开头的消息是程序自动发的检查结果，不是用户说的话。
要读很多文件才能回答的调查，可以用 task 工具交给 sub-agent，你只拿结论，自己的上下文就不会被细节塞满。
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
      description: `在项目目录里执行一条 shell 命令，返回退出码和输出。跑测试用 npm test。
以这些开头的命令直接执行：${SAFE_COMMANDS.join('、')}。其他命令，以及带管道、重定向、&&、; 的命令，都要用户批准，所以尽量写简单的命令。`,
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
  {
    type: 'function',
    function: {
      name: 'update_todos',
      description: '写下或更新这次任务的计划。每次都传完整的列表，新列表会整个替换旧的。',
      parameters: {
        type: 'object',
        properties: {
          todos: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                content: { type: 'string', description: '这一项要做什么，一句话' },
                status: { type: 'string', enum: ['pending', 'in_progress', 'done'], description: '没开始、正在做、做完了' },
              },
              required: ['content', 'status'],
            },
          },
        },
        required: ['todos'],
      },
    },
  },
];

// sub-agent 的 system prompt。它看不到主 agent 的对话，也没有 memory 里的笔记。
const SUB_SYSTEM_PROMPT = `你是一个 sub-agent，替主 agent 完成一项调查，工作在用户的项目目录里。
你只能读文件、跑命令，不能改文件。
你看不到主 agent 和用户之前的对话，需要的信息都在任务说明里。
查完以后，只交回主 agent 需要的结论，写得简短、具体，不要复述你查找的过程。`;

// task 工具只给主 agent。sub-agent 只有读文件和跑命令两个工具，不能再派 sub-agent。
const TASK_TOOL = {
  type: 'function',
  function: {
    name: 'task',
    description: `把一项调查交给 sub-agent。sub-agent 从一份全新的对话开始，看不到你和用户之前说的话；
它只能读文件、跑命令，不能改文件；做完以后只把结论交回给你。
适合要读很多文件、但你只需要结论的调查。`,
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: '交给 sub-agent 的完整任务说明：要查什么、查到什么程度、结论用什么格式交回。它只看得到这段话。',
        },
      },
      required: ['prompt'],
    },
  },
};
const MAIN_TOOLS = [...tools, TASK_TOOL];
const SUB_TOOLS = tools.filter((t) => ['read_file', 'run_command'].includes(t.function.name));

// 这次任务用了多少 token，主 agent 和 sub-agent 分开记。
const spent = { main: 0, sub: 0 };

// 这次任务的计划。存在 messages 之外，第 4 课裁剪对话时不会丢。你每说一句话，就清空一次。
let todos = [];

function formatTodos() {
  const mark = { pending: '[ ]', in_progress: '[>]', done: '[x]' };
  return todos.map((t) => `${mark[t.status]} ${t.content}`).join('\n');
}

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
async function runTool(name, argsJson, who = 'main') {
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
        const answer = await ask(`\n${tag(who)}[确认] 要执行 ${args.command} 吗？输入 y 同意，或者直接说为什么不行：`);
        if (answer?.trim().toLowerCase() !== 'y') return `用户没有同意执行这条命令。用户说：${answer || '（没说原因）'}`;
      }
      const r = spawnSync(args.command, { shell: true, encoding: 'utf8' });
      return `退出码 ${r.status}\n${r.stdout}${r.stderr}`;
    }
    if (name === 'update_todos') {
      todos = args.todos;
      console.log(`\n[计划]\n${formatTodos()}`);
      return `计划已更新：\n${formatTodos()}`;
    }
    if (name === 'task') {
      console.log(`\n[sub-agent] 开始，任务说明 ${args.prompt.length} 个字符`);
      const subMessages = [
        { role: 'system', content: SUB_SYSTEM_PROMPT },
        { role: 'user', content: args.prompt },
      ];
      const result = await runAgent(subMessages, { tools: SUB_TOOLS, who: 'sub' });
      console.log(
        `\n[sub-agent] 结束。它的对话有 ${subMessages.length} 条消息，估算 ${estimateTokens(subMessages)} token；` +
          `交回给主 agent 的只有 ${result?.length ?? 0} 个字符`,
      );
      return result ?? 'sub-agent 没做完就停下了，没有结论。';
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

// 一轮从你说的一句话开始。代码自动发的检查消息虽然也是 user，但不算新的一轮。
function startsRound(m) {
  return m.role === 'user' && !m.content.startsWith(CHECK_PREFIX);
}

// 超出预算就从最早的一轮开始裁。一轮 = 你说的一句话，加上它后面直到你说下一句之前的所有消息。
// 按整轮裁，才不会把 tool_calls 和它对应的工具结果拆开。
function trimHistory(messages) {
  while (estimateTokens(messages) > CONTEXT_BUDGET) {
    const start = messages.findIndex(startsRound);
    const end = messages.findIndex((m, i) => i > start && startsRound(m));
    if (end === -1) return; // 只剩正在进行的这一轮，不能再裁了
    messages.splice(start, end - start);
    console.log(`\n[上下文] 超出预算，裁掉了最早的一轮对话（${end - start} 条消息）`);
  }
}

// 把整段对话和工具说明发给模型，拿回它的下一条消息。who 是 main 或 sub，用来分开记账和打印。
async function chat(messages, toolset, who) {
  if (!API_KEY) return mockChat(messages);
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages, tools: toolset }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const data = await res.json();
  spent[who] += data.usage.total_tokens;
  console.log(`${tag(who)}[上下文] 模型实际收到 ${data.usage.prompt_tokens} token`);
  return data.choices[0].message;
}

// sub-agent 打印的每一行前面加上 [sub-agent]，和主 agent 区分开。
function tag(who) {
  return who === 'sub' ? '[sub-agent] ' : '';
}

// 模型说做完了的时候，代码检查一遍。有问题就返回要告诉它的话，没问题返回 null。
function checkDone(changedFiles) {
  const problems = [];
  const unfinished = todos.filter((t) => t.status !== 'done');
  if (unfinished.length > 0) {
    problems.push(`计划里还有没做完的项：\n${unfinished.map((t) => `- ${t.content}`).join('\n')}`);
  }
  // 只在这次改过文件时跑测试。只是回答问题的话，不用测试来检查。
  if (changedFiles) {
    const r = spawnSync(CHECK_COMMAND, { shell: true, encoding: 'utf8' });
    if (r.status !== 0) problems.push(`${CHECK_COMMAND} 没有通过：\n${truncate(r.stdout + r.stderr)}`);
  }
  return problems.length > 0 ? problems.join('\n\n') : null;
}

// agent 循环：调用模型 → 执行它要的工具 → 把结果交回去 → 再调用模型。
// 主 agent 和 sub-agent 用的是同一个循环，区别只在传进来的 messages 和工具。
// 返回模型最后说的话，sub-agent 的结论就是这么交回去的。
async function runAgent(messages, { tools: toolset = MAIN_TOOLS, who = 'main' } = {}) {
  let changedFiles = false;
  let checks = 0;
  for (let step = 1; step <= MAX_STEPS; step++) {
    trimHistory(messages);
    console.log(`\n${tag(who)}[上下文] 估算 ${estimateTokens(messages)} token`);
    const reply = await chat(messages, toolset, who);
    messages.push(reply);
    if (reply.content) console.log(`\n${tag(who)}模型：${reply.content}`);

    // 模型不再要工具，说明它认为做完了。主 agent 先检查，没问题才真的停下；sub-agent 不检查。
    if (!reply.tool_calls) {
      const problem = who === 'main' ? checkDone(changedFiles) : null;
      if (!problem) return reply.content;
      if (++checks > MAX_CHECKS) {
        console.log(`\n[检查] 已经打回了 ${MAX_CHECKS} 次，还是没通过，停下来交给你。\n${problem}`);
        return reply.content;
      }
      const preview = problem.split('\n');
      console.log(`\n[检查] 还没做完，打回去：\n${preview.slice(0, 6).join('\n')}${preview.length > 6 ? '\n……' : ''}`);
      messages.push({ role: 'user', content: `${CHECK_PREFIX} 你说做完了，但检查没通过：\n\n${problem}\n\n请继续，直到检查通过。如果做不到，说明原因。` });
      continue;
    }

    for (const call of reply.tool_calls) {
      const name = call.function.name;
      console.log(`\n${tag(who)}[工具] ${name} ${call.function.arguments.slice(0, 80)}`);
      // 模型只能用这次给它的工具。sub-agent 就算请求 write_file，这里也会拦下。
      const allowed = toolset.some((t) => t.function.name === name);
      const result = allowed ? truncate(await runTool(name, call.function.arguments, who)) : `错误：你没有 ${name} 这个工具`;
      // 写成功了才算改过文件。写到项目外面被拦下的，文件并没有变。
      if (name === 'write_file' && result.startsWith('已写入')) changedFiles = true;
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  console.log(`\n${tag(who)}[停止] 已经调用了 ${MAX_STEPS} 次模型，强制停下。`);
  return null;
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
  todos = []; // 计划只管这一次任务。不清空的话，上次没做完的计划会让下一个问题也被检查打回
  spent.main = spent.sub = 0;
  await runAgent(messages);
  saveSession();
  if (API_KEY) console.log(`\n[用量] 这次任务一共用了 ${spent.main + spent.sub} token，其中 sub-agent 用了 ${spent.sub}`);
}
rl.close();

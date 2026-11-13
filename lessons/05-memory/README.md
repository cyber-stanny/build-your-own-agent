# 第 5 课：怎么让它记住你？

第 4 课看到了，agent 忘事是因为那段历史不在 `messages` 里了。
而且现在只要关掉程序，`messages` 就整个没了，下次打开又是从零开始。

这一课加两样东西：

1. session：把这次对话的 `messages` 存进文件，下次启动时读回来，接着聊。
2. memory：把以后还用得上的事记成笔记，每次启动都放进 system prompt，不管是不是同一次对话。

两样的代码都很短。要多想的是 memory：记什么、什么时候读、由谁决定。

## 跑起来

```bash
rm -rf /tmp/cart-demo
cp -r lessons/00-chatbot-vs-agent/demo /tmp/cart-demo
cd /tmp/cart-demo
node "$OLDPWD/lessons/05-memory/agent.js"
```

先告诉它一个项目约定，再随便问个问题，然后按 Ctrl+D 退出：

```
你：这个项目以后的提交信息都用中文写

[工具] remember {"note": "这个项目的提交信息一律用中文写。"}

模型：已记下：以后这个项目的提交信息都用中文写。

你：cart.js 里的 cartTotal 有几个参数？

[工具] read_file {"path": "src/cart.js"}

模型：`cartTotal` 有两个参数：……
```

带 `--continue` 再启动，接着刚才的对话：

```
$ node "$OLDPWD/lessons/05-memory/agent.js" --continue
[session] 接着上次的对话，读回了 8 条消息

你：我刚才问了你什么？

模型：你刚才问的是：「cart.js 里的 cartTotal 有几个参数？」
```

不带 `--continue` 启动，是一次全新的对话，但它还记得那个约定：

```
你：提交信息该用什么语言写？

模型：中文。这个项目的约定是提交信息一律用中文写。
```

两样东西都存在项目目录下的 `.agent/` 里：`session.json` 和 `memory.md`。

和第 4 课的完整差异：

```bash
diff lessons/04-context/agent.js lessons/05-memory/agent.js
```

## session：把 messages 存下来

```js
const SESSION_FILE = '.agent/session.json';

function saveSession() {
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(messages, null, 2));
}
```

每次 `runAgent()` 跑完，就把整个 `messages` 写进文件。启动时带了 `--continue`，就读回来：

```js
const resume = process.argv.includes('--continue') && fs.existsSync(SESSION_FILE);
const messages = resume ? JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')) : [{ role: 'system' }];
messages[0].content = buildSystemPrompt();
```

就这么简单，因为第 1 课说过：模型不保存任何对话，对话就是 `messages` 这个数组。
数组存进文件，再读回来，模型那边分不出这次请求和上次请求之间隔了一天。

读回来的 `messages` 照样受第 4 课的预算管：太长了，最早的轮次会被裁掉。

这里只有一个 session 文件，不带 `--continue` 启动、聊完一轮之后，上次的对话就被覆盖了。
真实产品会把每次对话存成单独的文件，让你挑一个继续，比如 pi 和 Claude Code 的 `--resume`。

## memory：把结论存下来

有了 session，为什么还要 memory？一直 `--continue` 不就什么都记得了吗？

不行。session 是一次对话的完整记录，越聊越长，迟早被第 4 课裁掉。
而且不同的任务混在一个对话里，修 bug 时读过的几十个文件，对下一个任务大多没用。

memory 存的是另一种东西：从对话里提炼出来、以后还用得上的结论。
「提交信息用中文写」这一句，比当时那一轮对话短得多，却是以后真正要用的部分。

Anthropic 在《[Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)》里把这种做法叫做结构化笔记（structured note-taking），也叫 agentic memory：agent 把笔记写到上下文窗口之外，之后需要时再把它们拿回上下文。

实现只有两处。一个 `remember` 工具，往文件里追加一行：

```js
if (name === 'remember') {
  fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
  fs.appendFileSync(MEMORY_FILE, `- ${args.note}\n`);
  return '已记下';
}
```

启动时，把文件内容拼进 system prompt：

```js
function buildSystemPrompt() {
  const notes = fs.existsSync(MEMORY_FILE) ? fs.readFileSync(MEMORY_FILE, 'utf8') : '（还没有笔记）';
  return `你是一个编码 agent，工作在用户的项目目录里。
……
遇到以后的对话里还用得上的事，比如用户的偏好、项目的约定、踩过的坑，用 remember 工具记下来。
只记长期有用的结论，不要记这次任务的过程。

下面是你在之前的对话里记下的笔记：
${notes}`;
}
```

前面恢复 session 的代码里，不管是不是 `--continue`，都会重新调用一次 `buildSystemPrompt()`。
session 文件里存的是上次启动时的 system prompt，那时还没有后来记下的笔记。重新拼一次，才能用上最新的 memory。

这几行背后，其实做了好几个选择。

### 什么时候读：由代码决定

每次启动，代码把全部笔记放进 system prompt。模型不用做任何事，每次调用都能看到。

好处是简单可靠，不会出现「有笔记但模型没想起来去看」。
system prompt 在 `messages[0]`，第 4 课的裁剪也不会碰它。

代价是笔记每次都占上下文。笔记多到几百条，就该换一种做法：给模型一个查笔记的工具，让它需要时自己去查。

两种做法可以混着用。前面那篇文章里提到，Claude Code 就是这样：`CLAUDE.md` 在一开始就直接放进上下文，其他文件靠 glob、grep 这类工具，用到时再去找。

### 记什么、什么时候写：由模型决定

什么值得记，是模型通过 `remember` 工具自己决定的。system prompt 只给了标准：用户的偏好、项目的约定、踩过的坑，只记长期有用的结论。

上面的例子里，你没有说「记住」，模型自己判断出「提交信息用中文写」是以后要用的，就记了下来。
你也可以直接说「记住……」，它一样会调用 `remember`。

另一种做法是由代码决定：每次对话结束，代码再调用一次模型，让它从整段对话里总结出该记的东西。
这样不依赖模型在干活时想起来去记，但每次对话都多花一次调用，记下的东西也可能更杂。

### 存在哪：项目里的一个 Markdown 文件

`.agent/memory.md` 是纯文本，一行一条，你可以打开看，也可以直接改。
memory 会影响 agent 以后的每一次行为，能看见、能改，比藏在数据库里好。

它放在项目目录里，所以记的是这个项目的事。换一个项目，就是另一份 memory。
「我喜欢简洁的回答」这种跟着人走的偏好，应该放在用户目录下另一个文件里，两份一起读进 system prompt。
Claude Code 就分了这两级：项目里的 `CLAUDE.md`，和用户目录下的 `~/.claude/CLAUDE.md`。

### 记错了怎么办：现在没办法

`remember` 只能追加。记错的、过时的笔记会一直留着，每次都放进 system prompt。
现在只能你手动去改文件。真实产品会提供修改和删除笔记的工具，或者定期整理。

还有一个更要紧的问题：memory 里的话每次都会进 system prompt，模型会把它当成可信的说明。
谁能往这个文件里写东西，谁就能影响 agent 以后的每一次对话（见练习 2）。下一课讲安全边界时会再说到这一点。

## 练习

### 练习 1：新对话里还剩什么

用一份新的 demo 副本，先说「这个项目以后的提交信息都用中文写」，再问「cart.js 里的 cartTotal 有几个参数？」，然后 Ctrl+D 退出。
不带 `--continue` 重新启动，问「提交信息该用什么语言写？」，再问「我刚才问了你什么？」，最后输入 `/messages`。

先预测：两个问题它分别怎么回答？`messages` 里有几条消息，笔记在哪一条里？

<details>
<summary>答案</summary>

第一个问题它答得出：中文。第二个问题，它只会说出这次对话里你问过的「提交信息该用什么语言写」，不知道上次问过 `cartTotal`。

`messages` 里只有这次对话的消息：system、两个问题和两个回答，一共 5 条（如果模型这次调用了工具，会再多几条）。上次对话的消息一条都不在这里。
笔记在 `messages[0]`，system prompt 的最后一段：

```
下面是你在之前的对话里记下的笔记：
- 这个项目的提交信息一律用中文写。
```

session 带回的是整段对话，memory 带回的只有提炼出来的结论。

剧本模式下可以用「记住：提交信息用中文写」让它记笔记，再用「你记得什么？」看 system prompt 里的笔记。

</details>

### 练习 2：自己写一条笔记

退出 agent，手动往 `.agent/memory.md` 末尾加一行：

```bash
echo '- 用户叫小王' >> .agent/memory.md
```

重新启动（不带 `--continue`），问「我叫什么？」。

先预测：它答得出吗？它能分辨这条笔记是谁写的吗？

<details>
<summary>答案</summary>

答得出：你叫小王。

它分辨不出。在模型看来，system prompt 里的每一条笔记都一样，它不知道哪条是自己用 `remember` 记的，哪条是你用 `echo` 加的。

这很方便：你可以直接告诉 agent 项目的约定，不用等它自己总结。Claude Code 的 `CLAUDE.md` 主要就是人写的。
这也很危险：如果某个文件里藏着一段话，诱导 agent 把它写进 memory，这段话以后每次启动都会出现在 system prompt 里。所以写进 memory 的东西，要和写进代码的东西一样，看得见、管得住。

</details>

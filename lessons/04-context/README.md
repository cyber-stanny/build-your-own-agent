# 第 4 课：它为什么会忘事，又为什么会撑爆？

第 1 课说过：模型不记得任何事，每次调用都要把整个 `messages` 从头发一遍。
第 3 课的 agent 每读一个文件、每跑一次测试，`messages` 就多一大段。

这样下去有两个问题：

1. 撑爆：`messages` 超过模型一次能接收的上限，请求直接报错。没到上限之前，也已经在多花钱、干扰模型了。
2. 忘事：为了不撑爆，你得删掉一部分历史。删掉的东西，模型就不知道了。

这一课给 agent 加上下文管理：估算 token，截断太长的工具结果，按完整的轮次裁掉旧对话。

## 跑起来

和第 3 课一样，在 demo 的副本里运行：

```bash
rm -rf /tmp/cart-demo
cp -r lessons/00-chatbot-vs-agent/demo /tmp/cart-demo
cd /tmp/cart-demo
node "$OLDPWD/lessons/04-context/agent.js"
```

现在每次调用模型前后，各多打印一行：

```
[上下文] 估算 75 token
[上下文] 模型实际收到 523 token
```

第一行是发请求前代码自己估算的，第二行是模型返回的真实数字。剧本模式不调用模型，只有第一行。

和第 3 课的完整差异：

```bash
diff lessons/03-loop/agent.js lessons/04-context/agent.js
```

## token 和上下文窗口

模型不按字数计算长度，而是按 token。
token 是模型切分文本的单位，一个词、一个数字、一个标点都可能是一个 token。
DeepSeek 的[文档](https://api-docs.deepseek.com/zh-cn/quick_start/token_usage)给了一个经验值：1 个中文字符约 0.6 个 token，1 个英文字符约 0.3 个 token。

模型一次能接收的 token 有上限，叫上下文窗口（context window）。
`messages`、`tools` 的说明、模型要生成的回答，都要装进这个窗口。
写这一课时，`deepseek-flash` 的上下文窗口是 1M token（[模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)），很多模型只有 128K 甚至更小。

1M 听起来很大，但没到上限之前就有两个代价：

1. 钱。按 token 计费，agent 循环里每调用一次模型，都要为整段历史付一次钱。第 3 课修一个 bug 要调用好几次模型，前面读过的文件每一次都要重新计费。
2. 注意力。Anthropic 在《[Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)》里提到 context rot：上下文里的 token 越多，模型准确回忆其中信息的能力越差，所有模型都有这个现象。
   所以文章说，上下文要当成有限的资源：放进去的东西越多，每多一点带来的好处越少。

所以就算窗口很大，也值得只放有用的东西进去。

## 估算 token

```js
function estimateTokens(messages) {
  const text = JSON.stringify(messages);
  const cjk = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  return Math.round(cjk * 0.6 + (text.length - cjk) * 0.3);
}
```

把 `messages` 转成字符串，数中文字符和其他字符，按经验值折算。
准确的数字只有模型那边知道，它会在返回结果的 `usage.prompt_tokens` 里告诉你。代码把两个数字都打印出来：

```
[上下文] 估算 75 token
[上下文] 模型实际收到 523 token

[工具] read_file {"path": "server.log"}

[上下文] 估算 1891 token
[上下文] 模型实际收到 2451 token
```

第一次差得很多：估算 75，实际 523。
多出来的主要是 `tools`。三个工具的说明每次都会发过去，可估算只算了 `messages`。
后面的差距一直在几百个 token 上下，主要是不变的 `tools` 说明，还有接口给每条消息加的格式标记。

这个估算很粗，但够用：它的作用是在发请求之前判断「是不是快超了」，不需要精确。
要精确，可以用模型厂商提供的 tokenizer 离线计算，或者直接用上一次返回的 `usage`。

## 截断太长的工具结果

`messages` 变大，大头一般是工具结果。一个日志文件、一次测试输出，可能就有几万个字符。

```js
const MAX_TOOL_RESULT = 4000; // 一个工具结果最多保留这么多字符

function truncate(text) {
  if (text.length <= MAX_TOOL_RESULT) return text;
  const half = MAX_TOOL_RESULT / 2;
  const omitted = text.length - MAX_TOOL_RESULT;
  return `${text.slice(0, half)}\n\n……中间省略了 ${omitted} 个字符……\n\n${text.slice(-half)}`;
}
```

超过 4000 个字符，只留开头和结尾各 2000 个，中间换成一句说明。
保留两头，是因为开头常有文件头、命令的前几行输出，结尾常有报错和汇总。

截断就会丢信息。说明里写清楚省略了多少，模型才知道自己没看全，不会把没看到的部分当成不存在。

在 demo 副本里造一个 2000 行的日志，第 1000 行是一条 ERROR：

```bash
node -e 'for (let i = 1; i <= 2000; i++) console.log(`${i} ${i === 1000 ? "ERROR 数据库连接超时" : "INFO 请求处理完成"}`)' > server.log
```

再问它里面有没有 ERROR：

```
你：看一下 server.log，里面有没有 ERROR？

[工具] read_file {"path": "server.log"}

模型：我读了 `server.log`，但要先说清楚一个重要限制：**这次读取的内容被截断了。**

- 我实际看到的是文件开头部分（第 1–132 行左右）和结尾部分（约第 1884–2000 行），中间有 **28,895 个字符被省略**了。
- 在我能看到的这些行里，全部都是 `INFO 请求处理完成`，**没有 ERROR**。
- 但中间那段我没有看到，所以**无法确认整份日志里到底有没有 ERROR**
```

它没看到第 1000 行，但知道自己没看全。

光截断是不够的，工具还得给模型办法去看被截掉的部分。
Anthropic 在《[Writing effective tools for AI agents](https://www.anthropic.com/engineering/writing-tools-for-agents)》里建议，可能返回大量内容的工具，要配上分页、按范围读取、过滤或截断，并给合理的默认值。Claude Code 默认把一次工具结果限制在 25,000 token 以内。
我们的 `read_file` 只能整个读，所以模型只能建议你自己去 `grep`。给 `read_file` 加上起止行号，或者加一个搜索工具，它就能自己去找。

## 按完整的轮次裁掉旧对话

截断只能控制单个工具结果的大小。对话聊得够久，`messages` 还是会一直变大。
超出预算时，就得删掉一部分历史。最简单的做法是从最早的开始删：

```js
const CONTEXT_BUDGET = 20000; // messages 估算超过这么多 token，就裁掉最早的对话

function trimHistory(messages) {
  while (estimateTokens(messages) > CONTEXT_BUDGET) {
    const start = messages.findIndex((m) => m.role === 'user');
    const end = messages.findIndex((m, i) => i > start && m.role === 'user');
    if (end === -1) return; // 只剩正在进行的这一轮，不能再裁了
    messages.splice(start, end - start);
  }
}
```

`runAgent()` 每次调用模型之前，都先调一次 `trimHistory()`。

删的单位是「一轮」：一条 `user` 消息，加上它后面直到下一条 `user` 消息之前的所有消息。
system prompt 在 `messages[0]`，不是 `user`，永远不会被删。

为什么要按整轮删，而不是一条一条删？

1. 不能拆开工具调用。一条带 `tool_calls` 的 assistant 消息，后面必须跟着对应的 `tool` 消息。只删掉其中一半，`messages` 的结构就不对了，有的服务会直接返回 400 错误。
2. 不能留下没头没尾的话。删掉你的问题、留着模型的回答，模型会看到一句不知道在回应什么的话。

一轮从 `user` 开始，到下一个 `user` 之前结束，里面的工具调用总是成对的，整轮删掉不会破坏结构。

正在进行的这一轮不能删，否则模型连你现在要它做什么都不知道了。
所以如果单独一轮就超过预算，比如一个大任务连续读了几十个文件，`trimHistory()` 也没办法。
这种情况要靠第 15 课的 compaction：把前面的过程压缩成一段摘要，而不是整个删掉。

`CONTEXT_BUDGET` 定成 20000，比 1M 的窗口小得多。
一是为了省钱；二是为了让你能看到裁剪的效果，见练习 2。
真实产品一般会把它定在接近窗口上限的地方，并留出模型生成回答的空间。

## 忘事是裁出来的

把 `CONTEXT_BUDGET` 改成 300，再聊三句：

```
你：我叫小王

[工具] read_file {"path": "package.json"}

模型：你好，小王！……

你：今天天气不错

[上下文] 超出预算，裁掉了最早的一轮对话（4 条消息）

模型：是呀，天气好适合心情放松。……

你：我叫什么？

模型：我不知道——我这边没有你的名字信息，对话里你也没提到过。
```

「我叫小王」那一轮被裁掉了。
这一轮里模型还顺手读了 `package.json`，所以一共是 4 条消息：你的话、带 `tool_calls` 的回复、工具结果、最后的回答。

对模型来说，被裁掉的内容从来没有发生过，它甚至会说「你也没提到过」。
agent 忘事，不是模型记性差，而是那段历史已经不在 `messages` 里了。

从最早的开始删，默认了越早的越不重要。可「我叫小王」偏偏是最早说的，又一直有用。
要记住这种跨越很多轮、甚至跨越多次对话的事，得把它存到 `messages` 之外。这是下一课的 memory。

## 练习

### 练习 1：日志里的 ERROR

按上面的步骤造出 `server.log`，问「看一下 server.log，里面有没有 ERROR？」。

先预测：模型看到第 1000 行了吗？它收到的工具结果有多少个字符？

<details>
<summary>答案</summary>

没看到。工具结果是 4000 个字符左右：开头 2000 个、结尾 2000 个，加上中间那句「中间省略了……个字符」。第 1000 行在被省略的部分里。

模型通常会说它看到的部分没有 ERROR，但中间没看全，没法确定。
它能这样回答，是因为截断说明告诉了它省略了多少。如果代码悄悄地只保留前 4000 个字符，模型很可能直接回答「没有 ERROR」。

剧本模式下，剧本会报告工具结果的长度，并说明中间一段被截断了。

</details>

### 练习 2：预算只有 300

把 `CONTEXT_BUDGET` 改成 `300`，依次说「我叫小王」「今天天气不错」「我叫什么？」，最后输入 `/messages`。

先预测：最后的 `messages` 里还有「我叫小王」吗？模型能答出你的名字吗？

<details>
<summary>答案</summary>

没有了。第一轮加上模型的回答和可能的工具调用，估算就超过了 300，说第二句时，第一轮会被整轮裁掉。模型答不出你的名字。

`/messages` 里能看到 system prompt 还在，第一轮的 `user`、`assistant`、`tool` 消息一起不见了，没有留下半截工具调用。

如果某一轮里模型读了文件，你可能会在同一轮里看到两次裁剪：工具结果让估算再次超出预算，又裁掉了一轮。
你也会看到，估算一直比实际少几百，因为 `tools` 的说明没算进去。所以预算定得太紧时，实际发出去的 token 会比预算多。

剧本模式的回复很短，预算 300 裁不到第一轮。把预算改成 `150`，就能看到同样的效果。

</details>

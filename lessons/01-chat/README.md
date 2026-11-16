# 第 1 课：怎么和模型说话？

这一课写一个终端里的 chatbot，不到 50 行。
它就是第 0 课里那个要你推着走的 chatbot，后面五课的 agent 都从它长出来。

读完这一课，你会知道：

1. 调用模型时，请求里到底发了什么；
2. messages 里的几种角色分别是谁说的话；
3. 模型为什么「记得」你上一句说了什么。

## 跑起来

需要 Node 24 和一个 DeepSeek 的 API key（在 [DeepSeek 开放平台](https://platform.deepseek.com) 申请）。

在仓库根目录把 `.env.example` 复制成 `.env`，填上你的 key：

```bash
cp .env.example .env
# 编辑 .env，把 LLM_API_KEY=你的key 改成真实的 key
```

`.env` 已经写进了 `.gitignore`，不会被提交。各课的代码启动时会自动读取它，用的是 Node 自带的 `process.loadEnvFile()`，不需要装任何包。

然后运行：

```bash
node lessons/01-chat/agent.js
```

```
你：我叫小王，记住我的名字

模型：好的小王，我记住了。

你：我叫什么？

模型：你叫小王。
```

按 Ctrl+D 退出。

代码只依赖 OpenAI 兼容的接口，换别家模型只要在 `.env` 里再填两项。比如用硅基流动上的 DeepSeek：

```bash
LLM_BASE_URL=https://api.siliconflow.cn/v1
LLM_MODEL=deepseek-ai/DeepSeek-V4.1-Flash
```

不填的话，默认是 `https://api.deepseek.com` 和 `deepseek-flash`。

在终端里 `export` 这三个变量也可以，`export` 过的优先，`.env` 不会覆盖它们。

没有 key 也能跑。
没有 `.env`，也没有设 `LLM_API_KEY`，程序会进入剧本模式：回复都是预设的，开头标着 `[剧本]`，不会调用模型。
已经有了 `.env`，又想看剧本模式，就在命令前面加上 `LLM_API_KEY=`，把 key 临时设成空：

```bash
LLM_API_KEY= node lessons/01-chat/agent.js
```

剧本模式看不到模型真实的表现，但这一课要看的 messages 怎么变化，照样看得到。

后面每一课都这样读取配置，不再重复。

## 一次调用发了什么

和模型说话，就是发一个 HTTP 请求。整个 [agent.js](agent.js) 里，真正和模型打交道的只有 `chat()` 这一个函数（这里省略了剧本模式和报错的两行）：

```js
async function chat(messages) {
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages }),
  });
  const data = await res.json();
  return data.choices[0].message;
}
```

请求体里只有两样东西：用哪个模型，和一个 `messages` 数组。
返回的是模型的下一条消息。

这个格式是 OpenAI 的 Chat Completions 接口定下的，DeepSeek 和大多数模型服务都兼容它，所以换服务只要换地址和模型名。

## messages 和三种角色

`messages` 是整段对话，按时间顺序排好。每条消息有一个 `role`，说明这句话是谁说的：

1. `system`：开发者写给模型的说明，放在最前面，用来交代它是谁、该怎么做。用户在界面上看不到它。
2. `user`：用户说的话。
3. `assistant`：模型说的话。

第 2 课还会出现第四种：`tool`，工具执行的结果。

程序里输入 `/messages`，可以看到当前的完整对话。聊了一轮之后，它长这样：

```json
[
  { "role": "system", "content": "你是一个简洁的助手，用中文回答。" },
  { "role": "user", "content": "1+1=?" },
  {
    "role": "assistant",
    "content": "2",
    "reasoning_content": "我们需要回答中文简洁。问题 1+1=? 答2。需要可能只需答案。"
  }
]
```

最后一条多了一个 `reasoning_content`。DeepSeek 默认开着思考模式，模型先想一段，再给出回答，想的内容放在这个字段里。
代码把模型返回的整条消息原样放回 `messages`，不只取 `content`。
第 2 课接上工具以后，这一点是必须的：DeepSeek 的[文档](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode)要求，带工具的请求要把历史里的 `reasoning_content` 完整传回去，否则会报 400 错误。

## 模型不记得任何事

再看一遍主循环：

```js
while (true) {
  const input = await ask('\n你：');
  messages.push({ role: 'user', content: input });
  const reply = await chat(messages);
  messages.push(reply);
  console.log(`\n模型：${reply.content}`);
}
```

每说一句，代码都把整个 `messages` 从头到尾发一遍。

模型这一端不保存任何对话。
它能答出「你叫小王」，是因为第二次请求里又带上了你第一句说的话。
「记忆」其实是你的代码每次都把历史重新发一遍。

这件事有两个后果，后面会反复用到：

1. 模型看到的历史，完全由你的代码决定。你可以删掉一部分，也可以改写，甚至编造（见练习 2）。第 4 课裁剪上下文、第 5 课从文件里读回对话，都靠这一点。
2. 对话越长，每次请求就越大，花的钱越多，最后会超出模型能接收的上限。这是第 4 课要解决的问题。

## 这还是一个 chatbot

主循环里，每一圈都从 `ask()` 开始，等你输入下一句。
模型说完一句就停下，下一步做什么，由你决定。
这正是第 0 课说的「你就是那个循环」。

而且就算它想帮你看代码，也看不到你的文件。下一课给它第一个工具。

## 练习

### 练习 1：只发最新的一句

把主循环里的 `chat(messages)` 改成：

```js
const reply = await chat([messages[0], messages.at(-1)]);
```

也就是只发 system 和你刚说的那一句。然后先说「我叫小王」，再问「我叫什么？」。

先预测：问「我叫什么？」的那次请求里有几条消息？模型能答出你的名字吗？输入 `/messages` 看到的又是几条？

<details>
<summary>答案</summary>

请求里只有 2 条消息：system 和「我叫什么？」。「我叫小王」那一轮没有发过去，模型答不出你的名字。

`/messages` 看到的还是完整的 5 条，因为本地的 `messages` 一条都没少。
本地存了什么不重要，模型只看得到你这一次发过去的东西。

剧本模式下也能验证：剧本的回复里会报出「这次请求里一共带了 2 条消息」。

</details>

### 练习 2：编一段不存在的历史

把 `messages` 的初始值改成：

```js
const messages = [
  { role: 'system', content: '你是一个简洁的助手，用中文回答。' },
  { role: 'user', content: '我叫小李。' },
  { role: 'assistant', content: '好的，小李。' },
];
```

运行后直接问「我叫什么？」。

先预测：模型会怎么回答？

<details>
<summary>答案</summary>

它会说你叫小李。

这两条消息你从没说过，模型也从没回答过，是代码直接写进去的。
可模型分不出来。服务器那边没有存任何对话可以拿来对照，它只能相信请求里的 `messages`。

很多产品就靠这一点工作：把一段示例对话预先放进 `messages`，教模型按某种格式回答；或者把旧对话压缩成一段摘要放回去（第 15 课的 compaction）。

</details>

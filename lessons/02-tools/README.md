# 第 2 课：模型怎么用工具？

第 1 课的 chatbot 看不到你的文件。
问它「src/cart.js 里的 cartTotal 是做什么的」，它只能猜，或者让你把代码贴给它。

这一课给它一个 `read_file` 工具，走通一次完整的工具调用：模型提出请求，你的代码去执行，再把结果交回给模型。

## 跑起来

这一课的工具只读文件，可以直接在第 0 课的 demo 项目里运行：

```bash
cd lessons/00-chatbot-vs-agent/demo
node ../../02-tools/agent.js
```

```
你：src/cart.js 里的 cartTotal 是做什么的？

[工具] read_file {"path": "src/cart.js"}

模型：`cartTotal(items, discountPercent = 0)` 用来计算购物车总价：

1. 用 `reduce` 累加每个商品的 `price * qty`，得到小计 `sum`
2. 把小计和折扣百分比传给 `applyDiscount`（来自 `./price.js`），返回折后金额
```

`[工具]` 那一行是代码打印的：模型请求读 `src/cart.js`，代码读了。

和第 1 课的完整差异：

```bash
diff lessons/01-chat/agent.js lessons/02-tools/agent.js
```

## 一次工具调用分四步

```mermaid
sequenceDiagram
  participant C as 你的代码
  participant M as 模型
  C->>M: messages + tools（有一个 read_file 工具）
  M-->>C: tool_calls：调用 read_file，参数 {"path": "src/cart.js"}
  Note over C: 读文件
  C->>M: messages + 一条 tool 消息（文件内容）
  M-->>C: 根据文件内容的回答
```

### 第一步：告诉模型有哪些工具

请求里多了一个 `tools` 字段。每个工具有名字、说明，和用 JSON Schema 写的参数格式：

```js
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
```

`chat()` 只改了一处，请求体里带上它：

```js
body: JSON.stringify({ model: MODEL, messages, tools }),
```

system prompt 也加了一句「需要看文件内容时，用 read_file 工具读取」，提醒模型有这个工具可用。

模型对这个工具的全部了解，就是这几行说明。
它看不到 `runTool()` 的实现，只能靠名字、`description` 和参数说明，判断什么时候该用、参数怎么填。
所以工具说明其实也是提示词。Anthropic 在《[Writing effective tools for AI agents](https://www.anthropic.com/engineering/writing-tools-for-agents)》里的建议是：像给刚入职的同事介绍工具那样写说明，把你心里默认的东西都写出来。

### 第二步：模型返回 tool_calls

模型判断需要看文件，就不直接回答，而是返回一条带 `tool_calls` 的 assistant 消息。输入 `/messages` 可以看到它：

```json
{
  "role": "assistant",
  "content": "",
  "reasoning_content": "用户问 src/cart.js 里的 cartTotal 是做什么的。我需要读取文件。",
  "tool_calls": [
    {
      "id": "01a1d54c4775d1976a2e8a6a91d041f1",
      "type": "function",
      "function": { "name": "read_file", "arguments": "{\"path\": \"src/cart.js\"}" }
    }
  ]
}
```

注意 `arguments` 是一个字符串，内容是 JSON，代码要自己 `JSON.parse`。
它是模型生成的文本，所以也可能格式不对，或者填了一个不存在的路径。第 3 课处理这种情况。

### 第三步：你的代码去执行

```js
if (reply.tool_calls) {
  for (const call of reply.tool_calls) {
    const result = runTool(call.function.name, JSON.parse(call.function.arguments));
    messages.push({ role: 'tool', tool_call_id: call.id, content: result });
  }
  // ……
}
```

```js
function runTool(name, args) {
  if (name === 'read_file') return fs.readFileSync(args.path, 'utf8');
}
```

执行结果作为一条 `role: 'tool'` 的消息加进 `messages`。
`tool_call_id` 填上一步的 `id`，告诉模型这是哪一次调用的结果。
模型一次可能请求好几个工具，所以这里是一个 `for` 循环。

### 第四步：再问一次模型

```js
reply = await chat(messages);
messages.push(reply);
```

这次的 `messages` 里已经有了文件内容，模型据此回答你的问题。

一次工具调用，模型被调用了两次：第一次提出请求，第二次看到结果后回答。

## 模型从头到尾没有碰过文件

回头看这四步，模型做的事只有一件：生成文本。
`tool_calls` 也是文本，只是格式固定，代码能读懂。
打开文件的是 `fs.readFileSync`，是你的代码。

这一点后面每一课都会用到：

1. 工具能做什么，完全由你的实现决定。模型请求读 `/etc/passwd`，读不读由你的代码说了算。第 6 课的安全边界就建立在这上面。
2. 模型对文件的了解，全部来自你交回去的结果。你交回去什么，它就相信什么（见练习 1）。

## 用不用工具，是模型决定的

问一个不需要文件的问题：

```
你：1+1 等于几

模型：2
```

`tools` 每次都发过去了，但模型没有调用。
`tools` 只是告诉模型「你可以用这些」，用不用、什么时候用，由它自己判断。

## 只能调一次

现在的代码只处理一次工具调用。如果模型看完结果，还想再读一个文件，会怎样？

```
你：cartTotal 打折时具体是怎么算的？从 src/cart.js 开始看

[工具] read_file {"path": "src/cart.js"}

模型：
```

`模型：` 后面是空的。
模型读完 `cart.js`，发现折扣是 `price.js` 里的 `applyDiscount` 算的，于是又返回了一个 `tool_calls`，想读 `price.js`。
可是代码只执行一次工具，第二个请求没人理。这条回复只有 `tool_calls`，`content` 是空的。
有时模型会在 `content` 里先说一句「我再读一下 price.js」，你会看到这句话，但它同样读不到。

这时 `messages` 的最后一条，是一个没有对应结果的 `tool_calls`。
按 OpenAI 接口的约定，每个 `tool_calls` 后面都必须跟着对应的 `tool` 消息。OpenAI 这类严格检查的服务，下一次请求会直接返回 400 错误，程序崩溃退出；也有服务不检查，模型会发现工具没返回结果。
遇到这种情况，重新启动程序就好。

要让它想读几个就读几个，`if` 得换成循环。这就是下一课。

## 练习

### 练习 1：交回一个假结果

把 `runTool()` 改成不管读什么文件，都返回同一段内容：

```js
function runTool(name, args) {
  return 'export function cartTotal() {\n  return 42;\n}\n';
}
```

然后问「src/cart.js 里的 cartTotal 是做什么的？」。

先预测：模型会怎么描述 `cartTotal`？

<details>
<summary>答案</summary>

它会说 `cartTotal` 不管传什么，都返回 42。

模型没有别的途径知道文件里写了什么，它看到的就是 `tool` 消息里的那段文字。
工具返回错的东西，模型就基于错的东西推理，而且不会察觉。
所以工具结果要准确，出错时也要明确说出错了，而不是返回一个看起来正常的值。

</details>

### 练习 2：数一数 messages

分别问下面两个问题，每问完一个就输入 `/messages`：

1. 「src/price.js 里有几个函数？」
2. 「1+1 等于几」

先预测：每个问题让 `messages` 多了几条？分别是什么角色？

<details>
<summary>答案</summary>

第一个问题多了 4 条：`user`（你的问题）、`assistant`（带 `tool_calls`）、`tool`（文件内容）、`assistant`（回答）。

第二个问题多了 2 条：`user` 和 `assistant`。模型没有调用工具，所以没有中间那两条。

如果模型在第一个问题里一次请求了多个工具，`tool` 消息会有多条，每条对应一个 `tool_call_id`。

</details>

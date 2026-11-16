# 第 3 课：怎么让它一直干到做完？

第 2 课最后，模型读完 `cart.js` 还想读 `price.js`，可代码只执行一次工具，回答是空的。

这一课把那个 `if` 换成循环：模型要工具就给它，直到它不再要为止。
再给它写文件和跑测试的工具，它就能自己修好第 0 课 demo 里那个失败的测试。

做完这一课，你就有了一个 coding agent，大约 130 行。

## 跑起来

这一课的 agent 会改文件，先把 demo 复制一份，在副本里运行：

```bash
# 在仓库根目录
rm -rf /tmp/cart-demo
cp -r lessons/00-chatbot-vs-agent/demo /tmp/cart-demo
cd /tmp/cart-demo
node "$OLDPWD/lessons/03-loop/agent.js"
```

`$OLDPWD` 是 shell 记下的上一个目录，也就是仓库根目录。

```
你：修好这个项目里失败的测试

[工具] run_tests {}

[工具] read_file {"path": "test/cart.test.js"}

[工具] read_file {"path": "src/cart.js"}

[工具] read_file {"path": "src/price.js"}

[工具] write_file {"path": "src/price.js", "content": "export function applyDiscount(price, percen

[工具] run_tests {}

模型：修好了：`src/price.js` 里把折扣百分比当成小数用了（`price - price * percent`），改为 `price - price * (percent / 100)`，现在 2 个测试全部通过。
```

你只说了一句话。
跑测试、顺着报错找到 `price.js`、改代码、再跑一次确认，都是它自己做的。
这就是第 0 课演示的那个过程。

每次运行的步骤不一定一样，有时它会跳过读测试文件，有时一次请求读好几个文件，但通常最后都会再跑一遍测试确认。
想重来一次，重新执行上面这几行命令。后面几课也都这样开始，每次从一份没修过的 demo 起步。

和第 2 课的完整差异：

```bash
diff lessons/02-tools/agent.js lessons/03-loop/agent.js
```

## 把 if 换成循环

第 2 课的写法是：调用模型，如果它要工具，执行一次，再调用一次模型。
这一课把这段逻辑抽成 `runAgent()`，改成循环：

```js
async function runAgent(messages) {
  for (let step = 1; step <= MAX_STEPS; step++) {
    const reply = await chat(messages);
    messages.push(reply);
    if (reply.content) console.log(`\n模型：${reply.content}`);

    // 模型不再要工具，说明它认为做完了。
    if (!reply.tool_calls) return;

    for (const call of reply.tool_calls) {
      const result = runTool(call.function.name, call.function.arguments);
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  console.log(`\n[停止] 已经调用了 ${MAX_STEPS} 次模型，强制停下。`);
}
```

每一圈做三件事：调用模型，执行它要的工具，把结果放回 `messages`。
下一圈调用模型时，它就能看到上一步的结果，再决定下一步。

第 0 课引用过《[Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)》的说法：agent 通常就是模型在一个循环里，根据环境的反馈使用工具。上面这十几行就是这个循环。

`[工具]` 那一行只打印参数的前 80 个字符，所以 `write_file` 的内容看起来被切断了，实际写进文件的是完整内容。

现在程序里有两层循环：

1. 外层是第 1 课就有的主循环，每一圈等你输入一句话。
2. 内层是 `runAgent()`，每一圈调用一次模型、执行一次工具，不用等你。

第 0 课说 chatbot 里「你就是那个循环」。
现在内层循环接过了你的活：看结果、决定下一步、再去执行。
你只在外层出现，给一个目标，再看结果。

## 什么时候停

循环有两个出口。

第一个是模型不再要工具。
它返回一条没有 `tool_calls` 的消息，就是在说「做完了」，这条消息通常是给你的总结。
什么时候算做完，是模型判断的。

第二个是 `MAX_STEPS`，最多调用 20 次模型。每调用一次模型、执行它要的工具，算一步。
模型可能一直觉得没做完：测试怎么改都不过，或者反复读同一个文件。
没有这道兜底，它会一直跑下去，每一圈都在花钱。
同一篇文章里也说，任务通常在完成时结束，但加上停止条件（比如最大迭代次数）来保持控制也很常见。

20 是个随手定的数字，修 demo 这种小任务用不了一半。
第 14 课会讲更细的办法，比如发现它在用同样的参数反复调同一个工具时提前停下。

## 三个工具

```
read_file    读一个文件
write_file   把完整的新内容写进一个文件
run_tests    在当前目录跑 npm test，返回退出码和输出
```

写文件用的是整个覆盖：模型先读出来，改好，再把完整内容写回去。
真实的编码 agent 一般用「把这段替换成那段」的编辑工具，省 token，也不容易误删别的地方。demo 的文件只有几行，整个覆盖最简单。

跑测试为什么不给一个能执行任意命令的 shell？
修这个 bug 不需要。固定的 `run_tests` 只能跑 `npm test`，模型没法借它执行别的命令。
第 6 课会把它换成通用的 shell，同时讲清楚要加哪些边界。
不过写文件的范围现在还没限制，它可以写项目目录以外的地方。这也是第 6 课的内容，在那之前，记得在 demo 的副本里运行。

`run_tests` 返回的退出码很重要。
`退出码 0` 就是测试通过，模型不用猜。
这篇文章还强调，agent 每一步都要从环境里拿到「真实情况」（ground truth），比如工具结果或代码运行的结果，用来判断进展。测试结果就是这样的真实情况。

## 出错了就告诉它

```js
function runTool(name, argsJson) {
  try {
    const args = JSON.parse(argsJson);
    if (name === 'read_file') return fs.readFileSync(args.path, 'utf8');
    // ……
  } catch (err) {
    return `错误：${err.message}`;
  }
}
```

工具出错时，代码不抛出异常，而是把错误信息当成工具结果交回给模型。

模型读一个不存在的文件，会拿到这样的结果：

```
错误：ENOENT: no such file or directory, open 'src/utils.js'
```

它看到以后，可以换一个路径，或者告诉你文件不存在。
参数的 JSON 格式不对、调用了不存在的工具，也是同样处理。

人写代码也是看报错、改、再试。把错误原样交回去，模型也能这样自己纠正。

## system prompt 也变了

```
你是一个编码 agent，工作在用户的项目目录里。
用工具自己读代码、改代码、跑测试，不要让用户替你操作。
改完代码一定要跑测试确认。做完以后，用一两句话说明你改了什么。
```

第二句是告诉它：有工具就自己动手，别像 chatbot 那样让你去复制粘贴。
第三句给了它一个判断「做完」的标准：测试通过才算。

## 练习

### 练习 1：只给它 3 次机会

把 `MAX_STEPS` 改成 `3`，在一份新的 demo 副本里说「修好这个项目里失败的测试」。

先预测：它停在哪里？`messages` 的最后一条是什么角色？测试修好了吗？

<details>
<summary>答案</summary>

它调用 3 次模型之后停下，打印 `[停止] 已经调用了 3 次模型，强制停下。`

`messages` 的最后一条是 `tool` 消息，也就是第 3 次调用时它请求的工具结果。
这个结果模型还没看到，因为不会再有第 4 次调用了。也没有给你的总结，它的最后几条消息都带着 `tool_calls`。

测试多半还没修好。用剧本模式跑，前 3 步是跑测试、读 `cart.js`、读 `price.js`，停下时还没开始改。
用真实模型跑，前 3 步做什么不一定，但 3 次调用不够它走完「找到问题、改、再跑测试确认」。

用真实模型时，这时输入「继续」，它会接着做（剧本模式不会，剧本只认得「测试」）。
`messages` 里完整保留着前面的过程，新的 `user` 消息排在 `tool` 消息后面，模型看到以后接着往下走，`MAX_STEPS` 也重新计数。

</details>

### 练习 2：去掉 try/catch

把 `runTool()` 里的 `try { ... } catch` 去掉，只留中间的代码，然后说「看一下 src/utils.js」。这个文件不存在。

先预测：会发生什么？

<details>
<summary>答案</summary>

整个程序崩溃退出，终端里打出 `ENOENT: no such file or directory` 的报错和调用栈。
模型根本没机会看到这个错误，你和它之前的对话也全丢了。

有 `try/catch` 时，这个错误只是一条普通的工具结果。模型看到以后会告诉你文件不存在，或者去找别的文件。

对 agent 来说，路径猜错、命令写错、测试不过都是常事，这些错误应该交给模型处理。

</details>

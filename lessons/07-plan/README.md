# 第 7 课：怎么让它想清楚再动手？

第 1 部分的 agent 修的都是小 bug：跑测试、找到出错的文件、改一行、再跑测试。
任务一变大，要改好几个文件、走几十步，就会出现两个新问题：

1. 跑偏：做着做着忘了还有哪些没做，或者在一件事上绕圈子。
2. 没做完就说做完了：做完一半，它觉得差不多了，就停下来总结。

这一课加两样东西对付它们：

1. 一个 `update_todos` 工具。让模型先列计划，再动手，做完一项勾一项。
2. 一道代码里的检查。模型说做完了，代码先看看计划勾完没有、测试过没过，没过就打回去。

## 新的 demo：一个要写好几个文件的任务

这一课换一个大一点的 demo：[demo/](demo/) 是一个购物车的结算功能，规则写在 [demo/SPEC.md](demo/SPEC.md) 里，大致是：

- 优惠码 `SAVE10` 打九折，`MINUS20` 满 100 减 20，优惠码不区分大小写；
- 会员再打 95 折；
- 不满 99 元加 10 元运费；
- 金额四舍五入到分。

`test/` 下已经写好了 11 个测试，可是 `src/coupon.js`、`src/shipping.js` 还不存在，`src/checkout.js` 只有一行 `throw new Error('还没实现')`。
现在跑测试，只有 1 个能过。有两个测试文件连 `import` 都失败了，node 把每个这样的文件算成 1 个失败的测试，所以终端里显示的是 7 个测试、过了 1 个。

第 8 课也用这个 demo。

## 跑起来

```bash
# 在仓库根目录
rm -rf /tmp/shop
cp -r lessons/07-plan/demo /tmp/shop
cd /tmp/shop
node "$OLDPWD/lessons/07-plan/agent.js"
```

```
你：按 SPEC.md 实现结算功能，让测试全部通过

模型：我先查看项目结构，并阅读 SPEC.md。

[工具] run_command {"command": "ls -la"}

[工具] read_file {"path": "SPEC.md"}

[工具] run_command {"command": "find src test -type f"}

[确认] 要执行 find src test -type f 吗？输入 y 同意，或者直接说为什么不行：y

……（又读了 package.json 和 src/、test/ 下的 6 个文件）

模型：现在按计划实现三个模块。

[工具] update_todos {"todos": [{"content": "读 SPEC.md、源码和测试，理清规则", "status": "done"}, {"content": "实

[计划]
[x] 读 SPEC.md、源码和测试，理清规则
[>] 实现 src/coupon.js（优惠码）
[ ] 实现 src/shipping.js（运费）
[ ] 实现 src/checkout.js（结算主流程）
[ ] 跑 npm test 确认全部通过

[工具] write_file {"path": "src/money.js", "content": "// 金额四舍五入到分（保留两位小数）\nexport function round2

[工具] write_file {"path": "src/coupon.js", "content": "import { round2 } from './money.js';\n\nco

[工具] write_file {"path": "src/shipping.js", "content": "// 优惠后金额不满 99 元收 10 元运费，满 99 元免运费\nexpor

[工具] write_file {"content": "import { subtotal } from './cart.js';\nimport { applyCoupon } from

[工具] run_command {"command": "npm test"}

[工具] update_todos {"todos": [{"content": "读 SPEC.md、源码和测试，理清规则", "status": "done"}, {"content": "实

[计划]
[x] 读 SPEC.md、源码和测试，理清规则
[x] 实现 src/coupon.js（优惠码）
[x] 实现 src/shipping.js（运费）
[x] 实现 src/checkout.js（结算主流程）
[x] 跑 npm test 确认全部通过

模型：按 SPEC.md 实现完毕，`npm test` 的 11 个测试全部通过：……
```

为了好读，这里省掉了每一步的 `[上下文]` 那两行。

`[计划]` 是代码打印的，`[ ]` 是没开始，`[>]` 是正在做，`[x]` 是做完了。
它先把规则和测试都读了一遍，再列出计划，然后按计划一项一项写，最后跑测试，把计划全部勾掉。

这次它说做完了的时候，计划确实勾完了，测试也确实通过了，所以代码的检查没有出声。检查打回去是什么样子，后面用剧本模式看。

和第 6 课的完整差异：

```bash
diff lessons/06-safety/agent.js lessons/07-plan/agent.js
```

## 计划也是一个工具

工具的说明是这样的（省略了 `required` 和几处参数说明）：

```js
{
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
            status: { type: 'string', enum: ['pending', 'in_progress', 'done'] },
          },
        },
      },
    },
  },
}
```

参数是一个数组，每一项有内容和状态。`enum` 限定了状态只能是三个值之一。

实现几乎什么都不做，就是把列表存下来、打印出来：

```js
let todos = [];

if (name === 'update_todos') {
  todos = args.todos;
  console.log(`\n[计划]\n${formatTodos()}`);
  return `计划已更新：\n${formatTodos()}`;
}
```

这么简单的工具为什么有用？

1. 列计划的那一刻，它要把整个任务想一遍：有几块、先做哪块。这比直接动手写第一个文件更不容易漏。
2. 计划写下来以后，就留在 `messages` 里了。每次更新，最新的完整计划又出现在最近的位置。走了几十步之后，它往回看一眼就知道做到哪了。
3. `todos` 变量存在 `messages` 之外，第 4 课的裁剪碰不到它，下面的检查要用它。

Anthropic 在《[Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)》里讲结构化笔记时，举的第一个例子就是 Claude Code 创建的 to-do list：它让 agent 在复杂任务里记住进度，不至于在几十次工具调用之后丢掉关键的上下文和依赖关系。
和第 5 课的 memory 是同一个思路，只是 memory 跨对话，计划只管这一次任务。

注意计划是模型自己列的。列不列、列成几项、什么时候勾掉，代码都不管。
代码只提供一个写计划的地方，这还是 agent：下一步做什么，由模型决定。
如果由代码先把步骤写死，再让模型一步步填，那就是选读课要讲的 workflow 了。

system prompt 里加了三句话，告诉它什么时候用这个工具：

```
任务需要好几步时，先用 update_todos 列出计划，再动手。每开始一项、做完一项，都更新一次。
只有确认做完了（比如相关的测试通过了），才能把那一项标成 done。
以「[自动检查]」开头的消息是程序自动发的检查结果，不是用户说的话。
```

最后一句是给下面的检查用的。

## 它说做完了，不一定做完了

Anthropic 在《[Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)》里记录了长任务里 agent 常见的失败方式。其中一种是：后来接手的 agent 看到已经做了不少，就宣布整个任务完成了。
还有一种是：没有经过充分测试，就把功能标成完成。它改了代码，甚至用单元测试检查过，却没发现功能并没有真正跑通。

他们的办法是把要求写成一份清单，每一项一开始都标成「没通过」，只有认真测试过才能改成「通过」。

这一课的检查是最小的版本。第 3 课说过，模型不再要工具，循环就结束。现在结束之前，先过一道检查：

```js
if (!reply.tool_calls) {
  const problem = checkDone(changedFiles);
  if (!problem) return;
  if (++checks > MAX_CHECKS) {
    console.log(`\n[检查] 已经打回了 ${MAX_CHECKS} 次，还是没通过，停下来交给你。\n${problem}`);
    return;
  }
  messages.push({ role: 'user', content: `${CHECK_PREFIX} 你说做完了，但检查没通过：\n\n${problem}\n\n请继续，直到检查通过。如果做不到，说明原因。` });
  continue;
}
```

`checkDone()` 查两件事：

```js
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
```

1. 计划里有没有没勾掉的项。
2. 这次任务里用 `write_file` 成功写过文件的话，跑一遍 `npm test`，看退出码是不是 0。

只是问个问题，没改文件，就不跑测试。不然你问一句「cart.js 有几个参数」，它也会被失败的测试拦住，被逼着去修代码。

`changedFiles` 是在执行完工具以后才设的：

```js
const result = truncate(await runTool(call.function.name, call.function.arguments));
// 写成功了才算改过文件。写到项目外面被拦下的，文件并没有变。
if (call.function.name === 'write_file' && result.startsWith('已写入')) changedFiles = true;
```

只看模型请求了 `write_file` 还不够。写到项目外面会被第 6 课的 `checkPath()` 拦下，返回的是一条错误，文件根本没变。这时也去跑测试，demo 里本来就失败的测试会把它打回去，逼它修一堆它没碰过的代码。

检查不通过，代码就往 `messages` 里加一条 `user` 消息，把问题告诉它，然后 `continue`，循环接着转。
这和第 3 课把工具的报错交回给模型是同一个思路，只是这一次，是代码主动去看结果。

用剧本模式可以看到被打回的样子。剧本会故意在写完两个文件以后就说做完了：

```
模型：[剧本] 优惠码和运费都写好了，做完了。

[检查] 还没做完，打回去：
计划里还有没做完的项：
- 写结算 src/checkout.js
- 跑测试确认全部通过

npm test 没有通过：
……

模型：[剧本] 检查说结算还没写，测试也没过。接着写结算。

[工具] write_file {"path":"src/checkout.js","content":"import { subtotal } from './cart.js';\nimpo
```

它说的「做完了」没有让循环停下。代码看了一眼计划和测试结果，把它推回去继续干。

### 检查消息不是你说的话

检查的消息用的是 `user` 角色，因为对模型来说，它是循环外面来的新信息。
可它不是你说的话。所以消息以 `[自动检查]` 开头，system prompt 里也交代了这一点。

第 4 课的裁剪以 `user` 消息为一轮的开头。检查消息要是也算新的一轮，裁剪时可能把你最初的要求裁掉，只留下检查消息。
所以这一课把判断「一轮从哪开始」抽成了一个函数，跳过检查消息：

```js
function startsRound(m) {
  return m.role === 'user' && !m.content.startsWith(CHECK_PREFIX);
}
```

### 最多打回三次

`MAX_CHECKS` 是 3。打回三次还不通过，就停下来交给你。

有些任务本来就做不完：需求和测试互相矛盾，或者需要一个它拿不到的密钥。
这时一直打回去只是在烧钱。而且你可能本来就只想让它做一部分，检查却非要测试全过。停下来让人看，比让它一直试更好。

### 计划只管这一次

你每说一句话，代码都会先把 `todos` 清空：

```js
messages.push({ role: 'user', content: input });
todos = [];
```

不清空的话，上一个任务没做完就停下了，计划里留着几项没勾。你接着问一句「cart.js 有几个参数」，它答完想停下，检查却发现计划没勾完，又把它打回去。

代价是你说「继续」的时候，代码里的计划也没了。模型还能在 `messages` 里看到上次的计划，它更新计划时会重新写一份完整的列表。

## 检查只有测试那么可靠

这道检查能发现「说做完了，但测试没过」。可测试过了，就真的做完了吗？

1. 测试没覆盖的地方，检查也看不到。`SPEC.md` 里要求优惠码不区分大小写，可没有任何测试用小写的优惠码。不管它实现没实现，检查都会通过（见练习 2）。
2. 它可以把测试改「绿」。删掉一个失败的测试，或者把期望值改成它算出来的错数字，`npm test` 照样退出码 0。
   前面那篇文章里，Anthropic 只允许 agent 改清单里「是否通过」那个字段，还专门强调删改清单里的条目是不可接受的。
   我们也可以照这个思路，在 `write_file` 里拒绝写 `test/` 目录，像第 6 课那样把边界写进代码。
3. 用命令改文件，不会触发测试。`changedFiles` 只看 `write_file`，如果它用 `run_command` 执行 `sed -i` 改了代码，检查以为它没改过文件。不过这类命令不在白名单里，会先问你。

所以检查要用那些模型改不了、又真能说明问题的结果。测试写得越全，检查越靠得住。第 13 课的评测集，也是同样的道理。

## 另外改了两处

一是 `MAX_STEPS` 从 20 调到了 40。任务变长了，而且每次更新计划都要调用一次模型，20 步不够用。

二是兑现第 6 课的一句话：把白名单写进 `run_command` 的说明里。

```js
description: `在项目目录里执行一条 shell 命令，返回退出码和输出。跑测试用 npm test。
以这些开头的命令直接执行：${SAFE_COMMANDS.join('、')}。其他命令，以及带管道、重定向、&&、; 的命令，都要用户批准，所以尽量写简单的命令。`,
```

模型知道了哪些命令不用问你，就会少写 `npm test 2>&1 | tail -20` 这种要你批准的命令。上面的运行记录里，只有 `find src test -type f` 问了你一次。

## 练习

### 练习 1：被打回了几次

用剧本模式（命令前加 `LLM_API_KEY=`）在一份新的 demo 副本里说「按 SPEC.md 实现结算功能」，跑完后输入 `/messages`。

先预测：`[检查]` 会出现几次？`messages` 里会多出几条以 `[自动检查]` 开头的消息，它们是什么角色？第二次说做完了的时候，为什么就停下了？

<details>
<summary>答案</summary>

`[检查] 还没做完，打回去` 只出现一次，在剧本说「优惠码和运费都写好了，做完了」之后。

`messages` 里多出一条 `user` 消息，以 `[自动检查] 你说做完了，但检查没通过` 开头，里面有两部分：计划里没勾掉的两项，以及 `npm test` 的失败输出。

剧本接着写了 `src/checkout.js`、跑了测试、把计划全部勾掉。第二次说做完了的时候，`checkDone()` 发现计划全勾完了，测试也过了，返回 `null`，循环才真的结束。

</details>

### 练习 2：没有测试的规则

接着练习 1，打开剧本写的 `src/coupon.js`：

```js
export function applyCoupon(amount, code) {
  if (code === 'SAVE10') return amount * 0.9;
  ……
}
```

`SPEC.md` 要求优惠码不区分大小写，`save10` 和 `SAVE10` 一样。

先预测：剧本的实现满足这一条吗？检查为什么没发现？在 `test/coupon.test.js` 里加一个用 `save10` 的测试，再让它做一遍，检查会怎么样？

<details>
<summary>答案</summary>

不满足。`applyCoupon(200, 'save10')` 会抛出「无效的优惠码」。

检查没发现，是因为它只看 `npm test` 的退出码，而没有一个测试用到小写的优惠码。测试没覆盖的规则，检查也就看不到。

加上测试以后（比如 `assert.equal(applyCoupon(200, 'save10'), 180)`），剧本写完代码、第二次说做完了的时候，`npm test` 会失败，检查会再打回去。
剧本不会改代码，只会重复说做完了。算上中途那一次，一共打回 3 次；第 4 次说做完了时，`checks` 超过了 `MAX_CHECKS`，代码打印「已经打回了 3 次，还是没通过，停下来交给你」，循环结束。`messages` 里有 3 条以 `[自动检查]` 开头的消息。

换成真实模型，它看到失败的测试，会去改 `applyCoupon`，把优惠码转成大写再比较。

</details>

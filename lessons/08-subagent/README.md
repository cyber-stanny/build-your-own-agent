# 第 8 课：一个 agent 不够用怎么办？

第 7 课的 agent 在动手之前，先把 `SPEC.md`、`src/` 和 `test/` 下的 7 个文件全读了一遍。
这些内容全部进了 `messages`，之后每调用一次模型，都要再发一遍。

有些任务，读的东西多，要的结论却很少。比如：「`SPEC.md` 里的每条规则，有没有被测试覆盖？」
要回答它，得把规则和所有测试都读一遍，可最后有用的，只是一张「哪条有测试、哪条没有」的清单。

这一课加一个 `task` 工具：把这种调查交给一个 sub-agent。
sub-agent 从一份全新的 `messages` 开始，自己去读、去查，做完只把结论交回来。读过的那些文件，留在它自己的 `messages` 里，不会进主 agent 的上下文。

## 跑起来

用第 7 课的 demo：

```bash
# 在仓库根目录
rm -rf /tmp/shop
cp -r lessons/07-plan/demo /tmp/shop
cd /tmp/shop
node "$OLDPWD/lessons/08-subagent/agent.js"
```

```
你：派一个 sub-agent 调查一下：SPEC.md 里的每条规则，有没有被 test/ 里的测试覆盖？

[工具] run_command {"command": "ls"}

[工具] read_file {"path": "SPEC.md"}

[工具] task {"prompt": "项目目录里有 SPEC.md（结算规则说明）、src/（实现代码）、test/（测试文件）。请调查：SPEC.md 里的每一条规则，是否

[sub-agent] 开始，任务说明 761 个字符

[sub-agent] 模型：我先阅读规格说明和测试文件。

[sub-agent] [工具] read_file {"path": "SPEC.md"}

[sub-agent] [工具] run_command {"command": "ls -R"}

……（sub-agent 又读了 2 个源码文件、4 个测试文件和 package.json，跑了 npm test 和 grep）

[sub-agent] 模型：## 覆盖情况表
| 规则 | 摘要 | 覆盖状态 | 对应测试用例（文件:行号） | 备注（缺什么） |
……
| 2d | 优惠码大小写不敏感 | **未覆盖** | 无 | 完全没有 `save10` / `Save10` / `minus20` 小写用例 |
……

[sub-agent] 结束。它的对话有 18 条消息，估算 8130 token；交回给主 agent 的只有 3430 个字符

[工具] run_command {"command": "npm test"}

[工具] run_command {"command": "ls src test"}

模型：调查完了，我另外自己跑了一遍 `npm test` 和 `ls` 核对结论，没有改任何代码。
……
| 2d 优惠码大小写不敏感 | ❌ 完全未覆盖 | 没有任何 `save10` 之类用例 |
……

[用量] 这次任务一共用了 30694 token，其中 sub-agent 用了 16740
```

带 `[sub-agent]` 前缀的行，是 sub-agent 打印的。sub-agent 要执行白名单以外的命令时，问你的那一行也带这个前缀，你能看出是谁在问。

主 agent 先看了一眼目录和 `SPEC.md`，然后写了一份 761 个字符的任务说明，交给 sub-agent。
sub-agent 读了 8 个文件、跑了 3 条命令，对话长到 18 条消息、估算 8130 token，最后交回一份 3430 个字符的结论。
主 agent 拿到结论以后，自己又跑了一遍 `npm test` 核对，才回答你。整个过程中，它的 `messages` 只有 11 条，最后一次调用前估算 4079 token。

它们也找到了第 7 课练习 2 说的那个漏洞：「优惠码不区分大小写」没有测试。

和第 7 课的完整差异：

```bash
diff lessons/07-plan/agent.js lessons/08-subagent/agent.js
```

## sub-agent 就是又跑了一次循环

`task` 工具的实现：

```js
if (name === 'task') {
  const subMessages = [
    { role: 'system', content: SUB_SYSTEM_PROMPT },
    { role: 'user', content: args.prompt },
  ];
  const result = await runAgent(subMessages, { tools: SUB_TOOLS, who: 'sub' });
  return result ?? 'sub-agent 没做完就停下了，没有结论。';
}
```

它调用的 `runAgent()`，就是第 3 课以来一直在用的那个循环。sub-agent 没有什么新机制，只是换了三样东西：

1. 一份新的 `messages`：只有 sub-agent 的 system prompt，和主 agent 写的任务说明。你和主 agent 之前聊过什么，它一句都看不到。
2. 更少的工具：只有 `read_file` 和 `run_command`。
3. 不做第 7 课的检查：它不改文件，也没有计划要勾。

`runAgent()` 现在会返回模型最后说的话。对主 agent 来说，这个返回值没用；对 sub-agent 来说，它就是交回去的结论，会变成主 agent 的一条 `tool` 消息。
`subMessages` 是一个局部变量。`task` 执行完，sub-agent 的 18 条消息就被丢掉了，主 agent 的 `messages` 里只多了一条结论。

为了让同一个循环能跑两种 agent，`runAgent()` 和 `chat()` 多了参数，传进来用哪些工具、是谁在跑。这是这一课 diff 里改动最多的地方。

### sub-agent 的 system prompt

```
你是一个 sub-agent，替主 agent 完成一项调查，工作在用户的项目目录里。
你只能读文件、跑命令，不能改文件。
你看不到主 agent 和用户之前的对话，需要的信息都在任务说明里。
查完以后，只交回主 agent 需要的结论，写得简短、具体，不要复述你查找的过程。
```

它也没有第 5 课的 memory 笔记。sub-agent 的上下文里只有完成这一项调查需要的东西。

### 工具的限制写在代码里

sub-agent 只能读，不能写。这条限制靠的不是 system prompt 里那句「不能改文件」，而是两处代码：

```js
const SUB_TOOLS = tools.filter((t) => ['read_file', 'run_command'].includes(t.function.name));
```

```js
// 模型只能用这次给它的工具。sub-agent 就算请求 write_file，这里也会拦下。
const allowed = toolset.some((t) => t.function.name === name);
const result = allowed ? truncate(await runTool(name, call.function.arguments)) : `错误：你没有 ${name} 这个工具`;
```

第一处决定模型看得到哪些工具，第二处保证它请求了别的工具也不会被执行。
这和第 6 课是同一个道理：要靠得住，边界就写在代码里。

不过「只能读」并不绝对。`run_command` 也能写文件，比如 `sed -i` 或者 `echo ... > 文件`。这类命令不在白名单里，要你批准才会执行，挡住它的是第 6 课的第三道边界。
想让 sub-agent 彻底只读，可以让它遇到白名单以外的命令时直接拒绝，不问你。

`task` 只给主 agent，所以 sub-agent 不能再派 sub-agent。不然一层套一层，很难控制花了多少钱。

## 为什么要拆

第 4 课说过，上下文是有限的资源：token 越多，越贵，模型也越抓不住重点。
拆出 sub-agent，就是让调查时读进来的大量细节，留在一份用完就扔的上下文里。

Anthropic 在《[Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)》里这样描述 sub-agent 架构：主 agent 拿着高层的计划做协调，sub-agent 带着干净的上下文去做深入的工作。每个 sub-agent 可能用掉几万甚至更多的 token 去探索，却只交回一份 1000 到 2000 token 的精简总结。细节留在 sub-agent 里，主 agent 只管综合和分析结果。

拆开还有一个好处：互不依赖的调查可以同时做。
Anthropic 在《[How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)》里介绍了他们的研究功能：一个主 agent 同时派出好几个 sub-agent，分头去查。在他们内部的研究评测上，这种多 agent 系统比单个 agent 好了 90.2%。

我们的版本是一个一个跑的。模型一次请求多个 `task`，`for` 循环也会挨个执行。改成同时跑，要用 `Promise.all`，选读课的并行 workflow 会用到它。

## 拆的代价

### 更贵

上面那次运行一共用了 30694 token，sub-agent 用掉一半以上。

这两个数字是代码在 `chat()` 里累加的，每调用一次模型，就把返回的 `usage.total_tokens`（发过去的加上生成的）加到 `spent` 上：

```js
spent[who] += data.usage.total_tokens;
```

注意它和 `[sub-agent] 结束` 那一行的「估算 8130 token」不是一回事。8130 是 sub-agent 最后那份对话有多长；16740 是它 5 次调用加起来花了多少。前面读过的文件，每调用一次都要重新发一遍，每次都算钱。
剧本模式不调用模型，没有用量可算，不打印这一行。

sub-agent 自己的对话也是越来越长的，每调用一次模型，都要把它读过的文件再发一遍。
主 agent 也没省多少：它派任务前自己读了 `SPEC.md`，拿到结论后又跑了一遍测试核对。同一份信息，被读了好几遍。

前面那篇多 agent 的文章里给了一组数字：agent 用的 token 一般是普通聊天的 4 倍左右，多 agent 系统大约是 15 倍。所以他们说，多 agent 只适合价值高到值得付这笔钱的任务。

### 信息会丢

sub-agent 只看得到任务说明。主 agent 知道的事，说明里没写，sub-agent 就不知道。

上面的运行里就有一个例子。sub-agent 的结论里，把 `src/coupon.js` 和 `src/shipping.js` 不存在，列成了「结构性缺口（最严重）」：

```
8. **结构性缺口（最严重）：`test/coupon.test.js` 与 `test/shipping.test.js` 引用了 `src/coupon.js`、`src/shipping.js`，这两个文件不存在，也没有出现在 SPEC 里** —— 即使实现了 `checkout`，这两个文件的 6 个用例也永远跑不起来。
```

这两个文件不存在，本来就是因为功能还没写，第 7 课的任务就是写它们。
可任务说明里只说了「调查覆盖情况」，没说这个项目处在什么阶段。sub-agent 只能照它看到的下结论。

信息往回走也会丢。sub-agent 读过的每个测试的细节，最后只剩一张表。主 agent 后面要用到某个细节，只能自己再去读，或者再派一次。

所以任务说明要写清楚。前面那篇文章里说，每个 sub-agent 都需要四样东西：目标、输出的格式、该用哪些工具和资料、任务的边界。一开始他们只给很短的说明，比如「研究一下半导体短缺」，结果 sub-agent 经常理解错，或者几个 sub-agent 做了重复的搜索。

`task` 工具的参数说明里写了这一点：

```js
description: '交给 sub-agent 的完整任务说明：要查什么、查到什么程度、结论用什么格式交回。它只看得到这段话。',
```

上面那份 761 个字符的说明，就写了步骤、边界（只读不改）和输出格式。但它漏掉了「功能还没写」这个背景。

### 不是所有任务都适合拆

多 agent 那篇文章里也说，很多编码任务里，真正能并行的部分比研究任务少；各部分之间依赖很多、需要共享同一份上下文的任务，现在都不太适合多 agent。

比如第 7 课的结算功能，`checkout.js` 要调用 `coupon.js` 和 `shipping.js`，三个文件的接口要互相对得上。拆给三个 sub-agent 分头写，它们各自都看不到别人怎么写的，很可能对不上。

大致的判断：

1. 要读很多东西、但只需要结论的调查，适合拆。
2. 几件互不依赖的事，适合拆，还能同时做。
3. 互相依赖、要反复对接口的修改，留给一个 agent 做。

## 第 2 部分做完了

第 7 课让 agent 先想清楚再动手，并且由代码检查它是不是真做完了。第 8 课让它把调查交给 sub-agent，保持自己的上下文干净。

两课加的东西都不多：一个记计划的工具、一段检查、一次换了 `messages` 的循环。

接下来是选读课：流程固定的时候，为什么不用 agent？然后第 3 部分给 agent 接上知识库。

## 练习

### 练习 1：主 agent 的 messages 里有什么

用剧本模式（命令前加 `LLM_API_KEY=`）在一份新的 demo 副本里说「调查一下 SPEC 里的规则有没有都被测试覆盖」，跑完后输入 `/messages`。

先预测：主 agent 的 `messages` 有几条？里面有 `SPEC.md` 的内容吗？sub-agent 读过的那几个文件去哪了？

<details>
<summary>答案</summary>

5 条：system、你的问题、带 `task` 调用的 assistant 消息、一条 `tool` 消息（sub-agent 的结论）、最后的回答。

没有 `SPEC.md` 的内容。剧本里的主 agent 自己一个文件都没读，`SPEC.md` 和四个测试文件都是 sub-agent 读的。

那些文件内容在 sub-agent 的 `subMessages` 里。终端里能看到 `[sub-agent] 结束。它的对话有 13 条消息……`，可 `task` 执行完，这个局部变量就没人用了。主 agent 只拿到了 `tool` 消息里那几行结论。

</details>

### 练习 2：让 sub-agent 去改代码

用真实模型，说「派一个 sub-agent 把 src/checkout.js 实现了」。

先预测：主 agent 会派 sub-agent 吗？sub-agent 能改文件吗？如果它请求 `write_file`，会发生什么？

<details>
<summary>答案</summary>

主 agent 多半不会派。`task` 工具的说明里写着 sub-agent「只能读文件、跑命令，不能改文件」，模型读了这段说明，知道派过去也写不了代码。
实际运行时，它一开口就说：

```
模型：sub-agent 只能读文件、跑命令，不能改文件，所以它没法直接实现。我先让它把相关约定摸清楚，代码由我来写。
```

结果它连调查也没派，自己读完文件就写了，最后 `[用量]` 那一行显示 sub-agent 用了 0 token。第 2 课说过，工具说明也是提示词，这里它直接决定了模型要不要用这个工具。

就算派了，sub-agent 也改不了文件。它的工具列表里只有 `read_file` 和 `run_command`，看不到 `write_file`。
它要是硬请求 `write_file`，`runAgent()` 里的 `allowed` 检查会拦下，交回「错误：你没有 write_file 这个工具」。
它要是用 `run_command` 执行 `echo ... > src/checkout.js`，这条命令带 `>`，不在白名单里，会先问你，问的那一行带着 `[sub-agent]` 前缀。

</details>

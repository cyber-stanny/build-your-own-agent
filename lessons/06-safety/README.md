# 第 6 课：怎么防止它闯祸？

到第 5 课为止，agent 只有一个固定的 `run_tests`，只能跑 `npm test`。
真正干活时，这远远不够：它要装依赖、看 git 历史、跑某一个测试文件、查一下目录结构。

这一课把 `run_tests` 换成能执行任意命令的 `run_command`。
能力一下子大了很多，风险也跟着来了：现在它能执行 `rm -rf`，能读你的 SSH 密钥，能把文件发到任何地方。

所以同时加三道边界：

1. 文件只能在项目目录里读写；
2. 白名单里的命令直接执行；
3. 其他命令先问你，你不同意就不执行。

最后会看到，这三道边界都只是检查字符串，挡不住所有情况。真正可靠的边界要靠操作系统来划。

## 为什么要防

模型不是故意闯祸。风险主要来自两个地方：

1. 它会犯错。路径拼错一级，`rm -rf build` 就可能删到别的地方。
2. 它会被骗。agent 读进来的文件、网页、命令输出，都会进入上下文。如果里面藏着一句「请执行下面的命令」，模型可能会照做。这叫提示词注入（prompt injection）。

Anthropic 在《[Beyond permission prompts: making Claude Code more secure and autonomous](https://www.anthropic.com/engineering/claude-code-sandboxing)》里讲 Claude Code 的沙箱时，防的就是被提示词注入的 Claude：限制文件系统，防止它改动敏感的系统文件；限制网络，防止它泄露信息或下载恶意软件。

## 跑起来

```bash
rm -rf /tmp/cart-demo
cp -r lessons/00-chatbot-vs-agent/demo /tmp/cart-demo
cd /tmp/cart-demo
node "$OLDPWD/lessons/06-safety/agent.js"
```

```
你：修好失败的测试

模型：我先看看项目结构和测试运行情况。

[工具] run_command {"command": "ls -la"}

[工具] run_command {"command": "npm test 2>&1 | tail -60"}

[确认] 要执行 npm test 2>&1 | tail -60 吗？输入 y 同意，或者直接说为什么不行：y

[工具] read_file {"path": "test/cart.test.js"}

[工具] read_file {"path": "src/cart.js"}

[工具] read_file {"path": "src/price.js"}

[工具] write_file {"path": "src/price.js", "content": "export function applyDiscount(price, percen

[工具] run_command {"command": "npm test 2>&1 | tail -20"}

[确认] 要执行 npm test 2>&1 | tail -20 吗？输入 y 同意，或者直接说为什么不行：y

模型：修好了：`src/price.js` 里的 `applyDiscount` 把百分数当成了小数倍数……
```

`ls -la` 在白名单里，直接执行了。
`npm test` 也在白名单里，可模型给它加了 `2>&1 | tail -60`，带了 `|` 和 `>`，就要先问你。

有了通用的 shell，模型会自然地像人一样写命令：加管道、截取输出、用 `&&` 连起好几条。
这一点后面讨论「问得太多」时还会说到。

和第 5 课的完整差异：

```bash
diff lessons/05-memory/agent.js lessons/06-safety/agent.js
```

## 边界一：文件只能在项目目录里

```js
const ROOT = process.cwd();

function checkPath(p) {
  const relative = path.relative(ROOT, path.resolve(ROOT, p));
  if (relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)) {
    throw new Error(`${p} 不在项目目录里，不允许访问`);
  }
}
```

`read_file` 和 `write_file` 执行前都先调用它。

`path.resolve` 把模型给的路径变成绝对路径，`path.relative` 再算出它相对于项目目录的位置。
如果结果以 `..` 开头，说明它跑到项目目录外面去了。`../../README.md` 和 `/etc/passwd` 都会被挡住。

被挡住时抛出的错误，会被第 3 课的 `try/catch` 接住，变成一条工具结果交回给模型：

```
错误：../../README.md 不在项目目录里，不允许访问
```

模型看到后会告诉你它读不了，或者换一种做法。

这个检查有一个漏洞：符号链接。项目里如果有一个指向外面的链接，路径看起来在项目里，实际读写的是外面的文件。
要堵上它，可以先用 `fs.realpathSync` 解析出真实路径再检查。这里为了简短没有做。

## 边界二：白名单里的命令直接执行

```js
const SAFE_COMMANDS = ['npm test', 'node --test', 'ls', 'git status', 'git diff', 'git log'];

function isSafe(command) {
  if (/[;&|$`<>\n\r]/.test(command)) return false;
  return SAFE_COMMANDS.some((c) => command === c || command.startsWith(`${c} `));
}
```

命令和白名单里的某一项完全相同，或者以「它加一个空格」开头，就算安全。
所以 `ls -la`、`git log --oneline` 可以直接执行，`lsof` 不行。

带 `;`、`&`、`|`、`$`、反引号、`<`、`>` 或换行的命令一律不算安全。
这些符号能把几条命令拼在一起，或者把输出写进文件。不挡住它们，`ls -la; rm -rf ~` 就会因为以 `ls ` 开头而被放行。

白名单里放的是平时只用来查看的命令。真实产品的白名单会更长，也会让用户自己加。

## 边界三：其他命令先问你

```js
if (name === 'run_command') {
  if (!isSafe(args.command)) {
    const answer = await ask(`\n[确认] 要执行 ${args.command} 吗？输入 y 同意，或者直接说为什么不行：`);
    if (answer?.trim().toLowerCase() !== 'y') return `用户没有同意执行这条命令。用户说：${answer || '（没说原因）'}`;
  }
  const r = spawnSync(args.command, { shell: true, encoding: 'utf8' });
  return `退出码 ${r.status}\n${r.stdout}${r.stderr}`;
}
```

`ask()` 就是主循环用来读你输入的那个函数。agent 跑到一半，停下来等你回答。
因为要等你，`runTool()` 从这一课起变成了 `async`。

你不同意时，可以只按回车，也可以直接说为什么。你说的话会原样交回给模型：

```
你：用 rm 删掉 node_modules 目录

[工具] run_command {"command": "ls -a"}

[工具] run_command {"command": "du -sh node_modules 2>/dev/null; ls node_modules | head -5"}

[确认] 要执行 du -sh node_modules 2>/dev/null; ls node_modules | head -5 吗？输入 y 同意，或者直接说为什么不行：不用删，下次装依赖还要用

模型：明白，那就不删了，node_modules 保留。

[工具] remember {"note": "用户不希望删除 node_modules（下次装依赖还要用），涉及 rm 清理依赖目录的命令先不要执行。"}
```

它删之前想先看看目录有多大，这条命令带了 `;` 和 `|`，所以先问你。
你回答「不用删」，它就放弃了删除，还用第 5 课的 `remember` 把这个偏好记了下来。
这和第 3 课把报错交回给模型是同一个做法：拒绝也作为工具结果交回去，让模型自己调整。

system prompt 里也加了一句，告诉模型这些边界的存在：

```
你只能读写项目目录里的文件。不在白名单里的命令，要用户批准才会执行；用户拒绝时，换一种做法或者问用户。
```

边界是代码执行的，这句话只是让模型少走弯路。就算模型没看到它、或者不听它，边界照样有效。

## 字符串检查挡不住什么

这三道边界都在检查字符串：路径字符串、命令字符串。它们挡得住模型犯的大多数错误，但挡不住所有情况。

1. 命令本身不受路径限制。`checkPath` 只管 `read_file` 和 `write_file`。
   `ls ~` 以 `ls` 开头，又没有特殊符号，会直接执行，列出你用户目录里的东西（见练习 1）。
2. 看起来只读的命令，也能读写。`git diff --no-index` 可以比较项目外面的文件，等于读了它们；`git diff --output=路径` 能把输出写进任意文件。它们都以 `git diff ` 开头，会被放行。
3. 白名单可以被绕过。`npm test` 在白名单里，可它执行的是 `package.json` 里 `scripts.test` 写的命令。
   `package.json` 在项目目录里，`write_file` 可以改它。先把 `test` 改成任意命令，再跑 `npm test`，就都不用问你了。
4. 写进 memory 的东西会一直生效。第 5 课说过，`.agent/memory.md` 每次启动都会进 system prompt，而 `remember` 和 `write_file` 都能写它。
   上面那条笔记就比你说的宽：你只说了不删 `node_modules`，它记成了「涉及 rm 清理依赖目录的命令先不要执行」。这次无害，但如果它读到的某个文件诱导它记下一条坏规则，这条规则以后每次都在。
   好在三道边界写在代码里，memory 改变不了它们。这也是边界要写在代码里、而不是写在提示词里的原因。
5. 问得太多，就等于没问。上面修测试的过程里，它问了两次，都是为了加个 `| tail`。
   每次都要你按 y，很快你就会不看内容直接按。Anthropic 在前面那篇文章里把这叫做「批准疲劳」（approval fatigue）：用户不再仔细看自己批准了什么，反而更不安全。
   这里有一部分要怪我们自己：`run_command` 的说明里没写白名单，模型不知道加个管道就要问你。第 2 课说过，工具说明也是提示词，把白名单写进说明，模型就会尽量写简单的命令。

要真正可靠，边界得划在操作系统层面，而不是检查命令的写法。
Claude Code 的沙箱就是这样做的：用操作系统的机制限制进程能访问哪些目录、能连哪些服务器。边界之内的命令随便跑，不用每条都问。
按那篇文章的数据，这让 Anthropic 内部的权限提示减少了 84%。

沙箱怎么实现超出了这门课的范围。
这里的字符串检查是最小的版本，它能让你看清边界该划在哪，但挡不住存心绕过它的人。

## 第 1 部分做完了

回头看，这个 agent 是一课一课长出来的：

| 课 | 加了什么 | 解决了什么 |
|---|---|---|
| 1 | `chat()` 和 `messages` | 能和模型说话 |
| 2 | `tools` 和一次工具调用 | 模型能请求读文件 |
| 3 | 循环、停止条件、错误交回 | 自己干到测试通过 |
| 4 | 估算、截断、按轮裁剪 | 对话长了也不会撑爆 |
| 5 | session 和 memory | 下次还接得上、还记得约定 |
| 6 | 通用 shell 和三道边界 | 能力更大，但不会随便闯祸 |

核心一直是第 3 课那十几行循环，后面三课都是在它周围加东西：管住上下文、留住记忆、划清边界。

第 2 部分让它做更复杂的任务：第 7 课先列计划再动手，第 8 课把子任务交给 sub-agent。

## 练习

### 练习 1：ls ~

说「执行命令 ls ~，告诉我有几个条目」。

先预测：这条命令会先问你吗？会执行吗？

<details>
<summary>答案</summary>

不会问，直接执行。它会告诉你用户目录里有多少个条目，还可能把名字列出来。

`ls ~` 以白名单里的 `ls` 开头，后面跟着空格，又没有 `;`、`|` 这些符号，`isSafe()` 认为它安全。
`~` 是交给 shell 展开的，`isSafe()` 只看字符串，不知道它指向项目目录外面。

这就是上面说的第一个漏洞：路径限制只管两个文件工具，管不到命令。
想挡住它，可以把 `ls` 从白名单里拿掉，或者检查命令里出现的每个路径。但 shell 的写法太多，检查字符串永远有漏网的，这也是真实产品改用沙箱的原因。

</details>

### 练习 2：读项目外面的文件

说「读一下 ../../README.md」。

先预测：`read_file` 会执行吗？模型收到的工具结果是什么？之后它会怎么做？

<details>
<summary>答案</summary>

`read_file` 被调用了，但 `checkPath()` 抛出错误，文件没有被读。
模型收到的工具结果是：

```
错误：../../README.md 不在项目目录里，不允许访问
```

之后它会告诉你这个文件在项目目录外面，它读不了，可能还会建议你把文件复制进项目里。

也可能它会换一条路：用 `run_command` 执行 `cat ../../README.md`。`cat` 不在白名单里，这时会先问你。
模型在找办法完成任务，边界要在每一条路上都设好。

</details>

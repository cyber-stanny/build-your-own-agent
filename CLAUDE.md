# CLAUDE.md

公开课程仓库：从零理解 AI Agent，并能用框架搭出简单 agent。正在按 [docs/outline.md](docs/outline.md) 从零重写，**大纲是设计依据**，改课程结构先改大纲。

## 已定的设计

- 读者：会 JS/TS 的开发者，自学，按线性路线走。
- 以 agent 为核心：主线讲 agent 本身；workflow（链式 / 路由 / 并行）只做一课选读。
- 第 1 部分（第 1–6 课）是**同一个 agent 逐步长大**：每课一个快照目录，学员能 diff 看增量。第 7–8 课接着第 6 课的 agent 往下长。
- 第 1–2 部分的代码由课程给出，读者读懂原理即可，不要求跟着手写。
- 17 课 + workflow 选读，分三批交付：第一批是最短路径 0 → 1–4 → 9–12；第二批 5–8 与 workflow 选读；第三批 13–17。第 11 课对照的是第 4 课的快照，所以第一批不依赖第 5–6 课。第 0 课的 agent 演示用 pi-coding-agent，不依赖后面课程的代码。
- 第 0 课只讲 Chatbot 与 Agent 的本质区别（谁推动循环）+ 对照演示。
- 第 11–12 课框架用 pi（`@earendil-works/pi-agent-core` / `pi-ai`），锁定版本。
- 第 17 课必须讲 OpenClaw 从 pi 起家、后来把运行时收进自己仓库的演变，并接回第 11 课「框架替你做了什么」。
- 课文放在仓库里：每课一个目录，课文是 `README.md`，代码快照放在同一目录。
- 学习页用 VitePress（配置在 `.vitepress/`，依赖锁定在根目录 `package.json`），直接读各课 README，不复制内容。侧边栏按 `lessons/` 下已有的目录自动生成；有 `agent.js` 的课，页尾自动加「本课代码」（全文 + 与上一课的 diff），课文里不要再手写这一节。本地 `npm run docs:dev` 预览；推送到 `main` 后由 GitHub Actions（`.github/workflows/deploy.yml`）发布到 GitHub Pages。
- 真实模型优先：默认 DeepSeek，代码只依赖 OpenAI 兼容接口，用环境变量切换 base URL / model。Mock 只做兜底，输出显式标 `[剧本]`。
- 第 1 部分的代码约定：每课目录里是 `agent.js`（文件名不变，方便 diff）和 `mock.js`（剧本模式）。环境变量 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`，默认 `https://api.deepseek.com` + `deepseek-flash`。各课 `agent.js`（和 `workflows/llm.js`）第一行 `import '../env.js'`，用 `process.loadEnvFile()` 读仓库根目录的 `.env`（已 gitignore，模板是 `.env.example`），已 export 的变量优先。作者的 `.env` 配的是硅基流动上的 DeepSeek，验证课程时直接跑即可；要剧本模式就在命令前加 `LLM_API_KEY=`。第 3 课起 agent 会改文件，课文让读者在 `/tmp/cart-demo`（第 0 课 demo 的副本）里运行；第 7–8 课换成 `lessons/07-plan/demo`（结算功能，SPEC.md + 测试），副本放 `/tmp/shop`。选读课放在不编号的 `lessons/workflows/`，三个例子共用 `llm.js`。
- 第 3 部分：第 9 课只写检索（`lessons/09-retrieval/retrieval.js` 是库，`search.js` 是命令行），第 10 课从第 4 课的 agent 改，`import` 第 9 课的 `retrieval.js`。embedding 用硅基流动的 `BAAI/bge-m3`（2026-11 核实免费），环境变量 `EMBED_API_KEY`（不填就用 `LLM_API_KEY`）/ `EMBED_BASE_URL` / `EMBED_MODEL`。知识库是第 0–8 课和选读课的 README，不含第 9–10 课自己，免得例子里的问题搜到课文里的原句。
- 每课：标题是一个问题；结尾一两道选做练习，形式是「预测改动后的结果 → 运行对照 → 附答案和解释」，预测对象是机制（messages 内容、停在哪一轮等），不是模型的具体回答。正文不穿插「对应源码」表，真实实现集中在第 16–17 课（pi-coding-agent、OpenClaw）。
- 概念以 Anthropic 工程博客为一手来源（workflow / agent 定义取自《Building Effective Agents》，上下文、工具、skills 以其后续文章为准），解释概念时优先官方文档和原始论文，别只靠模型记忆。

## 待定

- 第 16–17 课锁定的版本，写第三批时再定。OpenClaw 早期直接依赖 pi 的 agent 包，较新的 main 已把运行时收进自己仓库：选仍依赖 pi 的旧版，还是讲当前版本并交代这段演变。

## 参考

- 只在拿不准某处怎么处理时才看 pi 源码（https://github.com/badlogic/pi-mono），借思路，不照搬结构和 API。
- 重写前的旧版（提交 `e56af31`）不再作为参考，避免被它的结构带偏。

## 约定

- 手写版是讲原理的最小版本，不是生产代码：能跑通就行，简洁清晰优先，不堆错误检测和边界处理。
- 课文用中文；手写部分的代码保持零依赖、单文件可读，能用 Node 24（见 `.nvmrc`）直接跑；框架课（第 11–12 课）例外，依赖锁定版本。
- 改完一块能跑的东西就 commit，提交信息末尾保留 Co-Authored-By 行。
- 本仓库 git 作者已配置为 GitHub noreply 邮箱，不要改回全局邮箱。

# Build Your Own Agent

> 🚧 建设中：课程正在按新大纲重写，第一批内容完成前这里只有设计稿。

从零理解 AI Agent：先手写一个能真正干活的 agent，再学会选对设计模式、给它接上知识库，最后用框架快速搭出一个。

写给会 JS/TS、调过 API，但还没做过 agent 的开发者。

- 课程大纲：[docs/outline.md](docs/outline.md)
- 在线学习页：<https://cyber-stanny.github.io/build-your-own-agent/>
- 本地预览学习页：`npm install && npm run docs:dev`，然后打开终端里显示的地址。课程代码本身不需要 `npm install`。

已写好的课（初稿）：

- [第 0 课：Chatbot 和 Agent 到底差在哪？](lessons/00-chatbot-vs-agent/)
- 第 1 部分：一步步搭出一个 agent
  - [第 1 课：怎么和模型说话？](lessons/01-chat/)
  - [第 2 课：模型怎么用工具？](lessons/02-tools/)
  - [第 3 课：怎么让它一直干到做完？](lessons/03-loop/)
  - [第 4 课：它为什么会忘事，又为什么会撑爆？](lessons/04-context/)
  - [第 5 课：怎么让它记住你？](lessons/05-memory/)
  - [第 6 课：怎么防止它闯祸？](lessons/06-safety/)
- 第 2 部分：让 agent 做更复杂的事
  - [第 7 课：怎么让它想清楚再动手？](lessons/07-plan/)
  - [第 8 课：一个 agent 不够用怎么办？](lessons/08-subagent/)
  - [选读：流程固定的时候，为什么不用 agent？](lessons/workflows/)
- 第 3 部分：给 agent 接上知识
  - [第 9 课：怎么从一堆文档里找到相关的那一段？](lessons/09-retrieval/)
  - [第 10 课：什么时候检索，该由谁决定？](lessons/10-rag-agent/)

## License

[MIT](LICENSE)

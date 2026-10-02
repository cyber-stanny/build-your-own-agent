# CLAUDE.md

公开课程仓库：从零理解 AI Agent，并能用框架搭出简单 agent。正在按 [docs/outline.md](docs/outline.md) 从零重写，**大纲是设计依据**，改课程结构先改大纲。

## 已定的设计

- 读者：会 JS/TS 的开发者，自学，按线性路线走。
- 第 1 部分（第 1–6 课）是**同一个 agent 逐步长大**：每课一个快照目录，学员能 diff 看增量。
- 18 课分三批交付；第一批是最短路径 0 → 1–3 → 7 → 11–14。
- 真实模型优先：默认 DeepSeek，代码只依赖 OpenAI 兼容接口，用环境变量切换 base URL / model。Mock 只做兜底，输出显式标 `[剧本]`。
- 每课：标题是一个问题；结尾有带验收标准的练习。正文不穿插「对应源码」表，真实实现集中在第 18 课。
- 概念分类以 Anthropic《Building Effective Agents》为一手来源，解释概念时优先官方文档和原始论文，别只靠模型记忆。

## 待定

- 第 11 课的 embedding 服务（DeepSeek 没有 embedding 接口）。
- 第 13–14 课的框架选型，等第 1–3 课手写版成形后再定。
- 课文形态：仓库 README 还是文档站点。

## 旧素材

重写前的旧版（mini-agent / patterns / case-study 脱敏快照）已从工作区移除，保存在提交 `e56af31`：`git show e56af31:<路径>`。只当素材，不照搬结构。

## 约定

- 课文用中文；代码保持零依赖、单文件可读，能用 Node 20.11+ 直接跑。
- 改完一块能跑的东西就 commit，提交信息末尾保留 Co-Authored-By 行。
- 本仓库 git 作者已配置为 GitHub noreply 邮箱，不要改回全局邮箱。

# 第 9 课：怎么从一堆文档里找到相关的那一段？

前面的 agent 只知道两类东西：模型训练时学到的，和它自己用工具读到的。
可很多问题的答案在你自己的文档里：公司的内部规范、产品手册、一门课的课文。模型没见过这些，也不知道该读哪个文件。

最直接的办法是把文档全塞进上下文。第 4 课说过这样做的代价：贵，而且 token 越多，模型越抓不住重点。
另一个办法是先找出和问题相关的那几段，只把它们交给模型。这一步叫检索。

这一课只写检索，不写 agent。
知识库用这门课自己的课文：第 0–8 课和选读课。
用自己读过的东西做例子，才能判断找出来的那一段对不对。如果你是从第 4 课直接跳过来的，没读过第 5–8 课也没关系：每一块都带着它所在的课和小节的标题，看标题大致就能判断。
下一课再把检索接到 agent 上。

## 先说一句实话：这门课的课文其实塞得下

Anthropic 在《[Introducing Contextual Retrieval](https://www.anthropic.com/news/contextual-retrieval)》里说：知识库小于 20 万 token（大约 500 页）的话，可以直接整个放进提示词，不需要检索。

这门课的课文一共 5.5 万多个字符，按第 4 课的估算方法，大约 2.3 万 token，远小于这个数。
用它做例子，是因为你熟悉内容，能看出检索结果好不好。真实的知识库往往大得多，几千份文档、几百万 token，就只能靠检索了。

## 跑起来

检索要用一个 embedding 模型，后面会讲它是什么。DeepSeek 没有提供 embedding 接口，这里用硅基流动上的 `BAAI/bge-m3`。写这一课时，它在硅基流动上是免费的（[价格页](https://siliconflow.cn/pricing)）。

如果你的 `.env` 里，`LLM_BASE_URL` 本来就是硅基流动，那什么都不用改，代码会直接用 `LLM_API_KEY`。
如果你的模型用的是 DeepSeek，`LLM_API_KEY` 是 DeepSeek 的 key，硅基流动认不了。这时要去[硅基流动](https://cloud.siliconflow.cn)申请一个 key，在 `.env` 里加一行：

```bash
EMBED_API_KEY=你的硅基流动key
```

想换别的 embedding 服务，再填 `EMBED_BASE_URL` 和 `EMBED_MODEL`，接口格式和 OpenAI 的 `/embeddings` 一样就行。
没有可用的 embedding key 时，代码会改用剧本模式的假 embedding，开头会打印一行 `[剧本]` 提醒你。

在仓库根目录运行：

```bash
node lessons/09-retrieval/search.js "怎么不让 AI 乱删我电脑上的东西"
```

```
[索引] 切成了 137 块，正在用 BAAI/bge-m3 算 embedding……
[索引] 存进了 lessons/09-retrieval/index.json
问题：怎么不让 AI 乱删我电脑上的东西

向量检索：
1. 0.607  06-safety#9  第 6 课 > 边界三：其他命令先问你
   它删之前想先看看目录有多大，这条命令带了 `;` 和 `|`，所以先问你。 你回答「不用删」，它就放弃了删除，还用第 5……
2. 0.590  04-context#11  第 4 课 > 按完整的轮次裁掉旧对话
   ……
3. 0.571  04-context#9  第 4 课 > 截断太长的工具结果
   ……

关键词检索（BM25）：
1. 10.193  00-chatbot-vs-agent#9  第 0 课 > 这个 agent 由哪几块组成
   ……
2. 8.220  01-chat#2  第 1 课 > 跑起来
   ……
3. 7.984  05-memory#6  第 5 课 > memory：把结论存下来
   ……

合起来（RRF）：
1. 0.031  06-safety#9  第 6 课 > 边界三：其他命令先问你
   ……
```

第一次运行会先建索引，要几秒钟。之后再运行，直接读 `index.json`。

同一个问题，三种检索方式各给出前 3 名。每一行是：分数、块的编号、它在哪一课的哪一节。
分数越高越相关，但三种方式的分数不是一个尺度，不能互相比。向量检索的分数每次运行可能有千分之几的差别，不用在意。

代码分两个文件：[retrieval.js](retrieval.js) 是检索的全部实现，下一课的 agent 也直接用它；[search.js](search.js) 只负责读命令行参数、打印结果。

没有任何 key 时也能跑，这时 embedding 由 [mock.js](mock.js) 里的字符统计代替，结果开头会标 `[剧本]`。它只看用字像不像，看不懂意思，只能用来把流程跑通。

## 检索分两半：事先建索引，提问时查

前面那篇文章里，把这种做法（RAG，检索增强生成）分成两半：

```mermaid
flowchart LR
  subgraph 事先做一次
    A[文档] --> B[切块] --> C[每块算 embedding] --> D[(索引)]
  end
  subgraph 每次提问
    Q[问题] --> E[问题算 embedding] --> F[和每一块比相似度] --> G[取最相关的几块]
  end
  D --> F
```

1. 事先：把文档切成一块一块，通常每块不超过几百 token；用 embedding 模型把每一块变成一个向量；存起来。
2. 提问时：把问题也变成向量，找出和它最接近的那几块。

找到以后，把这几块放进给模型的提示词里，就是下一课的事了。

## 切块

```js
const MAX_CHUNK = 600; // 一块最多多少个字符

function chunkDoc({ dir, text }) {
  // 1. 按 ## 和 ### 小节切开，``` 里面的 # 不算标题
  // 2. 小节太长，再按空行切成几段，每块尽量不超过 MAX_CHUNK 个字符
  // 3. 每一块记下它在哪一课、哪一节
}
```

完整代码在 `retrieval.js` 里，三十来行。几个细节：

1. 先按小节切。小节是作者自己划分的，一节通常只讲一件事，比按固定字数切更不容易把一个意思拆成两半。
2. 小节太长再按空行切，攒到 600 个字符左右就切一刀。代码块里也有空行，所以在 ``` 里面的时候不切。
   所以 600 不是硬上限：一段很长的代码、或者一大段不带空行的文字，会整个留在一块里。137 块里有 9 块超过 600 个字符，最长的一块是第 7 课那段 1395 个字符的运行记录。
3. 「## 练习」这种下面紧跟着「### 练习 1」、自己什么内容都没有的标题，并进下一节，不单独成块。

切出来 137 块，平均每块 400 个字符左右。

块切多大，没有标准答案。切小了，一块话说不完整，「它」「这一步」不知道指什么；切大了，一块里混着好几件事，和问题相关的那一句被其他内容冲淡了。
前面那篇文章也提醒，块的大小、在哪里切、相邻的块要不要重叠，都会影响检索效果。

还有一个问题是，块离开了原文，就不知道自己在说什么了。文章里举了一个例子：一块写着「公司的营收比上个季度增长了 3%」，可单看这一块，不知道是哪家公司、哪个季度。
他们的办法是在每一块前面加一段说明上下文的话，再去算 embedding 和建关键词索引，叫 Contextual Retrieval。那段话是用模型逐块生成的。

我们用一个最省事的版本：在每块前面加上它所在的课和小节的标题。

```js
function contextOf(chunk) {
  return `${chunk.title} > ${chunk.heading}\n${chunk.text}`;
}
```

## embedding：把一段话变成一串数字

embedding 模型做的事情是：输入一段文字，输出一个固定长度的向量，也就是一串数字。`bge-m3` 输出的是 1024 个数。

这些数字单看没有意义。有意义的是向量之间的方向：意思相近的两段话，算出来的向量方向也接近，哪怕它们用的字完全不同。
「怎么不让 AI 乱删我电脑上的东西」和「它删之前想先看看目录有多大……所以先问你」几乎没有相同的词，可向量检索把它排在了第一。

调用方式和第 1 课调模型很像，也是一个 HTTP 请求，只是地址换成了 `/embeddings`，返回的是向量而不是文字：

```js
const res = await fetch(`${EMBED_BASE_URL}/embeddings`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${EMBED_API_KEY}` },
  body: JSON.stringify({ model: EMBED_MODEL, input: texts.slice(i, i + BATCH) }),
});
const data = await res.json();
vectors.push(...data.data.map((d) => d.embedding));
```

一次请求可以送一批文字，这里每批 32 块，137 块分 5 次请求。

`bge-m3` 是北京智源研究院发布的开源模型。按它的[模型说明](https://huggingface.co/BAAI/bge-m3)，它支持 100 多种语言，一次最多能处理 8192 个 token 的输入。

### 比较两个向量：余弦相似度

```js
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / Math.sqrt(na * nb);
}
```

余弦相似度衡量两个向量的方向有多接近，范围是 -1 到 1，越接近 1 越像。

向量检索就是：把问题变成向量，和索引里的 137 个向量逐个算余弦相似度，取最高的几个。

```js
export async function vectorSearch(index, query, k = 4) {
  const [q] = await embed([query]);
  return index.chunks
    .map((chunk) => ({ chunk, score: cosine(q, chunk.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
```

137 个向量，逐个算一遍很快。几百万个的时候就不行了，那时要用专门的向量数据库，它们用近似的算法，只比一部分向量。原理还是一样的。

### 索引存在一个 JSON 文件里

块和向量都算好以后，存进 `index.json`，3MB 左右。它已经写进了 `.gitignore`，不会被提交。

```js
export async function loadIndex({ rebuild = false } = {}) {
  if (!rebuild && fs.existsSync(INDEX_FILE)) {
    const index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    if (index.model === EMBED_MODEL) return index;
  }
  // 切块，算 embedding，写进 index.json
}
```

索引里记着它是用哪个 embedding 模型算的。换了模型，比如从剧本模式换成真的 `bge-m3`，就自动重建：不同模型算出来的向量没法放在一起比较。
课文改了，就加 `--rebuild` 手动重建。

## 关键词检索：BM25

向量检索按意思找。另一种老办法是按字面找：问题里的词，在哪一块里出现得多，哪一块就相关。

第一步是把文字切成词。英文有空格，中文没有，这里用 Node 自带的 `Intl.Segmenter`：

```js
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
function words(text) {
  return [...segmenter.segment(text.toLowerCase())]
    .filter((s) => s.isWordLike)
    .flatMap((s) => s.segment.split('.'))
    .filter(Boolean);
}
```

「模型偷懒、活没干完就收工」会被切成「模型 | 偷懒 | 活 | 没 | 干完 | 就 | 收工」。

它会把 `fs.realpathSync` 这种带点的写法当成一个词，所以再按点切一次。不切的话，搜 `realpathSync` 一块也搜不到（见练习 1）。关键词检索好不好用，很大程度取决于词切得对不对。

然后给每一块打分。这里用的是 BM25，搜索引擎里很常用的一种算法：

```js
score += idf[t] * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.length) / avgLen)));
```

公式不用记，意思是三条：

1. 问题里的词，在这一块里出现得越多（`tf`），分越高，但多到一定程度就不再明显增加；
2. 这个词在整个知识库里越少见（`idf`），越能说明问题，分越高。「的」「是」到处都有，几乎不加分；`total_tokens` 只在一两块里出现，一出现就加很多；
3. 块越长，同样的出现次数分越低（`d.length / avgLen`），免得长块占便宜。

`k1` 和 `b` 是两个调节参数，用的是常见的默认值 1.2 和 0.75。

## 两种检索各适合什么

搜一个代码里的名字：

```
问题：total_tokens

向量检索：
1. 0.562  04-context#6  第 4 课 > 估算 token
2. 0.558  08-subagent#11  第 8 课 > 更贵
3. 0.557  04-context#5  第 4 课 > 估算 token

关键词检索（BM25）：
1. 5.369  08-subagent#11  第 8 课 > 更贵
```

`total_tokens` 只在第 8 课「更贵」那一节出现过。关键词检索只返回了这一块，而且排第一。
向量检索把它排在第二，第一是第 4 课的「估算 token」。那一节讲的也是 token，意思上沾边，却没有出现过 `total_tokens`。

再回头看开头那个问题，「怎么不让 AI 乱删我电脑上的东西」。关键词检索的第一名是第 0 课的一张表，因为表里有一行「不会乱删你的文件」；第二名是第 1 课的「跑起来」，跟这个问题毫无关系。
真正讲这件事的第 6 课「边界三」，用的词是「删除」「先问你」，和问题里的字面对得不多，关键词检索只把它排在第 8。

前面那篇文章也是这么总结的：embedding 模型擅长捕捉语义关系，但可能漏掉关键的精确匹配；BM25 用字面匹配找词和短语，对带唯一标识或专业术语的查询特别有效。

还有一个差别：向量检索永远会返回 k 个结果。问一个课文里根本没讲的问题，比如「Kubernetes 集群怎么部署」，它照样返回 3 块，第一名是第 1 课的「跑起来」，0.482 分。
关键词检索只返回真的包含问题里的词的块。这个问题里有「怎么」，它也返回了 3 块，分数都不到 0.5；问题里的词要是课文里一个都没有，它就返回空。

分数低可以提醒你结果不可靠：前面那些对题的结果，向量检索的分数大多在 0.6 以上。可多低算不相关，没有统一的线，换一个 embedding 模型就变了。

## 合起来

两种检索的长处正好互补，那就两种都查，再把结果合在一起。

难点是两边的分数不是一个尺度：这里的余弦相似度大多在 0.4 到 0.8 之间，BM25 的分可以是 5 也可以是 15。
倒数排名融合（Reciprocal Rank Fusion，RRF）的办法是干脆不看分数，只看名次：

```js
export async function hybridSearch(index, query, k = 4) {
  const lists = [await vectorSearch(index, query, 20), keywordSearch(index, query, 20)];
  const scores = new Map();
  for (const list of lists) {
    list.forEach(({ chunk }, rank) => {
      const entry = scores.get(chunk.id) ?? { chunk, score: 0 };
      entry.score += 1 / (60 + rank + 1);
      scores.set(chunk.id, entry);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, k);
}
```

两边各取前 20 名。一块在某一边排第 r 名，就加 `1 / (60 + r)` 分。两边都排得靠前的块，加两次，自然排在最前面。
60 是这个方法在[原论文](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf)里用的常数，它让第 1 名和第 5 名的差距不至于太大。

开头那个问题合起来的第一名，是第 6 课「边界三」。它在向量检索里排第 1，在关键词检索里排第 8，得分是 `1/61 + 1/68 ≈ 0.031`。只在一边排第 1 的块，得分是 `1/61 ≈ 0.016`，比它低一半。

```
问题：模型偷懒、活没干完就收工，有什么办法

向量检索：
1. 0.650  03-loop#10  第 3 课 > 练习 1：只给它 3 次机会
2. 0.645  03-loop#6  第 3 课 > 什么时候停
3. 0.626  07-plan#8  第 7 课 > 它说做完了，不一定做完了

关键词检索（BM25）：
1. 7.504  05-memory#12  第 5 课 > 记错了怎么办：现在没办法
2. 6.343  03-loop#5  第 3 课 > 把 if 换成循环
3. 6.178  07-plan#8  第 7 课 > 它说做完了，不一定做完了

合起来（RRF）：
1. 0.032  07-plan#8  第 7 课 > 它说做完了，不一定做完了
2. 0.032  03-loop#6  第 3 课 > 什么时候停
3. 0.030  03-loop#5  第 3 课 > 把 if 换成循环
```

最对题的是第 7 课「它说做完了，不一定做完了」。它在两边都只排第 3，合起来却排到了第一。
第二名第 3 课「什么时候停」也是两边都有：向量检索第 2，关键词检索第 5。两块的得分是 0.03175 和 0.03151，打印出来都是 0.032，第 7 课只是险胜。
关键词检索的第一名「现在没办法」，只是因为字面上有「办法」两个字；它在向量检索里排不进前列，合起来就掉了下去。

前面那篇文章的实验里，在向量检索之外再加上 BM25（两者都加了上下文说明），检索失败率降低了 49%；再加一步重排序，降低了 67%。重排序是用另一个模型把初步找出的几十块重新打分，这一课没有做。
`bge-m3` 的模型说明里推荐的流程也是：混合检索加重排序，最典型的混合就是 embedding 检索加 BM25。

下一课的 agent 用的就是 `hybridSearch`。

## 练习

### 练习 1：不按点切词

把 `retrieval.js` 的 `words()` 里 `.flatMap((s) => s.segment.split('.'))` 这一行删掉，然后运行：

```bash
node lessons/09-retrieval/search.js "realpathSync"
```

先预测：关键词检索能返回几块？合起来的第一名会变吗？

<details>
<summary>答案</summary>

关键词检索一块都返回不了，列表是空的。

`fs.realpathSync` 只在第 6 课「边界一」那一节出现过。`Intl.Segmenter` 把它切成一个词 `fs.realpathsync`，问题里的 `realpathsync` 和它对不上，在 137 块里一次都没出现，每一块的分都是 0，被过滤掉了。

合起来的结果这时就只剩向量检索那一边，排序和向量检索一样，第一名还是第 6 课「边界一」，后面跟着两块不相干的。三块的分数都是 0.016，因为只有一边给它们加分；原来第一名是 0.033。

这一步不用 `--rebuild`：索引里存的是块和向量，关键词是每次查询时现切的。

</details>

### 练习 2：去掉块前面的标题

把 `contextOf()` 改成只返回块本身：

```js
function contextOf(chunk) {
  return chunk.text;
}
```

然后重建索引，再查一个点名了某一课的问题：

```bash
node lessons/09-retrieval/search.js "第 7 课最多打回几次" --rebuild
```

先预测：关键词检索的前 3 名，还都来自第 7 课吗？为什么这次要加 `--rebuild`？

<details>
<summary>答案</summary>

不全是了。加着标题时，关键词检索的前 3 名都是第 7 课的块；去掉以后，第 2 名变成了选读课的「练习 2：多一条勘误」，那一块里有好几处「几次」。

原因是，加了标题，第 7 课的每一块前面都有「第 7 课：怎么让它想清楚再动手？」，问题里的「7」就能给它们加分。去掉以后，只有正文里碰巧提到「第 7 课」的块才有这个词。

向量检索也受了影响：第一名还是「最多打回三次」，但分数从 0.77 左右降到了 0.71 左右，第二名也变成了选读课的那一块。

要加 `--rebuild`，是因为 `contextOf()` 也决定了算 embedding 时用的文字。不重建，索引里还是加着标题算出来的旧向量，只有关键词检索会变。

做完记得改回来，再 `--rebuild` 一次。

</details>

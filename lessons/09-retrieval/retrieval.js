// 第 9 课：怎么从一堆文档里找到相关的那一段？
// 检索的全部代码：读文档、切块、算 embedding、建索引，以及三种检索方式。
// search.js 是命令行入口；第 10 课的 agent 也直接用这个文件。
import '../env.js'; // 读取仓库根目录的 .env，要放在最前面，剧本模式要靠它判断有没有 key
import fs from 'node:fs';
import path from 'node:path';
import { mockEmbed, MOCK_MODEL } from './mock.js';

const EMBED_BASE_URL = process.env.EMBED_BASE_URL ?? 'https://api.siliconflow.cn/v1';
// 没填 EMBED_API_KEY 时，只有模型本来就用硅基流动，才借用 LLM_API_KEY。DeepSeek 的 key 硅基流动认不了。
const sameProvider = (process.env.LLM_BASE_URL ?? '').includes('siliconflow');
const EMBED_API_KEY = process.env.EMBED_API_KEY ?? (sameProvider ? process.env.LLM_API_KEY : undefined);
const EMBED_MODEL = EMBED_API_KEY ? (process.env.EMBED_MODEL ?? 'BAAI/bge-m3') : MOCK_MODEL;
if (!EMBED_API_KEY) {
  console.log('[剧本] 没有可用的 embedding key（.env 里填 EMBED_API_KEY），embedding 用字符统计代替，结果只能演示流程。\n');
}

const LESSONS_DIR = path.resolve(import.meta.dirname, '..');
const INDEX_FILE = path.join(import.meta.dirname, 'index.json');
const MAX_CHUNK = 600; // 一块最多多少个字符
const BATCH = 32; // 一次请求最多算多少块的 embedding

// 知识库：第 0–8 课和选读课的课文。不含第 9–10 课自己，免得例子里的问题直接搜到课文里的原句。
function loadDocs() {
  return fs
    .readdirSync(LESSONS_DIR)
    .filter((dir) => /^0[0-8]-|^workflows$/.test(dir))
    .sort()
    .map((dir) => ({ dir, text: fs.readFileSync(path.join(LESSONS_DIR, dir, 'README.md'), 'utf8') }));
}

// 切块：先按 ## 和 ### 小节切，小节太长再按空行切成几段，每块不超过 MAX_CHUNK 个字符。
// 代码块里也会有空行和 # 开头的行，所以在 ``` 里面的时候都不切，免得把一段代码拆成两半。
function chunkDoc({ dir, text }) {
  const title = text.match(/^# (.+)$/m)[1];
  const sections = [{ heading: title, lines: [] }];
  let inCode = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) inCode = !inCode;
    const h = !inCode && line.match(/^#{2,3} (.+)$/);
    // 上一节只有一行标题（比如「## 练习」下面紧跟着「### 练习 1」），就并进这一节，不单独成块。
    const prev = sections.at(-1);
    const prevIsEmpty = prev.lines.every((l) => !l.trim() || /^#{1,3} /.test(l)) && sections.length > 1;
    if (h && prevIsEmpty) prev.heading = h[1];
    else if (h) sections.push({ heading: h[1], lines: [] });
    sections.at(-1).lines.push(line);
  }

  const chunks = [];
  for (const { heading, lines } of sections) {
    let buffer = '';
    for (const para of lines.join('\n').trim().split(/\n\n+/)) {
      const bufferInCode = (buffer.match(/```/g)?.length ?? 0) % 2 === 1;
      if (buffer && !bufferInCode && buffer.length + para.length > MAX_CHUNK) {
        chunks.push({ heading, text: buffer });
        buffer = '';
      }
      buffer += (buffer ? '\n\n' : '') + para;
    }
    if (buffer) chunks.push({ heading, text: buffer });
  }
  // 每一块都记下它在哪一课、哪一节。算 embedding 时把这两样加在前面，块里的「它」「这一步」才知道说的是什么。
  return chunks.map((chunk, i) => ({ id: `${dir}#${i + 1}`, title, ...chunk }));
}

// 把一批文字变成向量。没有 key 时用剧本里的假 embedding。
async function embed(texts) {
  if (!EMBED_API_KEY) return mockEmbed(texts);
  const vectors = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const res = await fetch(`${EMBED_BASE_URL}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${EMBED_API_KEY}` },
      body: JSON.stringify({ model: EMBED_MODEL, input: texts.slice(i, i + BATCH) }),
    });
    if (!res.ok) throw new Error(`embedding 接口出错：${res.status} ${await res.text()}`);
    const data = await res.json();
    vectors.push(...data.data.map((d) => d.embedding));
  }
  return vectors;
}

// 建索引：切块，给每一块算好 embedding，存进 index.json。只在第一次、或者换了 embedding 模型时做。
export async function loadIndex({ rebuild = false } = {}) {
  if (!rebuild && fs.existsSync(INDEX_FILE)) {
    const index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    if (index.model === EMBED_MODEL) return index;
  }
  const chunks = loadDocs().flatMap(chunkDoc);
  console.log(`[索引] 切成了 ${chunks.length} 块，正在用 ${EMBED_MODEL} 算 embedding……`);
  const vectors = await embed(chunks.map(contextOf));
  chunks.forEach((chunk, i) => (chunk.vector = vectors[i]));
  const index = { model: EMBED_MODEL, chunks };
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index));
  console.log(`[索引] 存进了 ${path.relative(process.cwd(), INDEX_FILE)}`);
  return index;
}

// 算 embedding 和关键词时用的文字：块的内容，前面加上它在哪一课、哪一节。
function contextOf(chunk) {
  return `${chunk.title} > ${chunk.heading}\n${chunk.text}`;
}

// ---------- 向量检索 ----------

// 余弦相似度：两个向量方向越接近，值越接近 1。
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / Math.sqrt(na * nb);
}

export async function vectorSearch(index, query, k = 4) {
  const [q] = await embed([query]);
  return index.chunks
    .map((chunk) => ({ chunk, score: cosine(q, chunk.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// ---------- 关键词检索（BM25） ----------

// 中文没有空格，用 Node 自带的 Intl.Segmenter 按词切开。
// 它会把 fs.realpathSync 这样带点的写法当成一个词，所以再按点切一次，搜 realpathSync 才搜得到。
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
function words(text) {
  return [...segmenter.segment(text.toLowerCase())]
    .filter((s) => s.isWordLike)
    .flatMap((s) => s.segment.split('.'))
    .filter(Boolean);
}

// BM25：一个词在这一块里出现得越多、在整个知识库里越少见，这一块的分就越高。
// 块越长，同样的出现次数分越低，免得长块占便宜。k1 和 b 用的是常见的默认值。
export function keywordSearch(index, query, k = 4) {
  const k1 = 1.2, b = 0.75;
  const docs = index.chunks.map((chunk) => words(contextOf(chunk)));
  const avgLen = docs.reduce((sum, d) => sum + d.length, 0) / docs.length;
  const terms = [...new Set(words(query))];
  const idf = Object.fromEntries(
    terms.map((t) => {
      const n = docs.filter((d) => d.includes(t)).length;
      return [t, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))];
    }),
  );
  return index.chunks
    .map((chunk, i) => {
      const d = docs[i];
      let score = 0;
      for (const t of terms) {
        const tf = d.filter((w) => w === t).length;
        score += idf[t] * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.length) / avgLen)));
      }
      return { chunk, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// ---------- 合起来 ----------

// 两种检索各取前 20 名，按名次合并：在两边排得都靠前的块，合起来也靠前。
// 这叫倒数排名融合（Reciprocal Rank Fusion），只看名次，不用管两边的分数不是一个尺度。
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

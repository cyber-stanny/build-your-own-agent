// 剧本模式：没有 embedding 的 key 时，用一个假的 embedding 代替。
// 做法很简单：把每两个相邻的字当成一个特征，映射到 256 维向量的某一维上，出现一次加 1。
// 它只能看出「用的字像不像」，看不懂意思，所以只能用来把流程跑通，检索结果不代表真正的语义检索。
export const MOCK_MODEL = 'mock-bigram';

if (!(process.env.EMBED_API_KEY ?? process.env.LLM_API_KEY)) {
  console.log('[剧本] 没有读到 EMBED_API_KEY 或 LLM_API_KEY，embedding 用字符统计代替，结果只能演示流程。\n');
}

const DIM = 256;

function hash(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % DIM;
}

export function mockEmbed(texts) {
  return texts.map((text) => {
    const v = new Array(DIM).fill(0);
    const chars = [...text.toLowerCase().replace(/\s+/g, '')];
    for (let i = 0; i < chars.length - 1; i++) v[hash(chars[i] + chars[i + 1])] += 1;
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  });
}

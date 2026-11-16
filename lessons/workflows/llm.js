// 三个例子共用的模型调用：传一段话进去，拿一段文字回来。
// 调的和第 1 课的 chat() 是同一个 /chat/completions 接口，只是每次都是一问一答，不带工具，也不保留历史。
import '../env.js'; // 读取仓库根目录的 .env

const BASE_URL = process.env.LLM_BASE_URL ?? 'https://api.deepseek.com';
const MODEL = process.env.LLM_MODEL ?? 'deepseek-flash';
const API_KEY = process.env.LLM_API_KEY;

if (!API_KEY) console.log('[剧本] 没有读到 LLM_API_KEY（.env 里没有，也没有 export），下面的回复都是预设的，不会调用模型。\n');

export let calls = 0; // 一共调用了几次模型

// mock 是剧本模式下用来代替模型回答的函数。
export async function llm(prompt, { system = '你是一个简洁的助手，用中文回答。', mock }) {
  calls++;
  if (!API_KEY) return `[剧本] ${mock(prompt)}`;
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.choices[0].message.content.trim();
}

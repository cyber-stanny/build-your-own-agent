// 给每课页尾加「本课代码」：agent.js 全文，以及它和上一课 agent.js 的 diff。
// 只在生成页面时追加，README.md 本身不变。
// 默认和前面最近一个有 agent.js 的课比；不是接着上一课往下写的，在 DIFF_BASE 里指定从哪一课改来。
import fs from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';

const LESSONS_DIR = path.resolve(import.meta.dirname, '../lessons');
const REPO = 'https://github.com/cyber-stanny/build-your-own-agent';
const DIFF_BASE = { '10-rag-agent': '04-context' }; // 第 10 课从第 4 课的 agent 改来，不接第 8 课

// 课文的标题：README 的第一行 # 标题。
export function pageTitle(dir) {
  const readme = fs.readFileSync(path.join(LESSONS_DIR, dir, 'README.md'), 'utf8');
  return readme.match(/^# (.+)$/m)[1];
}

// lessons/ 下编了号的课程目录：编号、目录名、标题。选读课（比如 workflows/）不编号，不在这里。
export function lessons() {
  return fs
    .readdirSync(LESSONS_DIR)
    .filter((dir) => /^\d\d-/.test(dir) && fs.existsSync(path.join(LESSONS_DIR, dir, 'README.md')))
    .sort()
    .map((dir) => ({ dir, number: Number(dir.slice(0, 2)), title: pageTitle(dir) }));
}

// 代码块的围栏要比代码里出现过的反引号更长，否则代码里的 ``` 会提前结束代码块。
function fenced(lang, code) {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((s) => s.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${lang}\n${code.trimEnd()}\n${fence}`;
}

function lessonCode(dir) {
  const file = path.join(LESSONS_DIR, dir, 'agent.js');
  if (!fs.existsSync(file)) return '';
  const code = fs.readFileSync(file, 'utf8');
  const lines = code.trimEnd().split('\n').length;
  const all = lessons();
  const index = all.findIndex((l) => l.dir === dir);
  const prev = DIFF_BASE[dir]
    ? all.find((l) => l.dir === DIFF_BASE[dir])
    : all.slice(0, index).reverse().find((l) => fs.existsSync(path.join(LESSONS_DIR, l.dir, 'agent.js')));

  const parts = [
    '## 本课代码',
    `这一课的完整代码是 [agent.js](${REPO}/blob/main/lessons/${dir}/agent.js)，共 ${lines} 行。` +
      `没有 API key 时用到的剧本在 [mock.js](${REPO}/blob/main/lessons/${dir}/mock.js)。`,
  ];
  if (prev) {
    const prevCode = fs.readFileSync(path.join(LESSONS_DIR, prev.dir, 'agent.js'), 'utf8');
    const patch = createTwoFilesPatch(`${prev.dir}/agent.js`, `${dir}/agent.js`, prevCode, code, '', '')
      .split('\n')
      .slice(1) // 去掉开头的 ==== 分隔线
      .join('\n');
    parts.push(`::: details 和${prev.title.split('：')[0]}相比改了什么\n${fenced('diff', patch)}\n:::`);
  }
  parts.push(`::: details agent.js 全文\n${fenced('js', code)}\n:::`);
  return `\n\n${parts.join('\n\n')}\n`;
}

// Vite 插件：在 VitePress 把 Markdown 转成页面之前，往各课 README.md 末尾追加「本课代码」。
// agent.js 改了以后，开发服务器会重新生成用到它的页面。
export function lessonCodePlugin() {
  return {
    name: 'lesson-code',
    enforce: 'pre',
    transform(src, id) {
      const match = id.match(/lessons\/(\d\d-[^/]+)\/README\.md$/);
      if (!match) return;
      const dir = match[1];
      // 本课和上一课的 agent.js 改了，都要重新生成这一页。文件不存在时不能登记，否则开发服务器会报错。
      const index = lessons().findIndex((l) => l.dir === dir);
      for (const l of lessons().slice(0, index + 1)) {
        const file = path.join(LESSONS_DIR, l.dir, 'agent.js');
        if (fs.existsSync(file)) this.addWatchFile(file);
      }
      return src + lessonCode(dir);
    },
  };
}

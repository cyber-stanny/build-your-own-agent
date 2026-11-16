// 学习页配置。站点直接读仓库里的 README.md，不复制内容：
// - 根目录 README.md 是首页，lessons/*/README.md 是各课，docs/outline.md 是大纲；
// - 侧边栏按 lessons/ 下已有的目录自动生成，写好一课就会出现一课；
// - 有 agent.js 的课，页尾自动加「本课代码」：全文和与上一课的 diff（见 lessonCode.mjs）。
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitepress';
import { lessonCodePlugin, lessons, pageTitle } from './lessonCode.mjs';

const REPO = 'https://github.com/cyber-stanny/build-your-own-agent';
const ROOT = path.resolve(import.meta.dirname, '..');

// 课程分组，和 docs/outline.md 的各部分对应。extra 是不编号的选读课，排在这一部分的最后。
const PARTS = [
  { text: '开始之前', from: 0, to: 0 },
  { text: '第 1 部分：一步步搭出一个 agent', from: 1, to: 6 },
  { text: '第 2 部分：让 agent 做更复杂的事', from: 7, to: 8, extra: ['workflows'] },
  { text: '第 3 部分：给 agent 接上知识', from: 9, to: 10 },
  { text: '第 4 部分：用框架快速搭建', from: 11, to: 12 },
  { text: '第 5 部分：让它靠得住', from: 13, to: 15 },
  { text: '第 6 部分：读真实的 agent（选读）', from: 16, to: 17 },
];

function sidebar() {
  const groups = PARTS.map(({ text, from, to, extra = [] }) => ({
    text,
    items: [
      ...lessons()
        .filter((l) => l.number >= from && l.number <= to)
        .map((l) => ({ text: l.title, link: `/lessons/${l.dir}/` })),
      ...extra
        .filter((dir) => fs.existsSync(path.join(ROOT, 'lessons', dir, 'README.md')))
        .map((dir) => ({ text: pageTitle(dir), link: `/lessons/${dir}/` })),
    ],
  })).filter((g) => g.items.length > 0);
  return [{ text: '课程', items: [{ text: '课程大纲', link: '/docs/outline' }] }, ...groups];
}

// 课文里指向代码和目录的相对链接（agent.js、demo/、demo/SPEC.md），在站点上改成 GitHub 的源码链接。
// 指向站点页面的链接（另一课的目录、docs/outline.md）不动，交给 VitePress 处理。
function sourceLinks(md) {
  const render = md.renderer.rules.link_open ?? ((tokens, i, options, env, self) => self.renderToken(tokens, i, options));
  md.renderer.rules.link_open = (tokens, i, options, env, self) => {
    const href = tokens[i].attrGet('href');
    if (href && !/^[a-z]+:|^#|^\//i.test(href)) {
      const target = path.join(path.dirname(env.relativePath), href.split('#')[0]);
      const abs = path.join(ROOT, target);
      const isPage =
        fs.existsSync(path.join(abs, 'README.md')) || (target.endsWith('.md') && !target.split(path.sep).includes('demo'));
      if (!isPage && fs.existsSync(abs)) {
        const kind = fs.statSync(abs).isDirectory() ? 'tree' : 'blob';
        tokens[i].attrSet('href', `${REPO}/${kind}/main/${target.split(path.sep).join('/')}`);
        tokens[i].attrSet('target', '_blank');
      }
    }
    return render(tokens, i, options, env, self);
  };
}

// ```mermaid 代码块交给客户端的 <Mermaid> 组件画图。
function mermaidFences(md) {
  const fence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, i, options, env, self) => {
    if (tokens[i].info.trim() === 'mermaid') {
      return `<Mermaid code="${encodeURIComponent(tokens[i].content)}" />`;
    }
    return fence(tokens, i, options, env, self);
  };
}

// 中文按词切分，搜索才能搜到「上下文」「工具」这样的词。
// 这个函数会被原样序列化到浏览器里执行，所以不能引用函数外面的变量。
function tokenize(text) {
  globalThis.__zhSegmenter ??= new Intl.Segmenter('zh', { granularity: 'word' });
  return [...globalThis.__zhSegmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment);
}

export default defineConfig({
  lang: 'zh-CN',
  title: 'Build Your Own Agent',
  description: '从零理解 AI Agent：先读懂一个能真正干活的 agent，再用框架快速搭出一个。',
  base: '/build-your-own-agent/',
  cleanUrls: true,

  rewrites: {
    'README.md': 'index.md',
    'lessons/:lesson/README.md': 'lessons/:lesson/index.md',
  },
  srcExclude: ['CLAUDE.md', 'CLAUDE.local.md', '**/demo/**', '**/node_modules/**'],

  markdown: {
    config(md) {
      sourceLinks(md);
      mermaidFences(md);
    },
  },
  vite: { plugins: [lessonCodePlugin()] },

  themeConfig: {
    nav: [{ text: '课程大纲', link: '/docs/outline' }],
    sidebar: sidebar(),
    socialLinks: [{ icon: 'github', link: REPO }],
    outline: { level: [2, 3], label: '本页目录' },
    docFooter: { prev: '上一课', next: '下一课' },
    darkModeSwitchLabel: '外观',
    sidebarMenuLabel: '目录',
    returnToTopLabel: '回到顶部',
    search: {
      provider: 'local',
      options: {
        miniSearch: { options: { tokenize }, searchOptions: { tokenize, prefix: true, fuzzy: 0.1 } },
        translations: {
          button: { buttonText: '搜索', buttonAriaLabel: '搜索' },
          modal: { noResultsText: '没有找到相关内容', footer: { selectText: '选择', navigateText: '切换', closeText: '关闭' } },
        },
      },
    },
  },
});

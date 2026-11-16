// 第 9 课的命令行入口：用三种方式检索同一个问题，把结果并排打印出来。
// 用法：node lessons/09-retrieval/search.js "你的问题"
//      加 --rebuild 重新切块、重新算 embedding。
import { loadIndex, vectorSearch, keywordSearch, hybridSearch } from './retrieval.js';

const args = process.argv.slice(2);
const query = args.filter((a) => !a.startsWith('--')).join(' ');
const index = await loadIndex({ rebuild: args.includes('--rebuild') });
if (!query) {
  console.log('用法：node lessons/09-retrieval/search.js "你的问题"');
  process.exit(0);
}

function show(name, results) {
  console.log(`\n${name}：`);
  results.forEach(({ chunk, score }, i) => {
    const preview = chunk.text.replace(/^#+ .*\n+/, '').replace(/\s+/g, ' ').slice(0, 60);
    console.log(`${i + 1}. ${score.toFixed(3)}  ${chunk.id}  ${chunk.title.split('：')[0]} > ${chunk.heading}`);
    console.log(`   ${preview}……`);
  });
}

console.log(`问题：${query}`);
show('向量检索', await vectorSearch(index, query, 3));
show('关键词检索（BM25）', keywordSearch(index, query, 3));
show('合起来（RRF）', await hybridSearch(index, query, 3));

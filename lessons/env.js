// 各课共用：启动时读取仓库根目录的 .env，把里面的 LLM_API_KEY 等变量放进 process.env。
// 已经在终端里 export 过的变量优先，.env 不会覆盖它们。没有 .env 文件就什么也不做。
try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {}

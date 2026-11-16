// 把用户输入的金额字符串转成分，比如 "12.30" 转成 1230。
export function toCents(input) {
  const [yuan, fen = '0'] = input.split('.');
  return Number(yuan) * 100 + Number(fen);
}

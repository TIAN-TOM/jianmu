// 提问框按 UTF-16 长度限制。模板、引号和省略号也计入，不从代理对中间截断。
export const QUESTION_MAX = 500;

export function quoteQuestion(text: string, template: (text: string) => string): string {
  const quote = text.trim().replace(/\s*[\r\n]+\s*/gu, " ");
  const full = template(quote);
  if (full.length <= QUESTION_MAX) return full;
  const limit = QUESTION_MAX - template("…").length;
  let part = "";
  for (const char of quote) {
    if (part.length + char.length > limit) break;
    part += char;
  }
  return template(part.trimEnd() + "…");
}

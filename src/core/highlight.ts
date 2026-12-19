// 搜索命中高亮：把文本按关键词切片，大小写不敏感的包含匹配，和笔记筛选同一套语义。
// 只返回片段不碰 DOM，渲染层用 textContent 加 <mark> 拼，绝不走 innerHTML。
export interface MatchSegment {
  readonly text: string;
  readonly hit: boolean;
}

const normaliseQuery = (query: unknown): string => String(query ?? "").trim().toLowerCase();

/** 整页筛选只需判断是否命中。关键词只处理一次，显示时再切出高亮片段。 */
export function textMatcher(query: unknown): (text: unknown) => boolean {
  const needle = normaliseQuery(query);
  return (text) => needle !== "" && String(text ?? "").toLowerCase().includes(needle);
}

// İ 等字符转小写后会变长。只在长度变化时记录每个小写位置对应的原文起点，避免切到后面的字或半个表情。
function originalOffsets(source: string, lower: string): number[] | null {
  if (source.length === lower.length) return null;
  const offsets: number[] = [];
  let position = 0;
  for (const character of source) {
    const size = character.toLowerCase().length;
    for (let i = 0; i < size; i++) offsets.push(position);
    position += character.length;
  }
  offsets.push(source.length);
  return offsets;
}

// splitMatches("Java 和 javascript", "java")
//   => [{text:"Java",hit:true},{text:" 和 ",hit:false},{text:"java",hit:true},{text:"script",hit:false}]
// 关键词为空或全是空白时，原样返回一个未命中片段；文本也为空时返回空数组。
export function splitMatches(text: unknown, query: unknown): MatchSegment[] {
  const source = String(text ?? "");
  const needle = normaliseQuery(query);
  if (!needle) {
    return source ? [{ text: source, hit: false }] : [];
  }

  const haystack = source.toLowerCase();
  if (!haystack.includes(needle)) {
    return [{ text: source, hit: false }];
  }

  const segments: MatchSegment[] = [];
  const offsets = originalOffsets(source, haystack);
  const original = (i: number) => offsets?.[i] ?? i;
  let cursor = 0;
  while (cursor <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, cursor);
    if (index === -1) break;
    if (index > cursor) segments.push({ text: source.slice(original(cursor), original(index)), hit: false });
    cursor = index + needle.length;
    // 命中一个字符的一部分也要标出整个原字。
    while (offsets && cursor < haystack.length && original(cursor) === original(cursor - 1)) cursor++;
    segments.push({ text: source.slice(original(index), original(cursor)), hit: true });
  }
  if (cursor < haystack.length) {
    segments.push({ text: source.slice(original(cursor)), hit: false });
  }
  return segments;
}

// 片段里是否存在命中：渲染层据此决定走高亮路径还是原样 textContent。
export function hasMatch(segments: readonly MatchSegment[]): boolean {
  return segments.some((segment) => segment.hit);
}

// 阅读时间只计结论、选中的章节文字和随附的摘录。完整模式沿用原目录。
import { evidenceKind } from "../../core/ai/evidence.ts";

export type ReadingTime = 0 | 30 | 180 | 600;

export interface ReadingChapter {
  readonly title: string;
  readonly summary: string;
  readonly key: boolean;
  readonly quote: string;
}

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/** 汉字每分钟 300 字，英文每分钟 200 词。混排分别计数，数字和小数按词计。 */
export function readingSeconds(text: string): number {
  const characters = text.match(cjk)?.length ?? 0;
  const words = text.replace(cjk, " ").match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  return Math.ceil((characters * 2 + words * 3) / 10);
}

// 普通章从首尾和中点开始，再逐层补入间隔中的内容，避免长视频只剩开场。
function timeline(count: number): number[] {
  if (count < 2) return count ? [0] : [];
  const order = [0, count - 1];
  const gaps: [number, number][] = [[0, count - 1]];
  for (const [start, end] of gaps) {
    if (end - start <= 1) continue;
    const mid = Math.floor((start + end) / 2);
    order.push(mid);
    gaps.push([start, mid], [mid, end]);
  }
  return order;
}

/** 每档在上一档基础上继续选取。只返回原目录下标，不重新划分原文或金句的范围。 */
export function readingPlan(chapters: readonly ReadingChapter[], lead: string, target: Exclude<ReadingTime, 0>) {
  const selected = new Set<number>();
  const quotes = new Set<number>();
  let seconds = readingSeconds(lead);
  const rows = chapters.map(({ title, summary, key }) => {
    const kind = evidenceKind(title + " " + summary);
    const priority = kind === "correction" ? 0 : key ? 1 : kind === "condition" ? 2 : 3;
    const text = title + " " + summary;
    return { priority, cost: 1 + readingSeconds(text), text };
  });
  const order = timeline(rows.length).sort((a, b) => {
    const p = rows[a]!.priority;
    return p - rows[b]!.priority || (p === 3 ? 0 : a - b);
  });
  const seen = new Set<string>();
  const addChapters = (limit: number) => {
    for (const i of order) {
      const { text, cost } = rows[i]!;
      if (selected.has(i) || seen.has(text) || seconds + cost > limit) continue;
      selected.add(i);
      seen.add(text);
      seconds += cost;
    }
  };
  const addQuotes = (limit: number) => {
    for (const i of order) {
      const { quote, summary } = chapters[i]!;
      if (!selected.has(i) || !quote || seen.has(quote) || summary.includes(quote)) continue;
      const cost = 1 + readingSeconds(quote);
      if (seconds + cost > limit) continue;
      quotes.add(i);
      seen.add(quote);
      seconds += cost;
    }
  };
  addChapters(30);
  // 旧概览可能没有结论，至少给一章。保留全文，超时也按真实篇幅显示估算值。
  if (!seconds && order.length) {
    const i = order[0]!;
    selected.add(i);
    seen.add(rows[i]!.text);
    seconds = rows[i]!.cost;
  }
  if (target >= 180) addChapters(180);
  if (target === 600) {
    // 给已选章的原话最多留两分钟，余量先补章节。
    addQuotes(Math.min(seconds + 120, target));
    addChapters(target);
    addQuotes(target);
  }
  return { selected, quotes, seconds };
}

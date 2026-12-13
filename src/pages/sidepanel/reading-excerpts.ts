// 从已读字幕里找可回看的段落。不改写字幕，也不把词语相近当成事实核验。
import type { QuotePart } from "../../core/ai/chunking.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";

type Source = Pick<TranscriptSegment, "start" | "text">;
export interface ReadingExcerpt extends QuotePart {
  readonly source: "quote" | "transcript";
}

interface Topic {
  readonly startSec: number;
  readonly title: string;
  readonly summary: string;
}

// 中文按相邻两字，英文按词。每个词在同一段只计一次。
export function readingTerms(text: string): Set<string> {
  const result = new Set<string>();
  const runs = text.toLowerCase().match(/\p{Script=Han}+|[\p{Script=Latin}\p{Number}]+/gu) ?? [];
  for (const run of runs) {
    if (/^\p{Script=Han}/u.test(run)) {
      const chars = [...run];
      for (let i = 1; i < chars.length; i++) result.add(chars[i - 1]! + chars[i]!);
    } else if (run.length >= 4 && !/^(this|that|from|with|have|they|were|will|then|what|when|your|their|into|than)$/.test(run)) {
      result.add(run);
    }
  }
  return result;
}

export function readingExcerpts(
  chapters: readonly Topic[],
  quotes: readonly (readonly QuotePart[])[],
  segments: readonly Source[],
  matching: boolean,
): (ReadingExcerpt | undefined)[] {
  // 仅在完整、同源且时间顺序明确时自动摘取。用完整目录定边界，不能用筛选后的下一章。
  const usable = matching && chapters.every(({ startSec }, i) =>
    Number.isFinite(startSec) && startSec >= 0 && (!i || startSec > chapters[i - 1]!.startSec))
    && segments.every(({ start }, i) => Number.isFinite(start) && (!i || start >= segments[i - 1]!.start));
  let cursor = 0;
  return chapters.map(({ title, summary, startSec }, index) => {
    const end = chapters[index + 1]?.startSec ?? Infinity;
    const existing = quotes[index]?.find(({ quote, timestampSeconds }) =>
      timestampSeconds >= startSec && timestampSeconds < end && quote.trim() && !summary.includes(quote.trim()) && !title.includes(quote.trim()));
    if (existing) return { ...existing, source: "quote" };
    if (!usable) return undefined;

    const words = readingTerms(title + " " + summary);
    let best: ReadingExcerpt | undefined;
    let score = 1;
    while (cursor < segments.length && segments[cursor]!.start < end) {
      const { text, start } = segments[cursor++]!;
      const line = text.trim();
      if (start < startSec || !line || line.length > 360 || summary.includes(line) || title.includes(line)) continue;
      let hits = 0;
      for (const word of readingTerms(line)) if (words.has(word)) hits++;
      if (hits > score) {
        score = hits;
        best = { source: "transcript", quote: line, timestampSeconds: Math.floor(start) };
      }
    }
    return best;
  });
}

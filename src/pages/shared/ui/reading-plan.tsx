// 卡片和侧边栏使用同一份选读计划。切换档位只挑选已有的章节与摘录。
import type { ComponentChildren } from "preact";
import type { QuotePart } from "../../../core/ai/chunking.ts";
import type { LearningAnalysis } from "../../../core/notes/records.ts";
import type { TranscriptSegment } from "../../../core/transcript/segment.ts";
import { trimmedOrEmpty } from "../../../shared/guards.ts";
import { readingExcerpts, type ReadingExcerpt } from "../../sidepanel/reading-excerpts.ts";
import { readingLead, readingPlan, type ReadingTime } from "../../sidepanel/reading-time.ts";
import type { ReadingText } from "../reading-text.ts";
import type { ChapterItem, ChapterListProps } from "./chapter-list.tsx";

export function selectReading({
  time, analysis, videoTitle, chapters, groups, segments, matching, starts, t, render,
}: {
  time: ReadingTime;
  analysis: LearningAnalysis;
  videoTitle: string;
  chapters: readonly ChapterItem[];
  groups: readonly (readonly QuotePart[])[];
  segments: readonly TranscriptSegment[];
  matching: boolean;
  starts: readonly number[];
  t: ReadingText;
  render: (excerpt: ReadingExcerpt) => ComponentChildren;
}): ChapterListProps["reading"] {
  if (!time) return;
  const lead = readingLead(trimmedOrEmpty(analysis.verdict?.summary), trimmedOrEmpty(analysis.verdict?.value));
  const entries = chapters.map((chapter) => ({ ...chapter, summary: chapter.summary ?? "" }));
  const excerpts = time === 600 ? readingExcerpts(entries, groups, segments, matching) : [];
  const plan = readingPlan(entries.map((entry, index) => ({
    ...entry,
    key: starts.includes(entry.startSec),
    quote: excerpts[index]?.quote ?? "",
  })), lead, time, videoTitle);
  const profile = plan.profile ? t.profiles[plan.profile] : null;
  return {
    target: time,
    seconds: plan.seconds,
    indices: plan.indices,
    section: (index) => {
      const name = plan.sections.get(index);
      if (name === "first" || name === "second" || name === "third") return profile?.[name];
      return name && t.sections[name];
    },
    mode: time === 30 ? t.brief : time === 180 ? profile?.label ?? t.overviewRead : t.chronology,
    caption: t.estimate(plan.seconds) + " · " + t.selection(plan.selected.size, chapters.length),
    excerpt: (index, transcriptOnly) => {
      const quote = excerpts[index];
      if (transcriptOnly && quote?.source !== "transcript") return null;
      return quote && plan.quotes.has(index) ? render(quote) : null;
    },
  };
}

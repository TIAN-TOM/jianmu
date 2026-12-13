// 阅读时间只计结论、选中的章节文字和随附的摘录。完整模式沿用原目录。
import { readingTerms } from "./reading-excerpts.ts";
import { readingProfile, readingRole, type Role } from "../../core/ai/video-reading.ts";
import { EXAMPLE_HANT, SCOPE_HANT } from "../../core/ai/evidence-hant.ts";
import { evidenceKind } from "../../core/ai/evidence.ts";

/** 结论和收获是两个独立段落。即使没有句号，也要保留段落边界供去重使用。 */
export function readingLead(summary: string, detail: string): string {
  const first = summary.trim();
  const extra = detail.trim();
  return first && extra && extra !== first ? first + "\n" + extra : first;
}

export type ReadingTime = 0 | 30 | 180 | 600;

export type ReadingSection = Role | "limits" | "points" | "examples" | "context";

function sectionFor(kind: ReturnType<typeof evidenceKind>, key: boolean, text: string): ReadingSection {
  if (kind) return "limits";
  if (key) return "points";
  if (/例如|案例|比如|示例|相比|相反|差异|对比|举例|比较|实测|\b(?:examples?|case stud(?:y|ies)|compared|comparison|versus|for instance)\b/i.test(text) || EXAMPLE_HANT.test(text)) return "examples";
  return "context";
}

export interface ReadingChapter {
  readonly title: string;
  readonly summary: string;
  readonly key: boolean;
  readonly quote: string;
  readonly notice?: string;
}

// 限时阅读也要带上结论成立的前提。只认明确的条件结构，避免把普通问句当限制。
const scope = /只有.{1,60}才|(?:如果|若|当).{1,60}(?:则|时[，,])|否则|反例|不一定|未必|并非所有|不等于|\b(?:provided that|only when|otherwise|counterexample|not necessarily|if .{1,60} then)\b/i;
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
export function readingPlan(chapters: readonly ReadingChapter[], lead: string, target: Exclude<ReadingTime, 0>, videoTitle = "") {
  const profile = readingProfile(videoTitle, chapters.map((chapter) => chapter.title));
  const selected = new Set<number>();
  const quotes = new Set<number>();
  let seconds = readingSeconds(lead);
  // 短档和摘录也受类型影响。教程突出操作，新闻分析留意尚未确认的内容。
  const preferred = profile === "news" ? "third" : profile === "tutorial" || profile === "lesson" ? "second" : "first";
  // 结论里已经完整读过的句子延后。保留原意和标点，只按完整分句匹配，不做模糊删减。
  const sentences = new Set(lead.split(/[。！？!?，；\n]|[.,;]\s+/).map(s => s.trim().replace(/[.]$/, "")));
  // 优先补充和结论有关的条件，不让不相关的「如果」挤掉核心解释。
  const anchors = readingTerms(lead);
  const rows = chapters.map(({ title, summary, key, notice }) => {
    const text = title + " " + summary;
    const explicit = evidenceKind(text);
    const conditional = scope.test(text) || SCOPE_HANT.test(text);
    const shared = conditional || explicit === "condition" ? [...readingTerms(text)].filter(word => anchors.has(word)).length : 0;
    const kind = explicit ?? (conditional && (!anchors.size || shared >= 2) ? "condition" : null);
    const role = profile && readingRole(profile, title, summary);
    const priority = kind === "correction" ? 0 : key ? 1 : kind === "condition" ? 2 : role === preferred ? 3 : role ? 4 : 5;
    const section = kind ? "limits" : role || sectionFor(kind, key, text);
    const body = summary.trim().replace(/[。！？!?.]$/, "");
    const repeated = body.length >= 4 && (sentences.has(body) || summary.trim() === lead.trim());
    return { priority, shared, section, cost: 1 + readingSeconds(text) + readingSeconds(notice ?? ""), text, body, repeated, notice };
  });
  const order = timeline(rows.length).sort((a, b) => {
    const flagged = Number(Boolean(rows[a]!.notice)) - Number(Boolean(rows[b]!.notice));
    if (flagged) return flagged;
    const p = rows[a]!.priority;
    const delta = p - rows[b]!.priority;
    if (delta || p === 5) return delta;
    if (p === 2) return rows[b]!.shared - rows[a]!.shared || a - b;
    return a - b;
  });
  // 同一段摘要在多章重复出现时，先从时间线上为其他内容留位置。
  const unique: number[] = [];
  const later: number[] = [];
  const summaries = new Set<string>();
  for (const i of order) {
    const { priority, repeated, body } = rows[i]!;
    if (priority !== 0 && (repeated || (body.length >= 4 && summaries.has(body)))) later.push(i);
    else unique.push(i);
    if (body) summaries.add(body);
  }
  const candidates = [...unique, ...later];
  const seen = new Set<string>();
  const addChapters = (limit: number, pool = candidates) => {
    for (const i of pool) {
      // 最短档只补一两个可以直接回看的要点，避免小章节铺满首屏。
      if (limit === 30 && selected.size >= 2) break;
      const { text, cost } = rows[i]!;
      // 待核对的比较留在细读和完整目录里，避免短档只留下可疑数字。
      if (limit <= 180 && rows[i]!.notice) continue;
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
  // 有关键限制时，先给最重要的一章和一条边界留位置。有余量再按优先级补。
  const boundary = unique.find((i) => rows[i]!.section === "limits" || (profile === "news" && rows[i]!.section === "third"));
  if (boundary !== undefined && unique[0] !== undefined) addChapters(30, [unique[0], boundary]);
  addChapters(30, unique.length ? unique : candidates);
  // 旧概览可能没有结论，至少给一章。保留全文，超时也按真实篇幅显示估算值。
  if (!seconds && order.length) {
    const i = order[0]!;
    selected.add(i);
    seen.add(rows[i]!.text);
    seconds = rows[i]!.cost;
  }
  if (target >= 180) {
    // 为不同层面的内容各找一条短摘要，避免长教程里步骤挤掉检查方法。
    if (profile) {
      for (const role of ["first", "second", "third"] as const) {
        if ([...selected].some((i) => rows[i]!.section === role)) continue;
        const candidate = unique.find((i) => rows[i]!.section === role && rows[i]!.cost <= 45);
        if (candidate !== undefined) addChapters(180, [candidate]);
      }
    }
    // 目录很长时，让具体例子也有机会进入说明，再用剩余篇幅补齐其他章节。
    const example = unique.find((i) => rows[i]!.section === "examples");
    if (example !== undefined && rows[example]!.cost <= 45) addChapters(180, [example]);
    addChapters(180);
  }
  if (target === 600) {
    // 给已选章的原话最多留两分钟，余量先补章节。
    addQuotes(Math.min(seconds + 120, target));
    addChapters(target);
    addQuotes(target);
  }
  // 只有三分钟档按作用组织。各组内仍按原片顺序，所有跳转和原文边界使用原下标。
  const sections = new Map<number, ReadingSection>();
  const indices = [...selected].sort((a, b) => a - b);
  if (target === 180) {
    const rank = { limits: 0, first: 1, second: 2, third: 3, points: 4, examples: 5, context: 6 };
    indices.sort((a, b) => rank[rows[a]!.section] - rank[rows[b]!.section]);
    let previous: ReadingSection | undefined;
    for (const index of indices) {
      const section = rows[index]!.section;
      if (previous !== section) sections.set(index, section);
      previous = section;
    }
    if (sections.size < 2) sections.clear();
  }
  return { selected, quotes, seconds, indices, sections, profile };
}

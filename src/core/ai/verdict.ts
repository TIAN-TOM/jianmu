// 核心结论：观看星级、给模型的输入和结果校验。
import { inLang, type OutputLang } from "../output-lang.ts";
import { overviewWasShortened, type LearningAnalysis } from "../notes/records.ts";
import { isCoreRole, repeatOnly, type ChapterRole } from "./evidence.ts";
import { unmatchedQuantity } from "./quantities.ts";
import { exceedsLimits, REQUEST_LIMITS } from "./coverage.ts";
import { storedCommentView, type CommentView } from "./comments.ts";
import { watchCriteria, type WatchCriteria } from "./watch-criteria.ts";
import { COVERAGE_HANT, LEGACY_RATINGS_HANT, VERDICT_HANT } from "./verdict-hant.ts";
import { formatTimestamp, startSecondsOf } from "../transcript/segment.ts";

export const VERDICT_STARS = Object.freeze([5, 4, 3, 2, 1] as const);
export type VerdictStars = (typeof VERDICT_STARS)[number];
export type VerdictRating = VerdictStars | "信息不足";

function modelRating(raw: unknown): VerdictRating | "" {
  const value = typeof raw === "string" ? raw.trim() : raw;
  if (value === "信息不足" || value === VERDICT_HANT.unknown) return "信息不足";
  return VERDICT_STARS.find((stars) => value === stars || value === String(stars)) ?? "";
}

const LEGACY_RATINGS: Readonly<Record<string, VerdictRating>> = {
  推荐看: 5,
  可以看: 3,
  可跳过: 1,
  信息不足: "信息不足",
  值得看完整视频: 5,
  可以跳过: 1,
  看概览就够: 2,
  ...LEGACY_RATINGS_HANT,
  [VERDICT_HANT.unknown]: "信息不足",
};

/** 读旧结论时换算星数，存储里的旧值保留原样。 */
export function verdictLabelOf(raw: unknown): VerdictRating | "" {
  if (typeof raw !== "string") return modelRating(raw);
  const label = raw.trim();
  return Object.hasOwn(LEGACY_RATINGS, label) ? LEGACY_RATINGS[label] ?? "" : "";
}

const VERDICT_ZH = { 5: "建议看完", 4: "多处可回看", 3: "按章回看", 2: "读摘要即可", 1: "原片补充不多", unknown: "信息不足" };
const VERDICT_EN = { 5: "Watch in full", 4: "Revisit several parts", 3: "Revisit key moments", 2: "Summary is enough", 1: "Little extra detail", unknown: "Not enough info" };

/** 页面和导出共用的星级短词。 */
export function verdictName(raw: unknown, lang: OutputLang): string {
  const rating = verdictLabelOf(raw);
  if (!rating) return "";
  const names = inLang(lang, VERDICT_ZH, VERDICT_EN, VERDICT_HANT);
  return names[rating === "信息不足" ? "unknown" : rating];
}

/** 写进 Markdown 的星级和短词。 */
export function verdictText(raw: unknown, lang: OutputLang): string {
  const rating = verdictLabelOf(raw);
  const name = verdictName(rating, lang);
  return typeof rating === "number" ? `${"★".repeat(rating)}${"☆".repeat(5 - rating)} ${name}` : name;
}

/** 概览的失败区间，这里只看起止秒数。 */
export interface CoverageGap {
  readonly index?: unknown;
  readonly startSeconds?: unknown;
  readonly endSeconds?: unknown;
  readonly reason?: unknown;
}

/** 旧记录和现行记录对官方总结有两种写法。 */
export function isOfficialVerdict(source: unknown): boolean {
  return source === "official" || source === "official-summary";
}

/** 页面和学习稿共用。把取材范围和数值核对提示放在一起，保留缺段和截断说明。 */
export function coverageNotice(analysis: LearningAnalysis | null | undefined, lang: OutputLang): string {
  if (!analysis) return "";
  const coverage = materialNotice(analysis, lang);
  if (!analysis.verdict?.summary || isOfficialVerdict(analysis.verdict.source)) return coverage;
  const label = unmatchedQuantity(analysis);
  if (!label) return coverage;
  const check = inLang(lang,
    `章节和金句里没找到与「${label}」相符的数值，请核对原片。`,
    `The chapters and quotes don’t contain a value matching “${label}”. Check the video.`,
    COVERAGE_HANT.figure(label),
  );
  return coverage ? coverage + (lang === "en" ? " " : "") + check : check;
}

function materialNotice(analysis: LearningAnalysis, lang: OutputLang): string {
  const verdict = analysis.verdict;
  if (verdict?.truncated === true) return inLang(lang, "结论被截断了，可能不完整。", "The key takeaway was cut short and may be incomplete.", COVERAGE_HANT.verdict);
  if (overviewWasShortened(analysis)) return inLang(lang, "部分章节或金句可能不完整。", "Some chapters or quotes may be incomplete.", COVERAGE_HANT.chapters);
  if (!verdict?.summary || isOfficialVerdict(verdict.source) || !exceedsLimits(analysis, REQUEST_LIMITS)) return "";
  const { chapters, keyQuotes } = REQUEST_LIMITS;
  return inLang(lang,
    `写结论时，简幕从全片选取最多 ${chapters} 章和 ${keyQuotes} 条金句。`,
    `The key takeaway draws on up to ${chapters} chapters and ${keyQuotes} quotes from across the video.`,
    COVERAGE_HANT.selection(chapters, keyQuotes),
  );
}

export interface VerdictInputs {
  chaptersText: string;
  quotesText: string;
  coverageNote: string;
}

/**
 * 告诉结论模型这份概览覆盖了多少：缺块时逐段列出缺失的时间段。
 * 放在用户提示词里而不是系统提示词：系统提示词要全静态才能命中前缀缓存，
 * 逐次变化的缺块信息只能放在用户提示词里。
 */
type CoverageRanges = readonly (CoverageGap | null | undefined)[] | null | undefined;

function spansOf(input: CoverageRanges): string {
  const list: readonly (CoverageGap | null | undefined)[] = Array.isArray(input) ? input : [];
  const ranges = list.filter((range): range is CoverageGap => Boolean(range) && typeof range === "object");
  return ranges
    .map((range) => {
      const start = Math.max(0, Math.floor(Number(range.startSeconds) || 0));
      const end = Math.max(start, Math.floor(Number(range.endSeconds) || start));
      return `${formatTimestamp(start)}–${formatTimestamp(end)}`;
    })
    .join("、");
}

interface Coverage {
  readonly failures?: CoverageRanges;
  readonly truncated?: CoverageRanges;
  readonly selection?: string;
}

function describeCoverage({ failures, truncated, selection }: Coverage): string {
  const missing = spansOf(failures);
  const cut = spansOf(truncated);
  const notices: string[] = [];
  if (missing) notices.push(`不完整。以下时间段生成失败，章节摘要和金句里没有这几段的内容：${missing}。`);
  if (cut) notices.push(`${cut} 的内容可能不完整，不能推断省略的内容。`);
  if (selection) notices.push(selection);
  return notices.join("") || "章节摘要和金句覆盖了全片。";
}

interface VerdictChapter {
  readonly role?: ChapterRole | undefined;
  readonly scope?: string | undefined;
  readonly timestamp?: string;
  readonly title?: string;
  readonly summary?: string;
}

interface VerdictQuote {
  readonly timestamp?: string;
  readonly quote?: string;
}

export interface VerdictAnalysis {
  readonly chapters?: readonly (VerdictChapter | null | undefined)[];
  readonly keyQuotes?: readonly (VerdictQuote | null | undefined)[];
}

/**
 * 把合并好的概览压成结论提示词要的纯文本：每章一行、每条金句一行，
 * 外加覆盖情况（failures 是概览的失败区间）。
 */
export function verdictInputs(
  analysis: VerdictAnalysis | null | undefined,
  coverage: Coverage = {},
): VerdictInputs {
  const chapters: NonNullable<VerdictAnalysis["chapters"]> = Array.isArray(analysis?.chapters) ? analysis.chapters : [];
  const quotes: NonNullable<VerdictAnalysis["keyQuotes"]> = Array.isArray(analysis?.keyQuotes) ? analysis.keyQuotes : [];
  // 章节和金句各占一行，正文里的换行不能凭空造出下一个时间点。
  const inline = (text: string | undefined) => String(text || "").replace(/\s+/g, " ").trim();
  const chaptersText = chapters
    .map((chapter) => {
      const summary = inline(chapter?.summary);
      const mark = isCoreRole(chapter?.role) ? "【主线】" : chapter && repeatOnly(chapter) ? "【复述】" : "";
      const scope = inline(chapter?.scope);
      return `[${inline(chapter?.timestamp)}] ${mark}${inline(chapter?.title)}${summary ? `：${summary}` : ""}${scope ? ` 【口径】${scope}` : ""}`;
    })
    .join("\n");
  const quotesText = quotes
    .map((quote) => `[${inline(quote?.timestamp)}] ${inline(quote?.quote)}`)
    .join("\n");
  return {
    chaptersText,
    quotesText: quotesText || "（无）",
    coverageNote: describeCoverage(coverage),
  };
}

/**
 * 概览里有没有模型生成的章节或金句。只用 B站官方总结写过结论时，
 * 概览只有一条结论、章节和金句都是空的，不能当成「已经有概览」。
 */
export function hasAnalysisContent(analysis: unknown): boolean {
  if (!analysis || typeof analysis !== "object") return false;
  const { chapters, keyQuotes } = analysis as { readonly chapters?: unknown; readonly keyQuotes?: unknown };
  return Boolean(
    (Array.isArray(chapters) && chapters.length) ||
      (Array.isArray(keyQuotes) && keyQuotes.length),
  );
}

interface OfficialPoint {
  readonly content?: unknown;
}

interface OfficialPart {
  readonly title?: unknown;
  readonly timestamp?: unknown;
  readonly points?: unknown;
}

export interface OfficialSummary {
  readonly status?: unknown;
  readonly summary?: unknown;
  readonly outline?: unknown;
}

// 有没有内容看内容本身，不看 status。
export function hasOfficialSummaryContent(officialSummary: OfficialSummary | null | undefined): boolean {
  if (!officialSummary || typeof officialSummary !== "object") return false;
  return Boolean(
    String(officialSummary.summary || "").trim() ||
      (Array.isArray(officialSummary.outline) && officialSummary.outline.length),
  );
}

/**
 * 用 B站官方总结写结论时的输入：全片摘要放第一行，官方提纲每段一行当章节，
 * 格式和 verdictInputs 一样是「[时间戳] 标题：要点；要点」。官方总结没有金句。
 * 覆盖情况写明这是 B站对全片的归纳，放在用户提示词里。
 */
export function officialVerdictInputs(officialSummary: OfficialSummary | null | undefined): VerdictInputs {
  const summary = String(officialSummary?.summary || "").trim();
  const rawOutline = officialSummary?.outline;
  const outline: readonly (OfficialPart | null | undefined)[] = Array.isArray(rawOutline) ? rawOutline : [];
  const lines = summary ? [`全片概述：${summary}`] : [];
  for (const part of outline) {
    const title = String(part?.title || "").trim();
    const rawPoints = part?.points;
    const pointList: readonly (OfficialPoint | null | undefined)[] = Array.isArray(rawPoints) ? rawPoints : [];
    const points = pointList
      .map((point) => String(point?.content || "").trim())
      .filter(Boolean);
    if (!title && !points.length) continue;
    // null 用 Number 会变成 0，没有时间戳的段落不能标成片头。
    const raw = part?.timestamp;
    const seconds = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    const stamp = Number.isFinite(seconds) && seconds >= 0 ? `[${formatTimestamp(seconds)}] ` : "";
    lines.push(`${stamp}${title || "（这一段没有标题）"}${points.length ? `：${points.join("；")}` : ""}`);
  }
  return {
    chaptersText: lines.join("\n"),
    quotesText: "（无）",
    coverageNote:
      "覆盖全片。章节摘要取自 B站官方 AI 总结的提纲，是 B站对全片的归纳，不是逐字字幕；没有金句。",
  };
}

export interface Verdict {
  summary: string;
  value: string;
  criteria?: WatchCriteria;
  verdict: VerdictRating | "";
  reason: string;
  /** 重点章节的起始秒，按时间先后；一个都没有时不写这个字段。 */
  keyStarts?: number[];
  /** 视频标题译成结论语言的样子；标题本来就是这种语言、或者译名不合格时不写这个字段。 */
  translatedTitle?: string;
  incomplete?: true;
  /** 结论超过字段上限，阅读时要提示可能缺字。 */
  truncated?: true;
  /** 评论区怎么说（PRD F23）：只在构建开关 FEATURE_COMMENTS 打开、这次读到了评论时有。 */
  comments?: CommentView;
}

/** 只保留有对应章节的整秒起点。上限沿用写结论时能看到的章节数，不按固定名额截断成套步骤。 */
export function validKeyStarts(raw: unknown, chapterStarts: readonly unknown[] | null | undefined): number[] {
  if (!Array.isArray(raw)) return [];
  const items: readonly unknown[] = raw;
  const known = new Set(
    (Array.isArray(chapterStarts) ? chapterStarts : [])
      .map((start) => startSecondsOf(start))
      .filter((start): start is number => start !== null),
  );
  const kept = new Set<number>();
  for (const item of items) {
    if (kept.size >= known.size || kept.size >= REQUEST_LIMITS.chapters) break;
    const start = startSecondsOf(item);
    if (start !== null && known.has(start)) kept.add(start);
  }
  return [...kept].sort((a, b) => a - b);
}

interface KeyedAnalysis {
  readonly chapters?: readonly ({ readonly timestampSeconds?: unknown } | null | undefined)[] | null;
  readonly verdict?: { readonly keyStarts?: unknown; readonly source?: unknown } | null;
}

/**
 * 交给页面标重点用：结论里记着的重点再和当前章节核对一遍。
 * 章节被重新生成过、结论还是旧的时，对不上的那几个不标。
 */
export function keyChapterStarts(analysis: KeyedAnalysis | null | undefined): number[] {
  if (isOfficialVerdict(analysis?.verdict?.source)) return [];
  const chapters = Array.isArray(analysis?.chapters) ? analysis.chapters : [];
  return validKeyStarts(analysis?.verdict?.keyStarts, chapters.map((chapter) => chapter?.timestampSeconds));
}

const withKeys = (keyStarts: number[]): { keyStarts?: number[] } => (keyStarts.length ? { keyStarts } : {});

/** 译名最长多少字符。B 站标题八十字、YouTube 一百字，译成英文也到不了这么长，超过的多半是模型写跑了。 */
export const TRANSLATED_TITLE_MAX = 300;

const sameTitle = (a: string, b: string): boolean => a.replace(/\s+/g, " ").toLowerCase() === b.replace(/\s+/g, " ").toLowerCase();

/**
 * 结论里带的标题译名：去掉首尾空白；空的、超过上限的不算，整个丢掉不截断。
 * 给了原标题时，和原标题一样的（不计大小写和空白）、原标题本身是空的也不算。
 * 读存着的结论时不给原标题，写的时候已经比过了。不合格时交回空串，不连累结论的其他部分。
 */
export function translatedTitleOf(raw: unknown, title?: string): string {
  if (typeof raw !== "string") return "";
  const translated = raw.trim();
  if (!translated || translated.length > TRANSLATED_TITLE_MAX) return "";
  if (title === undefined) return translated;
  const original = title.trim();
  return original && !sameTitle(translated, original) ? translated : "";
}

const withTitle = (translatedTitle: string): { translatedTitle?: string } => (translatedTitle ? { translatedTitle } : {});

export interface VerdictCheck {
  /** 概览有失败块，结论只基于部分内容，界面和导出都要标出来。 */
  readonly incomplete?: boolean;
  /** 读存着的结论（本机记录、备份）：旧档位按 verdictLabelOf 换算成星。 */
  readonly stored?: boolean;
  /** 写结论时看到的章节的起始秒。不给时不收重点章节。 */
  readonly chapterStarts?: readonly unknown[] | undefined;
  /** 结论的语言，截断上限按它取。 */
  readonly lang: OutputLang;
  /** 发给模型的原标题，标题译名要和它比；读存着的结论时不给。 */
  readonly title?: string | undefined;
}

/**
 * 按字符限制异常长的输出。给提示词要求的篇幅留出余量，英文还需计入空格和长词。
 */
export const VERDICT_CLIP: Readonly<Record<OutputLang, { readonly summary: number; readonly value: number; readonly reason: number }>> = Object.freeze({
  zh: Object.freeze({ summary: 200, value: 120, reason: 120 }),
  "zh-Hant": Object.freeze({ summary: 200, value: 120, reason: 120 }),
  en: Object.freeze({ summary: 800, value: 480, reason: 480 }),
});

/** 只去掉完整重复的开头一句。数字、否定、大小写、标点有变化时保留原话。 */
function extraDetail(summary: string, value: string): string {
  if (value === summary) return "";
  if (!value.startsWith(summary) || !/[。！？.!?]$/.test(summary)) return value;
  const rest = value.slice(summary.length);
  // 英文的句点也可能是小数点、缩写或版本号的一部分。
  return /[。！？]$/.test(summary) || /^\s/.test(rest) ? rest.trimStart() : value;
}

/**
 * 结论同样当不可信数据处理：没有 summary 就当没生成；判断不符合约定时只丢掉判断和理由。字段按提示词的字数要求留些余量再截断。
 * 重点章节（模型输出里的 keyChapters）按 validKeyStarts 过滤，坏了只丢重点；标题译名按 translatedTitleOf 收，坏了只丢译名。
 */
export function validateVerdict(
  parsed: unknown,
  { incomplete = false, stored = false, chapterStarts, lang, title }: VerdictCheck,
): Verdict | null {
  if (!parsed || typeof parsed !== "object") return null;
  const source = parsed as {
    readonly summary?: unknown;
    readonly value?: unknown;
    readonly criteria?: unknown;
    readonly verdict?: unknown;
    readonly reason?: unknown;
    readonly keyChapters?: unknown;
    readonly translatedTitle?: unknown;
    readonly comments?: unknown;
  };
  // 不把对象、数组变成可读的「结论」。截断时不留半个表情字符。
  let clipped = false;
  const clip = (value: unknown, max: number): string => {
    if (typeof value !== "string") return "";
    const text = value.trim();
    if (text.length > max) clipped = true;
    return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
  };
  const limits = VERDICT_CLIP[lang];
  const summary = clip(source.summary, limits.summary);
  if (!summary) return null;
  // 在裁剪前比较完整句子，长结论重复一次也不会挤掉真正的新信息。旧备份原样读回。
  const value = !stored && typeof source.summary === "string" && typeof source.value === "string"
    ? extraDetail(source.summary.trim(), source.value.trim()) : source.value;
  const verdict = stored ? verdictLabelOf(source.verdict) : modelRating(source.verdict);
  const criteria = typeof verdict === "number" ? watchCriteria(source.criteria) : null;
  return {
    summary,
    value: clip(value, limits.value),
    ...(criteria ? { criteria } : {}),
    verdict,
    reason: verdict ? clip(source.reason, limits.reason) : "",
    ...withKeys(chapterStarts ? validKeyStarts(source.keyChapters, chapterStarts) : []),
    ...withTitle(translatedTitleOf(source.translatedTitle, title)),
    ...(incomplete ? { incomplete: true as const } : {}),
    ...(!stored && clipped ? { truncated: true as const } : {}),
    // 存着的评论区那一块照形状核一遍留下；模型新写的由调用方按发出去的那批评论另外核对后加上。
    ...(FEATURE_COMMENTS && stored ? withComments(storedCommentView(source.comments)) : {}),
  };
}

const withComments = (comments: CommentView | null): { comments?: CommentView } => (comments ? { comments } : {});

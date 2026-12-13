// 只从用户主动打的分推断偏好。不从观看时长、打开次数、问答或笔记猜喜好。
import type { VerdictStars } from "./ai/verdict.ts";
import { KIND_HANT } from "./ratings-hant.ts";
import { sha256Hex } from "./task-keys.ts";
import type { VideoKey } from "./video-ref.ts";

export const RATING_LIMIT = 500;
export const isRatingChannel = (value: unknown): value is string => typeof value === "string" && /^@?[\p{L}\p{N}_.-]{1,100}$/u.test(value);

// 只认标题里明确出现的类型。认不出时仍能按频道学习，两个未知类型不会互相影响。
const KINDS = {
  interview: /访谈|专访|对谈|播客|深度对话|\b(?:interviews?|podcasts?|in conversation with)\b/i,
  review: /评测|测评|实测|开箱|横评|\b(?:reviews?|unboxing|benchmarks?|hands[- ]on)\b/i,
  course: /公开课|课程|讲座|研讨会|第[一二三四五六七八九十百\d]+[堂课讲]|\b(?:lectures?|courses?|seminars?|masterclass)\b/i,
  tutorial: /教程|教学|入门|实战|手把手|攻略|\b(?:tutorials?|how to|step by step|walkthrough|beginner['’]?s guide)\b/i,
  documentary: /纪录片|记录片|\b(?:documentary|documentaries)\b/i,
  science: /科普|科学实验|\b(?:science explained|science experiments?)\b/i,
  news: /新闻|快讯|时事|周报|\b(?:news|weekly roundup|headlines)\b/i,
  music: /音乐会|演唱会|翻唱|音乐现场|\b(?:music video|concert|live performance|piano cover)\b/i,
  travel: /游记|旅行日记|旅行记录|\b(?:travel vlog|travel diary|travel guide)\b/i,
  vlog: /生活记录|日常记录|\bvlogs?\b/i,
} as const;
export type VideoKind = keyof typeof KINDS;
export const isVideoKind = (kind: unknown): kind is VideoKind => typeof kind === "string" && Object.hasOwn(KINDS, kind);
export const isStars = (value: unknown): value is VerdictStars => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;

export function matchingKinds(title: string): VideoKind[] {
  const text = title.slice(0, 500).normalize("NFKC");
  return (Object.keys(KINDS) as VideoKind[]).filter((kind) => KINDS[kind].test(text) || KIND_HANT[kind]?.test(text));
}

export function classifyVideo(title: string): VideoKind | null {
  return matchingKinds(title)[0] ?? null;
}

export interface RatingSubject {
  readonly video: string;
  readonly channel: string | null;
  readonly kind: VideoKind | null;
}

/** 视频、频道都用带平台的键。摘要值便于本机比对，不代表加密或匿名。 */
export async function ratingSubject(video: VideoKey, channel: string | null, kind: VideoKind | null): Promise<RatingSubject> {
  const [videoHash, channelHash] = await Promise.all([sha256Hex("video:" + video), channel ? sha256Hex("channel:" + channel) : null]);
  return { video: videoHash, channel: channelHash, kind };
}

export interface Rating extends RatingSubject {
  readonly stars: VerdictStars;
}

export interface RatingView {
  /** 这个视频的手动评分。 */
  readonly stars: VerdictStars | null;
  /** 其他已评视频给当前视频带来的修正，单位是星。 */
  readonly adjustment: number;
  readonly channelMatch: boolean;
  readonly kindMatch: boolean;
}

const isHash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

/** 最近评分的排在前面。只读认识的字段，一个视频只保留最近的一份。 */
export function storedRatings(raw: unknown): readonly Rating[] {
  if (!Array.isArray(raw)) return [];
  const result: Rating[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, RATING_LIMIT)) {
    if (!item || typeof item !== "object") continue;
    const { video, stars, channel, kind } = item as Record<string, unknown>;
    if (!isHash(video) || seen.has(video) || !isStars(stars)) continue;
    if (!(channel === null || isHash(channel)) || !(kind === null || isVideoKind(kind))) continue;
    seen.add(video);
    result.push({ video, stars, channel, kind });
  }
  return result;
}

export function withRating(ratings: readonly Rating[], subject: RatingSubject, stars: VerdictStars | null): readonly Rating[] {
  const rest = ratings.filter((item) => item.video !== subject.video);
  return stars === null ? rest : [{ ...subject, stars }, ...rest.slice(0, RATING_LIMIT - 1)];
}

/** 设置页按需读取的汇总，不含单条星级、视频或频道标识。 */
export interface RatingSummary {
  readonly count: number;
  readonly channels: number;
  readonly types: readonly { readonly kind: VideoKind; readonly count: number; readonly adjustment: number }[];
}

const ratingSignal = (stars: VerdictStars): number => (stars - 3) / 2;
const kindWeight = (total: number, count: number): number => 0.55 * total / (count + 4);

function roundedAdjustment(delta: number): number {
  const tenths = Math.min(10, Math.round(Math.abs(delta) * 10));
  return tenths ? Math.sign(delta) * tenths / 10 : 0;
}

/** 新视频只匹配类型时的调整。按条数和类型排序，不泄露最近评分的先后顺序。 */
export function ratingSummary(ratings: readonly Rating[]): RatingSummary {
  const channels = new Set<string>();
  const groups = new Map<VideoKind, { count: number; total: number }>();
  for (const { channel, kind, stars } of ratings) {
    if (channel) channels.add(channel);
    if (!kind) continue;
    const group = groups.get(kind) ?? { count: 0, total: 0 };
    group.count++;
    group.total += ratingSignal(stars);
    groups.set(kind, group);
  }
  const types = Array.from(groups, ([kind, { count, total }]) => ({
    kind, count, adjustment: roundedAdjustment(kindWeight(total, count)),
  })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind, "en"));
  return { count: ratings.length, channels: channels.size, types };
}

/** 同频道权重略高，类型覆盖面较宽，需要更多样本。每项加入中性先验，评分少时只做小幅调整。 */
export function personalRating(ratings: readonly Rating[], subject: RatingSubject): RatingView {
  let stars: VerdictStars | null = null;
  let byChannel = 0, channels = 0, byKind = 0, kinds = 0;
  for (const rating of ratings) {
    if (rating.video === subject.video) {
      stars = rating.stars;
      continue;
    }
    const signal = ratingSignal(rating.stars);
    if (subject.channel && rating.channel === subject.channel) {
      byChannel += signal;
      channels++;
    }
    if (subject.kind && rating.kind === subject.kind) {
      byKind += signal;
      kinds++;
    }
  }
  const delta = 0.7 * byChannel / (channels + 2) + kindWeight(byKind, kinds);
  const adjustment = roundedAdjustment(delta);
  return { stars, adjustment, channelMatch: byChannel !== 0, kindMatch: byKind !== 0 };
}

/** 不替空白或「信息不足」编分数，不覆盖模型原分。 */
export function recommendation(original: unknown, view: Pick<RatingView, "adjustment">): number | null {
  if (!isStars(original)) return null;
  return Math.max(1, Math.min(5, Math.round((original + view.adjustment) * 10) / 10));
}

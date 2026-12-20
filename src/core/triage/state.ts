// 粗筛自己那份存储的形状：{ version, list: { fetchedAt, count, items }, official: { [视频键]: 官方总结 } }。
// 只有后台写；结论不在这里，它跟着概览存进长期学习资料。读到的列表存 30 天，过期按没读过。
// 官方总结单独存，不放进字幕缓存：字幕缓存条数有限、按 LRU 淘汰，一份稍后再看动辄几十上百个视频，
// 塞进去会把用户正在看的视频的字幕和翻译挤掉。
import { TRIAGE_STORAGE_KEY } from "../../shared/names.ts";
import { parseVideoKey, type ChannelRef, type VideoKey, type VideoRef } from "../video-ref.ts";

export const STORAGE_KEY = TRIAGE_STORAGE_KEY;
export const SCHEMA_VERSION = 1;
/** 读到的列表和官方总结在本机存多久：过了按没读过处理，用户重新读取。 */
export const TRIAGE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface TriageItem {
  /** 必须是第 1 P 的键：多 P 视频按第 1 P 粗筛，官方总结和结论都记在这个键上。 */
  readonly videoKey: VideoKey;
  readonly title?: string;
  readonly ownerName?: string;
  readonly channel?: ChannelRef;
  readonly mediaVersion?: string;
  readonly duration?: number;
  readonly progress?: number;
  readonly finished?: boolean;
  readonly pageCount?: number;
  readonly available?: boolean;
  readonly description?: string;
  /** 封面图的地址，粗筛页显示用。 */
  readonly cover?: string;
  /** 列表里确认过付费状态才是真；不是真的条目，读官方总结之前先读一次视频信息。 */
  readonly paidChecked?: boolean;
}

export interface OfficialRecord {
  readonly status?: string;
  readonly summary?: string;
  readonly outline?: readonly unknown[];
  readonly reason?: string;
  /** 这次核对发现字幕缓存里的作者不符。重新获取和写结论都不再混用这份缓存。 */
  readonly skipTranscriptCache?: true;
  /** 有内容时的正文指纹：写结论时据此记下依据的是哪一版官方总结。 */
  readonly fingerprint?: string;
  /** 问到的时间。 */
  readonly fetchedAt?: number;
}

export type OfficialMap = Readonly<Record<string, OfficialRecord | undefined>>;

export interface TriageList {
  readonly fetchedAt: number;
  readonly count: number;
  readonly items: readonly TriageItem[];
}

export interface TriageState {
  version: number;
  list: TriageList | null;
  official: Record<string, OfficialRecord>;
}

export interface ListUpdate {
  readonly items?: readonly TriageItem[];
  readonly count?: number;
  readonly fetchedAt?: number;
}

interface RawState {
  readonly list?: { readonly items?: unknown; readonly fetchedAt?: unknown; readonly count?: unknown };
  readonly official?: unknown;
}

/** 粗筛只认 B 站第 1 P 的视频键：多 P 视频按第 1 P 粗筛，认不出的、别的分 P 一律不收。 */
export function triageRef(key: unknown): VideoRef | null {
  if (typeof key !== "string") return null;
  const ref = parseVideoKey(key);
  return ref?.platform === "bilibili" && ref.segment === 1 ? ref : null;
}

function isItem(item: unknown): item is TriageItem {
  return Boolean(item) && typeof item === "object" && triageRef((item as { videoKey?: unknown }).videoKey) !== null;
}

export function emptyState(): TriageState {
  return { version: SCHEMA_VERSION, list: null, official: {} };
}

export function normalizeState(raw: unknown): TriageState {
  const state = emptyState();
  if (!raw || typeof raw !== "object") return state;
  const { list, official } = raw as RawState;
  if (list && typeof list === "object" && Array.isArray(list.items)) {
    const items = (list.items as readonly unknown[]).filter(isItem);
    state.list = {
      fetchedAt: Number(list.fetchedAt) || 0,
      count: Number(list.count) || items.length,
      items,
    };
  }
  if (official && typeof official === "object") {
    for (const [key, record] of Object.entries(official as OfficialMap)) {
      if (record && typeof record === "object") state.official[key] = record;
    }
  }
  return state;
}

/** 进度变了不影响视频身份。媒体编号不明时，连标题、作者和时长也要一致。 */
export function sameListedVideo(previous: TriageItem | undefined, next: TriageItem): boolean {
  if (!previous || previous.videoKey !== next.videoKey || previous.mediaVersion !== next.mediaVersion) return false;
  // 丢失编号的中间版本不能把甲的总结传给乙。同一个 UP 主改名不影响已核对的编号。
  if (previous.channel?.platform !== next.channel?.platform || previous.channel?.channelId !== next.channel?.channelId) return false;
  return Boolean(next.mediaVersion) || (previous.title === next.title && previous.ownerName === next.ownerName && previous.duration === next.duration);
}

// 换了一份列表：只保留仍在列表中、未换过内容且可用的官方总结。
export function withList(
  state: unknown,
  { items = [], count = 0, fetchedAt = Date.now() }: ListUpdate = {},
): TriageState {
  const current = normalizeState(state);
  const prior = new Map(current.list?.items.map((item) => [item.videoKey, item]));
  const official: Record<string, OfficialRecord> = {};
  for (const item of items) {
    const record = current.official[item.videoKey];
    if (!record || item.available === false || item.paidChecked === false) continue;
    if (sameListedVideo(prior.get(item.videoKey), item)) official[item.videoKey] = record;
  }
  return {
    ...current,
    list: { fetchedAt, count: Number(count) || items.length, items },
    official,
  };
}

/**
 * 本机现在算数的那份：列表过了期限，或者根本没有列表，都按没读过处理，官方总结一起不算。
 * 总结按自己的时间过期，刷新列表不能延长旧总结的有效期。只过滤交给调用方的快照，不改传入的存储记录。
 */
export function freshState(raw: unknown, now: number): TriageState {
  const state = normalizeState(raw);
  const fresh = (at: number) => Number.isFinite(at) && at <= now && now - at < TRIAGE_TTL_MS;
  if (!state.list || !fresh(state.list.fetchedAt)) return emptyState();
  for (const [key, record] of Object.entries(state.official)) {
    // 老记录没有独立时间。沿用原列表时间，下次存回时也保留这个起点。
    if (record.fetchedAt === undefined) state.official[key] = { ...record, fetchedAt: state.list.fetchedAt };
    else if (!fresh(record.fetchedAt)) delete state.official[key];
  }
  return state;
}

/** 这个视频看不了（付费、找不到）：之后两步都跳过它。 */
export function withUnavailable(state: unknown, key: string): TriageState {
  const current = normalizeState(state);
  if (!current.list) return current;
  const items = current.list.items.map((item) => (item.videoKey === key ? { ...item, available: false } : item));
  return { ...current, list: { ...current.list, items } };
}

export function withOfficial(state: unknown, key: string, record: OfficialRecord): TriageState {
  const current = normalizeState(state);
  return { ...current, official: { ...current.official, [key]: record } };
}

export function findItem(state: unknown, key: string): TriageItem | null {
  return normalizeState(state).list?.items.find((item) => item.videoKey === key) || null;
}

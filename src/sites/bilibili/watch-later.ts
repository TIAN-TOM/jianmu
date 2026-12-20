// 读用户自己的稍后再看列表，规整成粗筛用的条目。
import { videoKey } from "../../core/video-ref.ts";
import { isRecord, trimmedOrEmpty } from "../../shared/guards.ts";
import type { SiteCtx, SiteResult, WatchLaterItem, WatchLaterList } from "../types.ts";
import { isPlatformFileUrl, WATCH_LATER_URL, type BiliHttp } from "./http.ts";
import { parseBvid } from "./url.ts";
import { paidStatus, platformId } from "./video-info.ts";

interface RawItem {
  readonly bvid?: unknown;
  readonly cid?: unknown;
  readonly page?: { readonly cid?: unknown; readonly page?: unknown } | null;
  readonly title?: unknown;
  readonly pic?: unknown;
  readonly owner?: { readonly name?: unknown; readonly mid?: unknown } | null;
  readonly desc?: unknown;
  readonly duration?: unknown;
  readonly progress?: unknown;
  readonly videos?: unknown;
  readonly count?: unknown;
  readonly add_at?: unknown;
  readonly state?: unknown;
}

interface WatchLaterData {
  readonly count?: unknown;
  readonly list?: unknown;
}

export interface WatchLaterDeps {
  readonly timeoutMs?: number;
}

const WATCH_LATER_TIMEOUT_MS = 15_000;
const WATCHED_TO_END = -1;

function positiveInt(value: unknown): number {
  const number = typeof value === "number" || typeof value === "string" ? Number(value) : 0;
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

// 只收 http(s) 和协议相对的地址，统一成 https，别的协议和平台静态文件主机以外的地址不放进图片地址。
function httpsImageUrl(value: unknown): string {
  const raw = trimmedOrEmpty(value);
  if (!raw) return "";
  const absolute = raw.startsWith("//") ? `https:${raw}` : raw.replace(/^http:\/\//i, "https://");
  try {
    const url = new URL(absolute).toString();
    return isPlatformFileUrl(url) ? url : "";
  } catch {
    return "";
  }
}

/** 把稍后再看列表的一项规整成内部结构，缺视频编号的项返回 null。多 P 视频按第 1 P 记。 */
export function parseWatchLaterItem(raw: RawItem | null): WatchLaterItem | null {
  if (typeof raw?.bvid !== "string" || parseBvid(raw.bvid) !== raw.bvid) return null;
  // 两个位置的编号矛盾、或者给的是别的分 P 时，后续读总结前要先向视频信息核对第 1 P。
  const direct = platformId(raw.cid);
  const part = platformId(raw.page?.cid);
  const first = raw.page?.page === undefined || platformId(raw.page.page) === "1";
  const cid = first && (!direct || !part || direct === part) ? direct ?? part : undefined;
  const mid = platformId(raw.owner?.mid);
  const paid = paidStatus(raw);
  return {
    videoKey: videoKey({ platform: "bilibili", videoId: raw.bvid, segment: 1 }),
    title: trimmedOrEmpty(raw.title),
    ownerName: trimmedOrEmpty(raw.owner?.name),
    ...(mid ? { channel: { platform: "bilibili", channelId: mid } as const } : {}),
    ...(cid ? { mediaVersion: cid } : {}),
    duration: positiveInt(raw.duration),
    progress: positiveInt(raw.progress),
    finished: raw.progress === WATCHED_TO_END || raw.progress === String(WATCHED_TO_END),
    pageCount: positiveInt(raw.videos) || positiveInt(raw.count) || 1,
    // 没给状态时算能看：宁可多问一次总结，也不把好视频标成失效。
    available: paid !== "paid" && !((typeof raw.state === "string" || typeof raw.state === "number") && Number(raw.state) < 0),
    cover: httpsImageUrl(raw.pic),
    description: trimmedOrEmpty(raw.desc),
    addedAt: positiveInt(raw.add_at),
    // 确认不了是否付费时仍算能看，但不算判断过：列表里不一定带全标记，读官方总结前先过一遍视频信息，确认是付费的就不读。
    paidChecked: paid !== "unknown",
  };
}

/** 只有明确为空才能替换掉本机列表。缺视频编号和重复的项丢掉，全部认不出时按格式变化处理。 */
export function parseWatchLater(data: unknown): SiteResult<WatchLaterList> {
  if (!isRecord(data)) return { ok: false, code: "MALFORMED", reach: "source", detail: "no-list-data" };
  const { count, list } = data as WatchLaterData;
  const zero = count === 0 || count === "0";
  if (!Array.isArray(list) && !(list == null && zero)) return { ok: false, code: "MALFORMED", reach: "source", detail: "no-list" };
  const rawList: readonly (RawItem | null)[] = Array.isArray(list) ? list : [];
  const items = new Map<string, WatchLaterItem>();
  for (const raw of rawList) {
    const item = parseWatchLaterItem(raw);
    if (item && !items.has(item.videoKey)) items.set(item.videoKey, item);
  }
  if (!items.size && (rawList.length || (count !== undefined && !zero))) {
    return { ok: false, code: "MALFORMED", reach: "source", detail: "empty-list-conflict" };
  }
  return {
    ok: true,
    value: {
      total: positiveInt(count) || rawList.length,
      dropped: rawList.length - items.size,
      items: [...items.values()],
    },
  };
}

// 读稍后再看列表，只读不带参数，登录门在请求出口里。
export async function readWatchLater(
  http: BiliHttp,
  ctx: SiteCtx,
  deps: WatchLaterDeps = {},
): Promise<SiteResult<WatchLaterList>> {
  const timeoutMs = deps.timeoutMs ?? WATCH_LATER_TIMEOUT_MS;
  const data = await http.getData({ url: WATCH_LATER_URL, timeoutMs }, ctx);
  return data.ok ? parseWatchLater(data.value) : data;
}

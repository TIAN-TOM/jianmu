// 读视频信息，判断付费内容；确认是付费、充电专属的内容到这里就停，后面的读取都不发；确认不了的照读。
import { videoKey, type VideoRef } from "../../core/video-ref.ts";
import { isRecord, isSeconds, stringOrEmpty, trimmedOrEmpty } from "../../shared/guards.ts";
import type { ContentCommand } from "../../shared/messages/content.ts";
import type { SiteCtx, SiteResult, VideoInfo } from "../types.ts";
import { ABORTED, VIEW_URL, type BiliHttp } from "./http.ts";

interface PageData {
  readonly page?: unknown;
  readonly cid?: unknown;
  readonly part?: unknown;
  readonly duration?: unknown;
}

interface ViewData extends PageData {
  readonly aid?: unknown;
  readonly title?: unknown;
  readonly desc?: unknown;
  readonly owner?: { readonly name?: unknown; readonly mid?: unknown } | null;
  readonly pages?: unknown;
  readonly rights?: unknown;
  readonly is_upower_exclusive?: unknown;
}

export type PaidStatus = "paid" | "free" | "unknown";

const PAID_RIGHTS = ["pay", "ugc_pay", "arc_pay"] as const;

/** 平台编号有数字和十进制字符串两种写法。字符串原样保留，不把数组、小数或损失精度的数当成编号。 */
export function platformId(value: unknown): string | undefined {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) return value;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? String(value) : undefined;
}

function pageNumber(item: PageData, index: number): number {
  if (item?.page === undefined) return index + 1;
  const page = Number(platformId(item.page));
  return Number.isSafeInteger(page) ? page : 0;
}

/** 列表、字幕文件或总结另带编号时，逐项对照这次读取的视频和分 P。不带的仍由请求时的绑定确定归属。 */
export function matchesMedia(data: unknown, info: VideoInfo): boolean {
  if (!isRecord(data)) return true;
  return (data["bvid"] === undefined || data["bvid"] === info.ref.videoId) &&
    (data["cid"] === undefined || platformId(data["cid"]) === info.mediaVersion) &&
    (data["aid"] === undefined || !info.siteRef || platformId(data["aid"]) === info.siteRef);
}

function durationOf(value: unknown): number {
  const seconds = typeof value === "number" || typeof value === "string" ? Number(value) : 0;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

// 付费标记只认有限数字和布尔值，别的写法都算读不懂。
const isMarker = (value: unknown): value is number | boolean =>
  typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
// 写成字符串、但明显是真的标记（"1"、"true" 这类）也算付费：确认不了时照读，宁可在这里多拦一点。
const looksTrue = (value: unknown): boolean =>
  (isMarker(value) && Boolean(value)) || (typeof value === "string" && /^\s*(true|-?[1-9]\d*)\s*$/i.test(value));

/**
 * 视频或稍后再看的一项：确认付费、确认免费，还是确认不了。
 * 任一付费标记为真（写成 "1"、"true" 的字符串也算）就算付费；四个标记都读到、写法都对、全是假才算免费；其余一律算确认不了。
 */
export function paidStatus(data: unknown): PaidStatus {
  if (!isRecord(data)) return "unknown";
  const rights = isRecord(data["rights"]) ? data["rights"] : {};
  const markers = [...PAID_RIGHTS.map((flag) => rights[flag]), data["is_upower_exclusive"]];
  if (markers.some(looksTrue)) return "paid";
  return markers.every(isMarker) ? "free" : "unknown";
}

/**
 * 把视频信息规整成内部结构。先核对返回的是不是请求的那个视频，再判断付费：确认是付费或充电专属的不往下读，
 * 确认免费和确认不了的照读；分 P 按身份里的序号取，不退回第 1 P。
 */
export function parseVideoInfo(data: unknown, ref: VideoRef): SiteResult<VideoInfo> {
  if (!isRecord(data)) return { ok: false, code: "MALFORMED", reach: "item", detail: "no-view-data" };
  // 对不上或看不出是哪个视频时整份不用，也不拿它的付费结论记到请求的视频上。
  if (data["bvid"] !== ref.videoId) return { ok: false, code: "MALFORMED", reach: "source", detail: "video-mismatch" };
  if (paidStatus(data) === "paid") return { ok: false, code: "UNPLAYABLE", detail: "paid" };

  const video: ViewData = data;
  const segment = ref.segment ?? 1;
  const pages: readonly PageData[] = Array.isArray(video.pages) ? video.pages : [];
  const candidates = pages.filter((item, index) => pageNumber(item, index) === segment);
  if (candidates.length > 1) return { ok: false, code: "MALFORMED", reach: "item", detail: "duplicate-segment" };
  const page = candidates[0];
  if (pages.length > 0 ? !page : segment !== 1) return { ok: false, code: "SEGMENT_OUT_OF_RANGE" };

  // 选中的那一 P 缺编号时不退回视频本身的编号：那可能是另一 P 的。
  const cid = platformId(page ? page.cid : video.cid);
  if (!cid) return { ok: false, code: "MALFORMED", reach: "item", detail: "no-cid" };

  const aid = platformId(video.aid);
  const mid = platformId(video.owner?.mid);
  const part = trimmedOrEmpty(page?.part);
  const title = trimmedOrEmpty(video.title);
  return {
    ok: true,
    value: {
      ref, // 上面核对过，和返回的是同一个视频
      // 分 P 视频用分 P 标题，更贴近用户在页面上看到的。
      title: pages.length > 1 ? part || title : title || part,
      author: stringOrEmpty(video.owner?.name),
      ...(mid ? { channel: { platform: "bilibili", channelId: mid } as const } : {}),
      description: stringOrEmpty(video.desc),
      // 多 P 视频不能用整片时长判断这一 P 的字幕是否完整。
      durationSec: durationOf(page?.duration) || (segment === 1 && pages.length <= 1 ? durationOf(video.duration) : 0),
      mediaVersion: cid,
      ...(aid ? { siteRef: aid } : {}),
      segments: pages.map((item, index) => ({
        index: pageNumber(item, index),
        title: stringOrEmpty(item?.part),
        durationSec: durationOf(item?.duration),
      })).filter((item) => item.index > 0),
    },
  };
}

// 只问当前标签页的内容脚本，不发平台请求。播放器已换视频或没有确认分 P 时，内容脚本会拒绝。
async function playerDuration(ref: VideoRef, ctx: SiteCtx): Promise<number> {
  if (!ctx.page || ctx.signal.aborted) return 0;
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(1_000)]);
  try {
    const command = { type: "player.getState", req: { video: videoKey(ref) } } satisfies ContentCommand;
    const reply = await ctx.page.ask(command, signal);
    if (signal.aborted || !isRecord(reply) || reply.ok !== true || !isRecord(reply.value)) return 0;
    const { status, atSec, durationSec } = reply.value;
    if (status !== "playing" && status !== "paused") return 0;
    return isSeconds(atSec) && isSeconds(durationSec) && atSec <= durationSec ? durationSec : 0;
  } catch {
    return 0;
  }
}

// 读当前视频的信息，登录门在请求出口里；登录可选时没登录也读。
export async function readVideoInfo(http: BiliHttp, ref: VideoRef, ctx: SiteCtx, options: { readonly loginOptional?: boolean } = {}): Promise<SiteResult<VideoInfo>> {
  const loginOptional = options.loginOptional === true ? { loginOptional: true } : {};
  const data = await http.getData({ url: VIEW_URL, params: { bvid: ref.videoId }, ...loginOptional }, ctx);
  if (!data.ok) return data;
  const parsed = parseVideoInfo(data.value, ref);
  if (!parsed.ok || parsed.value.durationSec || !ctx.page) return parsed;
  const durationSec = await playerDuration(ref, ctx);
  if (ctx.signal.aborted) return ABORTED;
  if (!durationSec) return parsed;
  const segments = parsed.value.segments?.map((part) => part.index === (ref.segment ?? 1) ? { ...part, durationSec } : part);
  return { ok: true, value: { ...parsed.value, durationSec, ...(segments ? { segments } : {}) } };
}

// B 站的地址解析：av 号换 BV 号，从地址认视频，生成规范链接，另给字幕轨按界面语言显示的名字。只算字符串和数字。
import { inLang, type OutputLang } from "../../core/output-lang.ts";
import { TRACK_NAMING_HANT } from "./url-hant.ts";
import type { VideoRef } from "../../core/video-ref.ts";
import type { CaptionKind, SiteRules } from "../types.ts";

export const AV_XOR_CODE = 23442827791579n;
export const BV_ALPHABET = "FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf";

const AV_LIMIT = 1n << 51n;
const BV_TEMPLATE = "BV1000000000";

// 路径前面可能多一段语言。
const AV_PATH = /^\/(?:[a-z]{2,3}(?:-[A-Za-z]{2,4})?\/)?video\/av(\d+)(?:\/|$)/i;
const BV_PATH = /^\/(?:[a-z]{2,3}(?:-[A-Za-z]{2,4})?\/)?(?:video|list)\/(?:[^/]*\/)?(BV[0-9A-Za-z]{10})/;
const LIST_PATH = /^\/(?:[a-z]{2,3}(?:-[A-Za-z]{2,4})?\/)?list(?:\/|$)/;
const BV_IN_TEXT = /BV[0-9A-Za-z]{10}/;
const BV_ONLY = /^BV[0-9A-Za-z]{10}$/;

function swap(chars: string[], left: number, right: number): void {
  const moved = chars[left] ?? "";
  chars[left] = chars[right] ?? "";
  chars[right] = moved;
}

/** av 号换 BV 号，纯本地计算。不是有效的 av 号时返回 null。 */
export function avToBv(aid: string | number | bigint): string | null {
  let value: bigint;
  try {
    value = BigInt(aid);
  } catch {
    return null;
  }
  if (value <= 0n || value >= AV_LIMIT) return null;
  const chars = BV_TEMPLATE.split("");
  let rest = (AV_LIMIT | value) ^ AV_XOR_CODE;
  for (let index = chars.length - 1; rest > 0n; index -= 1) {
    chars[index] = BV_ALPHABET.charAt(Number(rest % 58n));
    rest /= 58n;
  }
  swap(chars, 3, 9);
  swap(chars, 4, 7);
  return chars.join("");
}

/** 文本里的第一个 BV 号，认不认这个来源由调用方定。 */
export function parseBvid(input: string | null | undefined): string | null {
  return BV_IN_TEXT.exec(String(input || ""))?.[0] ?? null;
}

function bvFromQuery(parsed: URL): string | null {
  if (!LIST_PATH.test(parsed.pathname)) return null;
  const value = parsed.searchParams.get("bvid") ?? "";
  return BV_ONLY.test(value) ? value : null;
}

function bvFromAvPath(pathname: string): string | null {
  const digits = AV_PATH.exec(pathname)?.[1];
  return digits === undefined ? null : avToBv(digits);
}

function segmentOf(parsed: URL): number {
  const text = parsed.searchParams.get("p") ?? "";
  const segment = /^\d+$/.test(text) ? Number(text) : 0;
  return Number.isSafeInteger(segment) && segment > 0 ? segment : 1;
}

/** 从地址里拆出视频，不看主机。追踪参数和起播时间不进身份，分 P 不合法时算第 1 P。 */
export function videoFromUrl(parsed: URL): VideoRef | null {
  const videoId = BV_PATH.exec(parsed.pathname)?.[1] ?? bvFromQuery(parsed) ?? bvFromAvPath(parsed.pathname);
  return videoId ? { platform: "bilibili", videoId, segment: segmentOf(parsed) } : null;
}

// 按主机名认 B 站：外站把域名写进路径或参数不算。
function isBilibiliUrl(parsed: URL): boolean {
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  return parsed.hostname === "bilibili.com" || parsed.hostname.endsWith(".bilibili.com");
}

export function parseWatchUrl(url: string): VideoRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return isBilibiliUrl(parsed) ? videoFromUrl(parsed) : null;
}

/** 第 1 P 不写分 P 参数，起播时间不足一秒时不写时间。 */
export function canonicalUrl(ref: VideoRef, atSec?: number): string {
  if (!BV_ONLY.test(ref.videoId)) throw new Error("无效的 BV 号");
  const url = new URL(`https://www.bilibili.com/video/${ref.videoId}`);
  const segment = ref.segment ?? 1;
  if (segment > 1) url.searchParams.set("p", String(segment));
  const start = Math.max(0, Math.floor(Number(atSec) || 0));
  if (start > 0) url.searchParams.set("t", String(start));
  return url.toString();
}

// 字幕轨编号就是语言码，自动生成的轨前面多一段标记。
const AUTO_TRACK_PREFIX = /^ai-/i;
// 换语言名用的区域写法和自动字幕轨的标注；英文的和 YouTube 英文界面下自动字幕轨的叫法一致，繁体的在 url-hant.ts。
export interface TrackNaming {
  readonly locale: string;
  readonly autoSuffix: string;
}

const TRACK_NAMING_ZH: TrackNaming = { locale: "zh-Hans", autoSuffix: "（自动生成）" };
const TRACK_NAMING_EN: TrackNaming = { locale: "en", autoSuffix: " (auto-generated)" };

function languageName(code: string, locale: string): string | null {
  try {
    return new Intl.DisplayNames([locale], { type: "language", fallback: "none" }).of(code) ?? null;
  } catch {
    return null;
  }
}

/** 字幕轨的名字按界面语言从语言码生成，自动生成的轨标出来。平台给的名字跟着网站自己的语言走，也不一定写明是自动生成的，所以三种界面都不用它。认不出的语言和别的来源回 null，照存下来的名字显示。 */
export function trackName(trackId: string, lang: OutputLang, kind?: CaptionKind): string | null {
  const naming = inLang<TrackNaming>(lang, TRACK_NAMING_ZH, TRACK_NAMING_EN, TRACK_NAMING_HANT);
  if (kind !== "human" && kind !== "auto") return null;
  const name = languageName(trackId.replace(AUTO_TRACK_PREFIX, ""), naming.locale);
  if (!name) return null;
  return kind === "auto" ? `${name}${naming.autoSuffix}` : name;
}

export const bilibiliRules: SiteRules = {
  platform: "bilibili",
  optionalPermission: false,
  captions: "service",
  parseWatchUrl,
  canonicalUrl,
  permissionOrigins: [],
  scriptMatches: [],
  trackName,
};

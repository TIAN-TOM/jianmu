// 选好字幕轨以后按顺序下载字幕文件。候选一条条试，不并发：同时向一个文件主机发好几个请求，碰上限流反而一起失败。
// 只坏一个文件的（空文件、地址过期、读不懂）照旧试下一条；超时、被平台拒绝、要登录这些换一条也一样，直接停。
// 一次读取的所有下载共用一份总预算（点名语言时重新列轨后的那轮也算在内），从第一次下载开始算，
// 到点中止这次读取的环境，剩不到 1 秒就不再开始新的一条。
import { fail, type Failure } from "../../../core/errors.ts";
import { baseLang, guessSubtitleLanguage } from "../../../core/transcript/language.ts";
import { subtitleTimelineMismatch } from "../../../core/transcript/mismatch.ts";
import type { CaptionReadPath } from "../../../core/transcript/sources.ts";
import type { CaptionTrack, Cue, SiteCtx, SiteResult, SiteService, VideoInfo } from "../../../sites/types.ts";
import type { Timers } from "../../tasks.ts";

/**
 * 侧边栏等完整读取不设时限；卡片的轻量读取不下载字幕文件，并进完整读取也最多等几秒，所以预算不受界面限制。
 * 30 秒够两三条字幕文件各试一次。单个文件另有读取实现自己的上限。
 */
export const DOWNLOAD_BUDGET_MS = 30_000;
export const MIN_ATTEMPT_MS = 1_000;

/** 先试选中的那条，再试同语种的其他轨（简体空了换中文（中国））；没点名语言时最后试其余语言。 */
export function candidatesOf(tracks: readonly CaptionTrack[], chosen: CaptionTrack, lang: string): CaptionTrack[] {
  const rest = tracks.filter((track) => track.trackId !== chosen.trackId);
  const siblings = rest.filter((track) => baseLang(track.lang) === baseLang(chosen.lang));
  const others = lang ? [] : rest.filter((track) => !siblings.includes(track));
  return [chosen, ...siblings, ...others];
}

/** 换一条还可能读到的失败：只坏这一个文件。 */
function tryNext(result: Exclude<SiteResult<unknown>, { ok: true }>): boolean {
  if (result.code === "MALFORMED") return result.reach === "item";
  return result.code === "NETWORK" || result.code === "NO_CAPTIONS";
}

/** 站点的失败换成取字幕服务的结果形状：码、说明和等多久，影响范围只给批量处理用。 */
export function failureOf(result: Exclude<SiteResult<unknown>, { ok: true }>): Failure {
  const { code, detail, retryAfterSec, rejected } = result;
  return { ok: false, code, ...(detail === undefined ? {} : { detail }), ...(retryAfterSec === undefined ? {} : { retryAfterSec }), ...(rejected ? { rejected } : {}) };
}

/** 一次读取里所有下载共用的预算。 */
export interface DownloadBudget {
  /** 要开始下载一条了：第一次调用时开始计时；剩不到 1 秒时交回 false，不再开始。 */
  begin(): boolean;
  /** 到点了：这次读取的环境已经中止。 */
  readonly expired: boolean;
  /** 读取结束，收掉计时器。 */
  dispose(): void;
}

export function downloadBudget(
  timers: Pick<Timers, "now" | "setTimeout" | "clearTimeout">,
  /** 中止这次读取的环境。 */
  abort: () => void,
  budgetMs = DOWNLOAD_BUDGET_MS,
): DownloadBudget {
  let deadline: number | null = null;
  let expired = false;
  let timer: unknown;
  return {
    begin() {
      if (deadline !== null) return deadline - timers.now() >= MIN_ATTEMPT_MS;
      deadline = timers.now() + budgetMs;
      timer = timers.setTimeout(() => {
        expired = true;
        abort();
      }, budgetMs);
      return true;
    },
    get expired() {
      return expired;
    },
    dispose() {
      if (timer !== undefined) timers.clearTimeout(timer);
    },
  };
}

export interface DownloadInput {
  readonly site: SiteService;
  readonly info: VideoInfo;
  readonly candidates: readonly CaptionTrack[];
  readonly ctx: SiteCtx;
  readonly budget: DownloadBudget;
}

/** 失败时 relist 说明重新列轨拿新地址还可能读到：只坏了文件（地址可能过期了），预算也没用完。 */
export type Downloaded =
  | { readonly ok: true; readonly track: CaptionTrack; readonly cues: readonly Cue[]; readonly readVia?: CaptionReadPath }
  | { readonly ok: false; readonly failure: Failure; readonly relist: boolean };

/** 自动换掉有正文的字幕比首次选轨更保守。只剩开头或末尾、字数骤减、文字和语种矛盾时留着原文和警告。 */
export function canReplaceMismatch(original: readonly Cue[], cues: readonly Cue[], durationSec: number, lang: string): boolean {
  const first = cues[0];
  if (!first || (cues.at(-1)?.start ?? 0) <= first.start || !(durationSec > 0)) return false;
  let last = 0;
  let chars = 0;
  for (const cue of cues) {
    last = Math.max(last, cue.start + cue.duration);
    chars += cue.text.trim().length;
  }
  // 至少跨过片长的三分之一，片尾只留五秒误差。原字幕越界部分不计入可对照的字数。
  if (last - first.start < durationSec / 3 || last > durationSec + 5) return false;
  const originalChars = original.reduce((sum, cue) => sum + (cue.start <= durationSec ? cue.text.trim().length : 0), 0);
  if (chars < originalChars / 2) return false;
  // 只凭文字能区分的是中文、日文、韩文和其他文字，不能据此分辨两种拉丁字母语言。
  const code = baseLang(lang);
  const detected = baseLang(guessSubtitleLanguage(cues.slice(0, 80)));
  const cjk = ["zh", "ja", "ko"];
  return code === detected || (!cjk.includes(code) && !cjk.includes(detected));
}

export async function downloadFirst({ site, info, candidates, ctx, budget }: DownloadInput): Promise<Downloaded> {
  // 试过的文件都是空的才报空文件；别的失败以最后一次为准。
  let last: Failure | null = null;
  let mismatch: Extract<Downloaded, { ok: true }> | null = null;
  for (const track of candidates) {
    // 已经有正文但时长明显不符时只再试一个同语种文件。没找到更可信的，保留原文和错配提示。
    if (mismatch && baseLang(track.lang) !== baseLang(mismatch.track.lang)) continue;
    if (!budget.begin()) return mismatch ?? { ok: false, failure: last ?? fail("EMPTY_CAPTION_FILE"), relist: false };
    const result = await site.readCaptions(info, track, ctx);
    if (!result.ok && result.rejected) return { ok: false, failure: failureOf(result), relist: false };
    if (budget.expired) return mismatch ?? { ok: false, failure: fail("TIMEOUT", "download-budget"), relist: false };
    if (!result.ok) {
      last = failureOf(result);
      if (mismatch && result.code === "TIMEOUT") return mismatch;
      if (!tryNext(result)) return { ok: false, failure: last, relist: false };
      if (mismatch) return mismatch;
      continue;
    }
    const page = result.readVia === "player" || result.readVia === "panel" ? result.readVia : undefined;
    const readVia = site.rules.captions === "service" ? "track" : page;
    const found: Extract<Downloaded, { ok: true }> = { ok: true, track, cues: result.value, ...(readVia ? { readVia } : {}) };
    if (mismatch) return canReplaceMismatch(mismatch.cues, result.value, info.durationSec, track.lang) ? found : mismatch;
    if (!result.value.length) continue;
    if (!subtitleTimelineMismatch(result.value, info.durationSec)) return found;
    mismatch = found;
  }
  return mismatch ?? { ok: false, failure: last ?? fail("EMPTY_CAPTION_FILE"), relist: !budget.expired };
}

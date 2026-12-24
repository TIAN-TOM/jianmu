// YouTube 的读取服务：不向平台发任何请求，只经内容脚本读观看页上的文字稿面板；构建开关打开时，页面上没有文字稿就改读播放器取回的字幕。
// 开始读时核对页面上是不是这个视频；交回正文之前隔一会儿再问一次，视频、面板内容和语言有一样变了就整份不用。
// 读到的只有面板当前显示的那一条轨：对照播放器上已有的字幕轨列表判定是哪一条，判定不了就记来源未确认。卡片要知道有没有字幕时只问这份列表，不点、不读面板。
import type { VideoRef } from "../../core/video-ref.ts";
import type { CaptionTrack, Cue, PageChannel, SiteCtx, SiteFailure, SiteResult, SiteService, VideoInfo } from "../types.ts";
import { beyondDuration, panelCurrentOf, panelSnapshotOf, panelTracksOf, playerHasNoCaptions, type PanelCue, type PanelSnapshot, type PlayerTrack, type PlayerTracks } from "./page/panel-types.ts";
import { AUTO_KIND } from "./page/values.ts";
import { pageCommentReader } from "./comments.ts";
import { fail, malformed } from "./failure.ts";
import { readCaughtCaptions, type PlayerFallback, type PlayerRead } from "./player-fallback.ts";
import { TRACK_PREFIX, UNCONFIRMED_TRACK, UNNAMED_TRACK, youtubeRules } from "./url.ts";

// 页面上没有文字稿时读播放器取回的字幕：关掉开关的构建里这一支连同后备的代码一起裁掉。
const playerFallback = FEATURE_YOUTUBE_CAPTION_CATCH ? readCaughtCaptions : null;
// 读评论区（PRD F23）：关掉开关的构建里连同页面上读评论、替用户滚动的代码一起裁掉。
const commentReader = FEATURE_COMMENTS ? pageCommentReader : null;

// 等页面回话的上限：面板还在加载时页面那头最多等几秒。
const ASK_TIMEOUT_MS = 10_000;
// 只问字幕轨列表时页面当场就答，等不了这么久就当判断不了。
const TRACKS_TIMEOUT_MS = 3_000;
// 交回正文之前隔这么久再问一次：分批渲染、换语言后晚到的段落这时能看出来。
const RECHECK_DELAY_MS = 300;
// 最后一句没有下一句可比时，按这么长算。
const LAST_CUE_SEC = 5;

// 菜单名里标着自动生成的几种写法。
const AUTO_MARK = /auto-generated|automatisch|automática|automatique|automatico|automatyczn|автоматическ|自动生成|自動生成|自動產生|자동 생성/i;
// 用菜单名反推语言：先拿整个名字比，再拿去掉括号说明的名字比。认得的界面语言和语言都有限，认不出就不猜。
const UI_LOCALES = ["en", "zh-Hans", "zh-Hant", "ja", "ko", "es", "fr", "de", "pt", "ru", "it"];
const LANGS = ["en", "zh-Hans", "zh-Hant", "zh", "ja", "ko", "es", "fr", "de", "pt", "ru", "it", "ar", "hi", "vi", "th", "id", "tr", "nl", "pl", "uk", "sv", "he", "ms", "fa"];
const UNKNOWN_LANG = "und";

let nameTable: Map<string, string> | null = null;
function langNames(): Map<string, string> {
  if (nameTable) return nameTable;
  const table = new Map<string, string>();
  for (const locale of UI_LOCALES) {
    let names: Intl.DisplayNames;
    try {
      names = new Intl.DisplayNames([locale], { type: "language" });
    } catch {
      continue;
    }
    for (const code of LANGS) {
      const name = names.of(code)?.toLowerCase();
      if (name && !table.has(name)) table.set(name, code);
    }
  }
  nameTable = table;
  return table;
}

/** 菜单名对应的语言码，认不出是「未定」。 */
export function langOfLabel(label: string): string {
  const table = langNames();
  const whole = label.trim().toLowerCase();
  const bare = whole.replace(/\s*[(（][^)）]*[)）]\s*/g, " ").trim();
  return table.get(whole) ?? table.get(bare) ?? UNKNOWN_LANG;
}

// 认文字是哪种书写：汉字、假名、谚文，取样的前几千个字里这种字过一定比例才算。
const SCRIPT_SAMPLE = 4000;
const SCRIPT_SHARE = 0.3;
const SCRIPTS: readonly (readonly [RegExp, string])[] = [
  [/[\u3040-\u30ff]/gu, "ja"],
  [/[\uac00-\ud7af]/gu, "ko"],
  [/[\u4e00-\u9fff]/gu, "zh"],
];

// 中日韩各自用到的文字，判定出的轨拿它和正文核一遍。
const OWN_SCRIPT: Readonly<Record<string, RegExp>> = {
  zh: /[\u4e00-\u9fff]/gu,
  yue: /[\u4e00-\u9fff]/gu,
  ja: /[\u3040-\u30ff\u4e00-\u9fff]/gu,
  ko: /[\uac00-\ud7af]/gu,
};
const ANY_CJK = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/gu;

const sampleOf = (texts: readonly string[]): string => texts.join("").replace(/\s+/g, "").slice(0, SCRIPT_SAMPLE);
const shareOf = (pattern: RegExp, sample: string): number => (sample.match(pattern)?.length ?? 0) / sample.length;

/** 面板上没有语言名时，按正文用的文字认中文、日文、韩文；别的认不出，不猜。 */
export function langOfText(texts: readonly string[]): string {
  const sample = sampleOf(texts);
  if (!sample) return UNKNOWN_LANG;
  for (const [pattern, lang] of SCRIPTS) {
    if (shareOf(pattern, sample) >= SCRIPT_SHARE) return lang;
  }
  return UNKNOWN_LANG;
}

/** 轨的语言和正文用的文字对得上：中日韩的轨正文要有足够的对应文字，别的语言的轨正文不能大半是中日韩文字。 */
export function scriptFits(lang: string, texts: readonly string[]): boolean {
  const sample = sampleOf(texts);
  if (!sample) return false;
  const own = OWN_SCRIPT[lang.split("-")[0]?.toLowerCase() ?? ""];
  return own ? shareOf(own, sample) >= SCRIPT_SHARE : shareOf(ANY_CJK, sample) < SCRIPT_SHARE;
}

/**
 * 判定新面板显示的是播放器上的哪条轨：播放器放的视频和面板归属的对得上，只有一条轨就是它，有默认轨就是默认轨，
 * 再拿正文的文字核一遍语言。判定不了是 null，不猜。
 */
export function panelTrackOf(player: PlayerTracks | null, videoId: string, texts: readonly string[]): PlayerTrack | null {
  if (!player || player.videoId !== videoId) return null;
  const index = player.tracks.length === 1 ? 0 : player.hasDefault !== false ? player.defaultIndex : null;
  const track = index === null ? undefined : player.tracks[index];
  return track && track.lang && scriptFits(track.lang, texts) ? track : null;
}

/** 先按名字对照。菜单和播放器用了不同的界面语言时，只有语种和来源合起来能认出唯一一条才用。 */
function namedTrack(player: PlayerTracks | null, videoId: string, label: string): PlayerTrack | null {
  if (!player || player.videoId !== videoId) return null;
  const named = player.tracks.filter((track) => track.name === label);
  const auto = AUTO_MARK.test(label);
  const lang = langOfLabel(label);
  const sameLanguage = (track: PlayerTrack): boolean => track.lang === lang || track.lang.startsWith(lang + "-");
  if (named.length) {
    const [match] = named;
    if (named.length !== 1 || !match?.lang || (auto && match.kind !== AUTO_KIND)) return null;
    return lang === UNKNOWN_LANG || sameLanguage(match) ? match : null;
  }
  if (lang === UNKNOWN_LANG) return null;
  const matched = player.tracks.filter((track) => sameLanguage(track) && (track.kind === AUTO_KIND) === auto);
  return matched.length === 1 ? matched[0] ?? null : null;
}

/** 面板语言菜单上的名字认语言和来源，认不出来源的记人工。 */
export function trackOfLabel(label: string): CaptionTrack {
  const shown = label.trim() || UNNAMED_TRACK;
  return { trackId: `${TRACK_PREFIX}${shown}`, lang: langOfLabel(label), label: shown, kind: AUTO_MARK.test(label) ? "auto" : "human" };
}

function knownTrack(track: PlayerTrack): CaptionTrack {
  const shown = track.name || UNNAMED_TRACK;
  return { trackId: `${TRACK_PREFIX}${shown}`, lang: track.lang, label: shown, kind: track.kind === AUTO_KIND ? "auto" : "human" };
}

const unconfirmed = (lang: string): CaptionTrack =>
  ({ trackId: `${TRACK_PREFIX}${UNCONFIRMED_TRACK}`, lang, label: UNCONFIRMED_TRACK, kind: "unconfirmed" });

/** 旧面板有菜单，用它和播放器核对；新面板按默认轨判断。两种都要对照正文，不符或有歧义时不猜来源。 */
export function trackOfPanel(snapshot: Pick<PanelSnapshot, "videoId" | "label" | "cues" | "player">): CaptionTrack {
  const label = snapshot.label.trim();
  const texts = snapshot.cues.map((cue) => cue.text);
  const track = label ? namedTrack(snapshot.player, snapshot.videoId, label) : panelTrackOf(snapshot.player, snapshot.videoId, texts);
  if (track && (!label || scriptFits(track.lang, texts))) return knownTrack(track);
  if (label && !snapshot.player) {
    const shown = trackOfLabel(label);
    if (shown.lang !== UNKNOWN_LANG && scriptFits(shown.lang, texts)) return shown;
  }
  return unconfirmed(langOfText(texts));
}

/** 段落的时长按下一段的开始算，最后一段按视频剩下的时间、最多几秒。 */
export function timedCues(cues: readonly PanelCue[], durationSec: number): Cue[] {
  return cues.map((cue, index) => {
    if (cue.duration !== undefined) return { start: cue.start, duration: cue.duration, text: cue.text };
    const next = cues[index + 1]?.start;
    const end = next ?? (durationSec > cue.start ? Math.min(durationSec, cue.start + LAST_CUE_SEC) : cue.start + LAST_CUE_SEC);
    return { start: cue.start, duration: Math.max(0, end - cue.start), text: cue.text };
  });
}

export const cuesOf = (snapshot: PanelSnapshot): Cue[] => timedCues(snapshot.cues, snapshot.info.durationSec);

/**
 * 播放器取回的字幕标哪条轨：认出了就用那条轨的语言、来源和显示名；认不出记来源未确认，
 * 机器翻译的语言按译成的那种，别的按正文的文字认。
 */
export function trackOfPlayer(read: Pick<PlayerRead, "track" | "translatedTo" | "lines">): CaptionTrack {
  const { track } = read;
  const texts = read.lines.map((line) => line.text);
  if (track?.lang && scriptFits(track.lang, texts)) return knownTrack(track);
  return unconfirmed(read.translatedTo || langOfText(texts));
}

type Asked = { readonly ok: true; readonly answer: unknown } | { readonly ok: false; readonly failure: SiteFailure };

/** 问页面一句。超时报超时；送不到、页面没回话（内容脚本还没接上）都按连不上视频页。 */
async function ask(page: PageChannel, message: unknown, signal: AbortSignal, limitMs: number): Promise<Asked> {
  const timeout = AbortSignal.timeout(limitMs);
  try {
    const answer = await page.ask(message, AbortSignal.any([signal, timeout]));
    return answer === undefined || answer === null ? { ok: false, failure: fail("UNAVAILABLE", "no-page") } : { ok: true, answer };
  } catch {
    return { ok: false, failure: timeout.aborted || signal.aborted ? fail("TIMEOUT") : fail("UNAVAILABLE", "no-page") };
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });
}

function failureOfState(snapshot: PanelSnapshot): SiteFailure | null {
  switch (snapshot.state) {
    case "ready":
      return null;
    case "closed":
      return fail("PAGE_ACTION_NEEDED");
    case "reopen":
      return fail("PAGE_ACTION_NEEDED", "reopen");
    case "chapters":
      return fail("PAGE_ACTION_NEEDED", "chapters");
    case "filtered":
      return fail("PAGE_ACTION_NEEDED", "filtered");
    case "stale":
      return fail("UNAVAILABLE", "stale");
    case "no-entry":
      return fail("UNAVAILABLE", "no-entry");
    case "loading":
      return fail("UNAVAILABLE");
  }
}

async function readPanel(ref: VideoRef, ctx: SiteCtx, limitMs: number): Promise<SiteResult<PanelSnapshot>> {
  if (!ctx.page) return fail("UNAVAILABLE", "no-page");
  const asked = await ask(ctx.page, { type: "youtube.panel", req: { videoId: ref.videoId } }, ctx.signal, limitMs);
  if (!asked.ok) return asked.failure;
  const snapshot = panelSnapshotOf(asked.answer);
  if (!snapshot) return malformed("panel-shape");
  // 页面上已经不是这个视频，或者换视频的途中认不出是哪个视频：读到的一律不用。
  if (snapshot.videoId !== ref.videoId || (snapshot.player && snapshot.player.videoId !== ref.videoId)) return fail("VIDEO_CHANGED");
  return { ok: true, value: snapshot };
}

/** 两条路线交回正文前都要核对当前视频和刚加载的时长。读面板时还要确认正文、语言和搜索状态没有变化。 */
async function stillSame(ref: VideoRef, ctx: SiteCtx, limitMs: number, lines: readonly PanelCue[], snapshot?: PanelSnapshot): Promise<SiteFailure | null> {
  if (!ctx.page) return fail("UNAVAILABLE", "no-page");
  await pause(RECHECK_DELAY_MS, ctx.signal);
  const asked = await ask(ctx.page, { type: "youtube.current", req: { videoId: ref.videoId } }, ctx.signal, limitMs);
  if (!asked.ok) return asked.failure;
  const current = panelCurrentOf(asked.answer);
  if (!current) return malformed("current-shape");
  if (current.videoId !== ref.videoId) return fail("VIDEO_CHANGED");
  if (beyondDuration(lines, current.durationSec)) return malformed("caption-duration");
  if (snapshot && (current.stamp !== snapshot.stamp || current.label !== snapshot.label)) return fail("UNAVAILABLE", "stale");
  return null;
}

export interface YoutubeServiceOptions {
  readonly askTimeoutMs?: number;
  /** 页面上没有文字稿时读播放器取回的字幕；构建开关关着时没有，测试可以换替身或关掉。 */
  readonly caughtCaptions?: PlayerFallback | null;
}

export function createYoutubeService({ askTimeoutMs = ASK_TIMEOUT_MS, caughtCaptions = playerFallback }: YoutubeServiceOptions = {}): SiteService {
  // 一次读取里问到的那份快照：列轨和读正文共用，不跨读取操作。
  const snapshots = new WeakMap<SiteCtx, PanelSnapshot>();
  // 一次读取里读到的播放器字幕：一次读取只走一回，重新列轨也不再点。
  const fromPlayer = new WeakMap<SiteCtx, SiteResult<PlayerRead>>();

  /** 页面上没有文字稿：改读播放器取回的字幕。 */
  async function viaPlayer(fallback: PlayerFallback, ref: VideoRef, ctx: SiteCtx, snapshot: PanelSnapshot): Promise<SiteResult<PlayerRead>> {
    const done = fromPlayer.get(ctx);
    if (done) return done;
    const page = ctx.page;
    const read = page
      ? await fallback({ videoId: ref.videoId, durationSec: snapshot.info.durationSec, ask: (message) => ask(page, message, ctx.signal, askTimeoutMs) })
      : fail("UNAVAILABLE", "no-page");
    fromPlayer.set(ctx, read);
    return read;
  }
  return {
    rules: youtubeRules,

    async readVideoInfo(ref, ctx) {
      const read = await readPanel(ref, ctx, askTimeoutMs);
      if (!read.ok) return read;
      snapshots.set(ctx, read.value);
      const { info } = read.value;
      const value: VideoInfo = {
        ref: { platform: "youtube", videoId: ref.videoId },
        title: info.title,
        author: info.author,
        description: info.description,
        durationSec: info.durationSec,
        ...(info.channelId ? { channel: { platform: "youtube", channelId: info.channelId } } : {}),
      };
      return { ok: true, value };
    },

    async listCaptionTracks(info, ctx, options) {
      let snapshot = options?.fresh ? undefined : snapshots.get(ctx);
      if (!snapshot) {
        const read = await readPanel(info.ref, ctx, askTimeoutMs);
        if (!read.ok) return read;
        snapshot = read.value;
        snapshots.set(ctx, snapshot);
      }
      const failure = failureOfState(snapshot);
      if (failure && snapshot.state === "no-entry" && caughtCaptions) {
        const read = await viaPlayer(caughtCaptions, info.ref, ctx, snapshot);
        // 交给上层核对以往读到的轨道，避免把暂时缺失报成没有字幕。
        if (!read.ok && read.code === "NO_CAPTIONS") return { ok: true, value: [] };
        return read.ok ? { ok: true, value: [trackOfPlayer(read.value)] } : read;
      }
      return failure ?? { ok: true, value: [trackOfPanel(snapshot)] };
    },

    // 页面和播放器都认得这个视频，且页面没有入口、播放器能正常播又没有字幕，两边对得上才报没有字幕。
    async knownNoCaptions(ref, ctx) {
      if (!ctx.page) return false;
      const asked = await ask(ctx.page, { type: "youtube.tracks", req: { videoId: ref.videoId } }, ctx.signal, Math.min(askTimeoutMs, TRACKS_TIMEOUT_MS));
      if (!asked.ok) return false;
      const answer = panelTracksOf(asked.answer);
      return answer?.videoId === ref.videoId && answer.noEntry && playerHasNoCaptions(answer.player, ref.videoId);
    },

    async readCaptions(info, track, ctx) {
      const snapshot = snapshots.get(ctx);
      if (!snapshot) return fail("UNAVAILABLE", "stale");
      const player = snapshot.state === "no-entry" ? fromPlayer.get(ctx) : undefined;
      if (player?.ok && trackOfPlayer(player.value).trackId === track.trackId) {
        const changed = await stillSame(info.ref, ctx, askTimeoutMs, player.value.lines);
        return changed ?? { ok: true, value: timedCues(player.value.lines, info.durationSec), readVia: "player" };
      }
      const failure = failureOfState(snapshot);
      if (failure) return failure;
      // 面板上的轨换了（用户在面板里换了语言）：这份不是要的那条。
      if (trackOfPanel(snapshot).trackId !== track.trackId) return fail("UNAVAILABLE", "stale");
      const changed = await stillSame(info.ref, ctx, askTimeoutMs, snapshot.cues, snapshot);
      return changed ?? { ok: true, value: cuesOf(snapshot), readVia: "panel" };
    },

    ...(commentReader ? { readTopComments: commentReader(ask) } : {}),
  };
}

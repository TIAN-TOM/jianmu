// 页面上没有文字稿时的后备：经内容脚本要播放器自己取回的字幕，按不可信输入核对归属、形状和时长，认出它是播放器上的哪条轨。
// 不发请求；机器翻译的也用，交回译成的语言。只从 service.ts 的构建开关分支引用，开关关着时整个模块不进包。
import type { SiteFailure, SiteResult } from "../types.ts";
import { parsePlaybackVtt } from "../../core/transcript/import-file.ts";
import { subtitleTimelineMismatch } from "../../core/transcript/mismatch.ts";
import { parseCaptionJson, type CaptionLine } from "./caption-json.ts";
import { fail, malformed } from "./failure.ts";
import { captionReplyOf, type CaptionRequest, type PlayerCaption } from "./page/caption-types.ts";
import { appendCue, beyondDuration, PANEL_LIMITS, type PlayerTrack, type PlayerTracks } from "./page/panel-types.ts";
import { AUTO_KIND } from "./page/values.ts";

/** 读到的播放器字幕：一句一句的正文；认出的轨（认不出是 null）；机器翻译时是译成的语言，不是时是空串。 */
export interface PlayerRead {
  readonly lines: readonly CaptionLine[];
  readonly track: PlayerTrack | null;
  readonly translatedTo: string;
}

export type PageAsked = { readonly ok: true; readonly answer: unknown } | { readonly ok: false; readonly failure: SiteFailure };

export interface PlayerFallbackInput {
  readonly videoId: string;
  /** 页面上视频的时长，读不到是 0。 */
  readonly durationSec: number;
  readonly ask: (message: CaptionRequest) => Promise<PageAsked>;
}

export type PlayerFallback = (input: PlayerFallbackInput) => Promise<SiteResult<PlayerRead>>;

/** 播放器的轨里按语言和是不是自动生成只对上一条时就是它；机器翻译的、视频对不上的、对上几条的都认不出。 */
export function trackOfCaption(player: PlayerTracks | null, caption: PlayerCaption): PlayerTrack | null {
  if (!player || player.videoId !== caption.videoId || caption.translated) return null;
  const matched = player.tracks.filter((track) => track.lang === caption.lang && (track.kind === AUTO_KIND) === caption.auto);
  return matched.length === 1 && matched[0] ? matched[0] : null;
}

// 只辨认播放器自己返回的格式。WebVTT 必须能核对片长、语种和完整的起止时间，不把分片当整份。
function captionLines(caption: PlayerCaption, durationSec: number): CaptionLine[] | null {
  if (!/^\ufeff?WEBVTT/.test(caption.text)) return parseCaptionJson(caption.text, PANEL_LIMITS);
  if (!(durationSec > 0)) return null;
  const entries = parsePlaybackVtt(caption.text, caption.translated ? caption.targetLang : caption.lang);
  if (!entries || subtitleTimelineMismatch(entries, durationSec)) return null;
  const lines: CaptionLine[] = [];
  let total = 0;
  for (const entry of entries) {
    total += entry.text.length;
    if (total > PANEL_LIMITS.totalText || !appendCue(lines, entry, PANEL_LIMITS)) return null;
  }
  return lines;
}

export const readCaughtCaptions: PlayerFallback = async ({ videoId, durationSec, ask }) => {
  const asked = await ask({ type: "youtube.caughtCaptions", req: { videoId } });
  if (!asked.ok) return asked.failure;
  const reply = captionReplyOf(asked.answer);
  if (!reply) return malformed("player-reply");
  switch (reply.outcome) {
    case "video-changed":
      return fail("VIDEO_CHANGED");
    case "ad":
      return fail("PAGE_ACTION_NEEDED", "ad");
    case "on-missed":
      return fail("UNAVAILABLE", "player-missed");
    case "no-captions":
      return fail("NO_CAPTIONS");
    case "no-button":
    case "not-caught":
      return fail("UNAVAILABLE", "player-none");
    case "caught":
      break;
  }
  const { caption } = reply;
  if (!caption) return malformed("player-reply");
  // 接住的不是要读的这个视频：一律不用。
  if (caption.videoId !== videoId || (reply.player && reply.player.videoId !== videoId)) return fail("VIDEO_CHANGED");
  const lines = captionLines(caption, durationSec);
  if (!lines) return malformed("player-captions");
  if (beyondDuration(lines, durationSec)) return malformed("player-duration");
  return { ok: true, value: { lines, track: trackOfCaption(reply.player, caption), translatedTo: caption.translated ? caption.targetLang : "" } };
};

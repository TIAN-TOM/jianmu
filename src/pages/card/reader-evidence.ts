// 卡片只显示手头已有的来源和 UP 主分段。缓存命中说明这次从本机读，不证明最初走过哪条路径。
import { subtitleTimelineMismatch } from "../../core/transcript/mismatch.ts";
import type { CaptionReadPath } from "../../core/transcript/sources.ts";
import { parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import { canKeepCreatorChapters, type ChapterView, type TranscriptFailure, type TranscriptView } from "../../shared/messages/transcript.ts";
import { captionsInPage } from "../../sites/rules.ts";

export type LineOrigin = CaptionReadPath | "local" | "imported" | "official";
const ROUNDING_SEC = 1;

export function lineOrigin(video: VideoKey, view: TranscriptView | null): LineOrigin | null {
  const ref = parseVideoKey(video);
  if (!ref || !view || view.video !== video || view.transcript.ref.video !== video) return null;
  const kind = view.transcript.ref.kind;
  if (kind === "imported") return view.transcript.fileName ? "imported" : null;
  if (view.fromCache) return "local";
  if (view.subtitleMismatch || view.refreshMismatched) return null;
  const viaPage = captionsInPage(ref.platform);
  if (kind === "official-ai") return viaPage ? null : "official";
  if (viaPage) return view.readVia === "panel" || view.readVia === "player" ? view.readVia : null;
  return view.readVia === "track" ? "track" : null;
}

// 换语言失败时屏幕上还是原来的字幕。只保留原先已核对的分段，新回复有矛盾时两份都不用。
function stillApplies(view: TranscriptView, failure: TranscriptFailure): boolean {
  if (!canKeepCreatorChapters(failure) || (failure.chapterVideo && failure.chapterVideo !== view.video)) return false;
  const { info, chapters } = failure;
  if (info) {
    if (info.title && view.info.title && info.title !== view.info.title) return false;
    if (info.author && view.info.author && info.author !== view.info.author) return false;
    if (info.durationSec > 0 && Math.abs(info.durationSec - view.info.durationSec) > ROUNDING_SEC) return false;
  }
  if (!chapters?.length) return true;
  return failure.chapterVideo === view.video && Array.isArray(chapters) && chapters.length === view.chapters.length && chapters.every((row, at) => {
    const saved = view.chapters[at];
    return saved && row?.title === saved.title && row.start === saved.start && row.end === saved.end;
  });
}

/** 来源和时长必须属于本片、本分 P。时间倒退、越界或夹有缺失行时，不用其中一部分冒充完整分段。 */
export function creatorSections(video: VideoKey, result: TranscriptView | TranscriptFailure | null, latest?: TranscriptFailure | null): readonly ChapterView[] {
  const ref = parseVideoKey(video);
  if (!ref?.segment || captionsInPage(ref.platform) || !result?.info || !Array.isArray(result.chapters) || !result.chapters.length) return [];
  const { durationSec, segments } = result.info;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [];
  if ("ok" in result) {
    if (result.chapterVideo !== video || !canKeepCreatorChapters(result)) return [];
  } else {
    if (result.video !== video || result.transcript.ref.video !== video || result.subtitleMismatch || result.refreshMismatched) return [];
    if (latest && !stillApplies(result, latest)) return [];
    if (subtitleTimelineMismatch(result.transcript.cues, durationSec)) return [];
  }
  if (segments !== undefined && !Array.isArray(segments)) return [];
  if (segments?.length) {
    const matching = segments.filter((part) => part?.index === ref.segment);
    const part = matching[0];
    if (!part || matching.length !== 1 || !Number.isFinite(part.durationSec) || part.durationSec < 0) return [];
    if (part.durationSec > 0 && Math.abs(part.durationSec - durationSec) > ROUNDING_SEC) return [];
  }
  let previous = -1;
  for (const chapter of result.chapters) {
    if (typeof chapter?.title !== "string" || !chapter.title.trim()) return [];
    const { start, end } = chapter;
    if (!Number.isFinite(start) || start < 0 || start <= previous || start >= durationSec) return [];
    if (end !== null && (!Number.isFinite(end) || end <= start || end > durationSec + ROUNDING_SEC)) return [];
    previous = start;
  }
  return result.chapters;
}

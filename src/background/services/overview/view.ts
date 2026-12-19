// 交给页面和卡片的概览：只有生效中的章节、金句、结论和失败区间，加上各部分依据的字幕指纹。重新生成写到一半的草稿和其余来历都不给。
import { hasAnalysisContent } from "../../../core/ai/verdict.ts";
import { normalizeAnalysisFailures, overviewTranscriptBasis, type OverviewRecord } from "../../../core/notes/records.ts";
import type { VideoKey } from "../../../core/video-ref.ts";
import type { OverviewResultView } from "../../../shared/messages/overview.ts";
import type { OverviewView } from "../../../shared/messages/transcript.ts";
import type { Saved } from "./persist.ts";

export function hasVerdict(record: OverviewRecord): boolean {
  const summary = record.analysis.verdict?.summary;
  return typeof summary === "string" && summary.trim() !== "";
}

function recordView(record: OverviewRecord): OverviewView {
  const transcriptBasis = overviewTranscriptBasis(record.parts);
  return { analysis: record.analysis, analysisFailures: normalizeAnalysisFailures(record.analysisFailures), ...(transcriptBasis ? { transcriptBasis } : {}) };
}

/** 生效中的那份；章节、金句、结论都没有时不给（只有草稿的也一样）。 */
export function overviewView(record: OverviewRecord | null): OverviewView | undefined {
  if (!record || (!hasAnalysisContent(record.analysis) && !hasVerdict(record))) return undefined;
  return recordView(record);
}

/** 本机存着、直接交回去的那份：照实带上失败区间和依据的字幕指纹。 */
export function storedView(video: VideoKey, record: OverviewRecord): OverviewResultView {
  const view = recordView(record);
  return { video, ...view, fromCache: true, failedChunks: view.analysisFailures.length };
}

/** 刚生成的结果。只有字幕分块生成才有分块数，写入时的内部状态不交给页面。 */
export function savedView(video: VideoKey, saved: Saved, chunkCount?: number): OverviewResultView {
  return {
    video,
    analysis: saved.analysis,
    analysisFailures: [...saved.analysisFailures],
    ...(saved.transcriptBasis ? { transcriptBasis: saved.transcriptBasis } : {}),
    fromCache: false,
    failedChunks: saved.analysisFailures.length,
    ...(chunkCount === undefined ? {} : { chunkCount }),
    ...(saved.saveFailed ? { saveFailed: true } : {}),
  };
}

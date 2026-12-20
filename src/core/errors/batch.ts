// 批次的错误码：速览列表有变化或不在了，另一步或另一批还在跑，确认之前没清点过。
import type { ErrorCopy } from "./copy.ts";

export type BatchErrorCode = "TRIAGE_LIST_CLEARED" | "TRIAGE_LIST_CHANGED" | "BATCH_RUNNING" | "BATCH_NOT_COUNTED";

export const BATCH_ERROR_TEXT: Readonly<Record<BatchErrorCode, ErrorCopy>> = {
  TRIAGE_LIST_CHANGED: {
    cause: "待处理的视频有变化。",
    impact: "这一步没有开始，也没有使用 API 额度。",
    next: "请核对更新后的列表，再点开始。",
  },
  TRIAGE_LIST_CLEARED: {
    cause: "本机没有可用的速览列表。可能还没读取、已清除，或已超过 30 天的保存期限。",
    impact: "这一步没有开始，也没有使用 API 额度。",
    next: "先点「读取我的稍后再看」，重新读取列表。",
  },
  BATCH_RUNNING: { cause: "上一批任务尚未结束。", impact: "这次没有开始新的一批。", next: "请等上一批任务结束后再试。" },
  BATCH_NOT_COUNTED: {
    cause: "当前没有需要生成概览的视频。",
    impact: "这次未开始生成，也没有使用 API 额度。",
    next: "如果刚打开了其他视频，请再次点击「本窗口全部生成」重新统计。",
  },
};

export const BATCH_ERROR_TEXT_EN: Readonly<Record<BatchErrorCode, ErrorCopy>> = {
  TRIAGE_LIST_CHANGED: {
    cause: "The list of videos to process has changed.",
    impact: "This step didn't start, so no API credit was used.",
    next: "Check the updated list, then start.",
  },
  TRIAGE_LIST_CLEARED: {
    cause: "No Watch Later list is available on this device. It may never have been loaded, may have been cleared, or may have expired after 30 days.",
    impact: "This step didn't start, so no API credit was used.",
    next: "First, click “Load my Watch Later” to load the list again.",
  },
  BATCH_RUNNING: { cause: "The previous batch is still running.", impact: "No new batch was started.", next: "Wait for it to finish, then click again." },
  BATCH_NOT_COUNTED: {
    cause: "No videos need an overview right now.",
    impact: "Nothing started, so no API credit was used.",
    next: "If you've opened new videos, click “Generate all in this window” again to check.",
  },
};

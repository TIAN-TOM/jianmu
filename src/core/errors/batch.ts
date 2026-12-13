// 批次的错误码：速览列表有变化或不在了，另一步或另一批还在跑，确认之前没清点过。
import type { ErrorCopy } from "./copy.ts";

export type BatchErrorCode = "TRIAGE_LIST_CLEARED" | "TRIAGE_LIST_CHANGED" | "BATCH_RUNNING" | "BATCH_NOT_COUNTED";

export const BATCH_ERROR_TEXT: Readonly<Record<BatchErrorCode, ErrorCopy>> = {
  TRIAGE_LIST_CHANGED: {
    cause: "待处理的视频有变化。",
    impact: "这一步没有开始，未消耗额度。",
    next: "请核对更新后的列表，再点开始。",
  },
  TRIAGE_LIST_CLEARED: {
    cause: "速览的列表不在了：没读过、已经清除，或者过了 30 天。",
    impact: "这一步没有开始，不花额度。",
    next: "先点「读取我的稍后再看」重新读一遍。",
  },
  BATCH_RUNNING: { cause: "上一批还在做，或者还在收尾。", impact: "这次没有开始新的一批。", next: "等它结束再点。" },
  BATCH_NOT_COUNTED: {
    cause: "清点下来没有要新生成的视频。",
    impact: "这次没有开始，不花额度。",
    next: "开了新视频的话，再点一次「本窗口全部生成」重新清点。",
  },
};

export const BATCH_ERROR_TEXT_EN: Readonly<Record<BatchErrorCode, ErrorCopy>> = {
  TRIAGE_LIST_CHANGED: {
    cause: "The list of videos to process has changed.",
    impact: "This step didn't start or use any API credit.",
    next: "Check the updated list before starting again.",
  },
  TRIAGE_LIST_CLEARED: {
    cause: "The Watch Later list is unavailable. It was never loaded, has been cleared, or is more than 30 days old.",
    impact: "This step didn't start, so it didn't use any API credit.",
    next: "Click “Load my Watch Later” to load it again first.",
  },
  BATCH_RUNNING: { cause: "The previous batch is still running or finishing up.", impact: "No new batch was started.", next: "Wait for it to finish, then click again." },
  BATCH_NOT_COUNTED: {
    cause: "There are no videos that need generating.",
    impact: "Nothing started, so this didn't use any API credit.",
    next: "If you've opened new videos, click “Generate all in this window” again to check.",
  },
};

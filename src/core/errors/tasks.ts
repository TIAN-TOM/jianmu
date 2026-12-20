// 任务的错误码：任务没了、同一个视频已经有任务在跑、卡片上生成得太频繁。
import type { ErrorCopy } from "./copy.ts";

export type TaskErrorCode = "TASK_NOT_FOUND" | "TASK_ALREADY_RUNNING" | "CARD_RATE_LIMITED";

export const TASK_ERROR_TEXT: Readonly<Record<TaskErrorCode, ErrorCopy>> = {
  TASK_NOT_FOUND: { cause: "这个任务已经结束了。" },
  TASK_ALREADY_RUNNING: { cause: "这个视频已有任务正在运行。", impact: "这次没有开始新任务，也没有使用 API 额度。", next: "请等当前任务结束，或先停止该任务再试。" },
  CARD_RATE_LIMITED: {
    cause: "概览、提问、翻译和整理字幕合计每分钟最多 3 次。",
    impact: "这次没有开始新任务，也没有使用 API 额度。",
    next: "请等一分钟再试。",
  },
};

export const TASK_ERROR_TEXT_EN: Readonly<Record<TaskErrorCode, ErrorCopy>> = {
  TASK_NOT_FOUND: { cause: "This task has already finished." },
  TASK_ALREADY_RUNNING: { cause: "A task is already running for this video.", impact: "Nothing new started, so no API credit was used.", next: "Wait for it to finish, or stop it first and start again." },
  CARD_RATE_LIMITED: {
    cause: "Overviews, questions, translation and subtitle cleanup share a limit of 3 requests per minute.",
    impact: "No new task started and no API credit was used.",
    next: "Try again in a minute.",
  },
};

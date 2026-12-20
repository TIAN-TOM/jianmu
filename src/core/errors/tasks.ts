// 任务的错误码：任务没了、同一个视频已经有任务在跑、卡片上生成得太频繁。
import type { ErrorCopy } from "./copy.ts";

export type TaskErrorCode = "TASK_NOT_FOUND" | "TASK_ALREADY_RUNNING" | "CARD_RATE_LIMITED";

export const TASK_ERROR_TEXT: Readonly<Record<TaskErrorCode, ErrorCopy>> = {
  TASK_NOT_FOUND: { cause: "这个任务已经结束了。" },
  TASK_ALREADY_RUNNING: { cause: "这个视频已有任务正在运行。", impact: "这次没有开始新任务，也没有使用 API 额度。", next: "请等当前任务结束，或先停止该任务再试。" },
  CARD_RATE_LIMITED: {
    cause: "卡片请求已达每分钟 3 次的上限。生成、补全或重新生成概览，以及提问，共用这一上限。",
    impact: "这次没有开始新任务，也没有使用 API 额度。",
    next: "请等一分钟再试，或改用侧边栏。",
  },
};

export const TASK_ERROR_TEXT_EN: Readonly<Record<TaskErrorCode, ErrorCopy>> = {
  TASK_NOT_FOUND: { cause: "This task has already finished." },
  TASK_ALREADY_RUNNING: { cause: "A task is already running for this video.", impact: "Nothing new started, so no API credit was used.", next: "Wait for it to finish, or stop it first and start again." },
  CARD_RATE_LIMITED: {
    cause: "You’ve reached the card’s limit of 3 requests per minute. It covers generating, completing or regenerating overviews and asking questions.",
    impact: "No new task started and no API credit was used.",
    next: "Try again in a minute or use the side panel.",
  },
};

// 任务的错误码给用户看的三段话，繁体这份。码由简体那份（tasks.ts）定，少一条、多一条，类型检查就报错。
import type { ErrorCopy } from "./copy.ts";
import type { TaskErrorCode } from "./tasks.ts";

export const TASK_ERROR_TEXT_HANT: Readonly<Record<TaskErrorCode, ErrorCopy>> = {
  TASK_NOT_FOUND: { cause: "這個任務已經結束了。" },
  TASK_ALREADY_RUNNING: { cause: "這部影片已有任務正在執行。", impact: "這次沒有開始新任務，也沒有使用 API 額度。", next: "請等目前的任務結束，或先停止該任務再試。" },
  CARD_RATE_LIMITED: {
    cause: "卡片請求已達每分鐘 3 次的上限。生成、補齊或重新生成概覽，以及提問，共用這個上限。",
    impact: "這次沒有開始新任務，也沒有使用 API 額度。",
    next: "請等一分鐘再試，或改用側邊欄。",
  },
};

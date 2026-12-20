// 批次的错误码给用户看的三段话，繁体这份。码由简体那份（batch.ts）定，少一条、多一条，类型检查就报错。
import type { BatchErrorCode } from "./batch.ts";
import type { ErrorCopy } from "./copy.ts";

export const BATCH_ERROR_TEXT_HANT: Readonly<Record<BatchErrorCode, ErrorCopy>> = {
  TRIAGE_LIST_CHANGED: {
    cause: "待處理的影片有變動。",
    impact: "這一步未開始，也沒有使用 API 額度。",
    next: "請先確認更新後的清單，再點選開始。",
  },
  TRIAGE_LIST_CLEARED: {
    cause: "本機沒有可用的速覽清單。清單可能從未載入、已清除，或已超過 30 天的保存期限。",
    impact: "這一步未開始，也沒有使用 API 額度。",
    next: "先點選「讀取我的稍後再看」，重新讀取清單。",
  },
  BATCH_RUNNING: { cause: "上一批任務尚未結束。", impact: "這次沒有開始新的一批。", next: "請等上一批任務結束後再試。" },
  BATCH_NOT_COUNTED: {
    cause: "目前沒有需要生成概覽的影片。",
    impact: "這次未開始生成，也沒有使用 API 額度。",
    next: "如果剛開啟其他影片，請再點選「本視窗全部生成」重新統計。",
  },
};

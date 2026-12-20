// 概览的错误码给用户看的三段话，繁体这份。码由简体那份（overview.ts）定，少一条、多一条，类型检查就报错。
import type { ErrorCopy } from "./copy.ts";
import type { OverviewErrorCode } from "./overview.ts";

const MAYBE_BILLED = "這次未取得結果，但請求已送出，仍可能產生費用。已儲存的內容不受影響。";
const SWITCH_MODEL = "請再試一次。如果還是失敗，請到設定頁的「按功能選模型」為「概覽」更換模型。";

export const OVERVIEW_ERROR_TEXT_HANT: Readonly<Record<OverviewErrorCode, ErrorCopy>> = {
  NO_TRANSCRIPT: {
    cause: "這部影片沒有可用的字幕。",
    impact: "無法生成概覽，這次沒有使用 API 額度。",
    next: "如果你有這部影片的字幕檔案，可以點選「匯入字幕檔案」。",
  },
  EMPTY_ANALYSIS: { cause: "模型沒有寫出有效的章節或金句。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  ANALYSIS_PARSE_FAILED: { cause: "模型傳回的概覽格式不正確，簡幕無法讀取。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  NO_ANALYSIS: { cause: "目前沒有可補齊的概覽。", next: "先點選「生成概覽」。" },
  FAILED_CHUNKS_MISMATCH: {
    cause: "簡幕無法確認這份概覽是否符合目前的字幕和輸出語言。",
    impact: "無法只重試失敗的部分，這次沒有使用 API 額度。",
    next: "若要全部重做，請點選「重新生成概覽」。",
  },
  NO_OFFICIAL_SUMMARY: {
    cause: "這部影片沒有官方總結。",
    impact: "無法根據官方總結產生結論，這次沒有使用 API 額度。",
    next: "可以點選「生成概覽」，改用字幕整理重點。",
  },
  EMPTY_VERDICT: { cause: "模型沒有寫出有效的結論。", impact: MAYBE_BILLED, next: "再試一次。" },
  WHOLE_CHUNK_TOO_BIG: {
    cause: "使用「盡量整份」時，這次請求逾時或超過模型的輸入上限。",
    impact: MAYBE_BILLED,
    next: "請將設定頁的「概覽分塊」改為「自動」或「較長」，再點選「生成概覽」。",
  },
};

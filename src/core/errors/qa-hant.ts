// 问答和选字解释的错误码给用户看的三段话，繁体这份。码由简体那份（qa.ts）定，少一条、多一条，类型检查就报错。
import type { ErrorCopy } from "./copy.ts";
import type { QaErrorCode } from "./qa.ts";

export const QA_ERROR_TEXT_HANT: Readonly<Record<QaErrorCode, ErrorCopy>> = {
  EMPTY_QUESTION: { cause: "問題是空的。", next: "先輸入問題。" },
  QUESTION_TOO_LONG: { cause: "問題超過了 2000 個字元。", impact: "問題沒有送出，這次沒有使用 API 額度。", next: "請縮短問題後再試。" },
  QA_INPUT_TOO_LONG: {
    cause: "這次提問所需的字幕超過模型的輸入上限。",
    impact: "這次未能取得回答。",
    next: "請把問題說得更具體，或到設定頁的「按功能選模型」為「問答」選擇支援更長上下文的模型。",
  },
  QA_PARSE_FAILED: {
    cause: "模型傳回的回答格式不正確，簡幕無法讀取。",
    impact: "未能取得回答，但請求已送出，仍可能產生費用。",
    next: "請再試一次。如果還是失敗，請到設定頁的「按功能選模型」為「問答」更換模型。",
  },
  EMPTY_SELECTION: { cause: "沒有選取任何文字。", next: "先在字幕裡選取要解釋的文字。" },
};

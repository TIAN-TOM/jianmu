// 翻译的错误码给用户看的三段话，繁体这份。码由简体那份（translate.ts）定，少一条、多一条，类型检查就报错。
import type { ErrorCopy } from "./copy.ts";
import type { TranslateErrorCode } from "./translate.ts";

export const TRANSLATE_ERROR_TEXT_HANT: Readonly<Record<TranslateErrorCode, ErrorCopy>> = {
  TRANSLATE_PARSE_FAILED: {
    cause: "模型傳回的字幕格式不正確，簡幕無法讀取。",
    impact: "部分字幕未能處理。已送出的請求仍可能產生費用，先前儲存的內容不受影響。",
    next: "請再試一次。若仍無法處理，請到設定頁的「按功能選模型」更換翻譯或整理字幕所用的模型。",
  },
};

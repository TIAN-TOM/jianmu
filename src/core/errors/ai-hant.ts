// 模型服务的错误码给用户看的三段话，繁体这份。码由简体那份（ai.ts）定，少一条、多一条，类型检查就报错。
import type { AiErrorCode } from "./ai.ts";
import type { ErrorCopy } from "./copy.ts";

const NOT_SENT = "這次沒有送出請求，也沒有使用 API 額度。";
const NO_RESULT = "這次未取得結果，已儲存的內容不受影響。";
const MAYBE_BILLED = "這次未取得結果，但請求已送出，仍可能產生費用。已儲存的內容不受影響。";
const THINKING_EXHAUSTED = "模型在推理時已達到輸出上限，未能產生回覆。";
const SWITCH_MODEL = "請再試一次。如果仍無法使用，請到設定頁更換模型。";

export const AI_ERROR_TEXT_HANT: Readonly<Record<AiErrorCode, ErrorCopy>> = {
  NO_AI_CONFIG: { cause: "AI 服務還沒設定好。", impact: NOT_SENT, next: "請到設定頁選擇服務商和模型，視需要填寫 API 金鑰，再點選「儲存」。" },
  NO_DATA_CONSENT: { cause: "尚未同意資料說明。", impact: "簡幕這次沒有將任何內容傳給模型服務。", next: "請到設定頁閱讀資料說明，勾選「我已了解」。" },
  NEED_HOST_PERMISSION: {
    cause: "簡幕尚未取得存取這個 API 網址的權限。",
    impact: NOT_SENT,
    next: "請在設定頁點選「儲存」，再依瀏覽器提示允許存取。",
  },
  INVALID_BASE_URL: { cause: "API 網址無效。", impact: NOT_SENT, next: "請到設定頁確認 API 網址。" },
  INVALID_AI_KEY: { cause: "AI 服務拒絕了這組 API 金鑰。", impact: NO_RESULT, next: "請在設定頁確認金鑰和 API 網址是否來自同一家服務商。" },
  AI_LOCAL_ORIGIN_REJECTED: {
    cause: "本機的模型服務拒絕了來自瀏覽器擴充功能的請求，多半不是金鑰的問題。",
    impact: NO_RESULT,
    next: "用的是 Ollama 的話，在啟動它的環境裡把 OLLAMA_ORIGINS 設成 chrome-extension://*，再重新啟動 Ollama。",
  },
  MODEL_OR_ENDPOINT_NOT_FOUND: {
    cause: "AI 服務找不到這個模型或端點。",
    impact: NO_RESULT,
    next: "請在設定頁確認模型名稱和 API 網址，也可以點選「儲存並取得模型清單」後從清單中選擇。",
  },
  AI_RATE_LIMITED: { cause: "AI 服務正在限制請求頻率，也可能是帳戶額度用完了。", impact: NO_RESULT, next: "請稍候幾分鐘再試。若仍無法使用，請到服務商後台查看剩餘額度。" },
  AI_SERVICE_BUSY: { cause: "AI 服務暫時忙碌或發生錯誤。", impact: NO_RESULT, next: "稍後再試。" },
  AI_SERVICE_ERROR: { cause: "AI 服務發生錯誤。", impact: NO_RESULT, next: "請稍後再試。如果問題持續，請到設定頁點選「儲存並測試連線」查看原因。" },
  AI_NETWORK_ERROR: {
    cause: "連不上 AI 服務。",
    impact: NO_RESULT,
    next: "請檢查網路連線及設定頁的 API 網址。學校或公司的網路可能限制存取這項服務，可以換個網路再試。",
  },
  AI_REDIRECT_BLOCKED: {
    cause: "服務要求將請求重新導向其他網址。",
    impact: "為了保護 API 金鑰，簡幕沒有把請求轉送到新網址，因此未能取得結果。",
    next: "請在設定頁改用服務商提供的最終 API 網址。",
  },
  ANTHROPIC_WORKSPACE_REQUIRED: {
    cause: "這組金鑰未指定工作區，服務商不接受。",
    impact: NO_RESULT,
    next: "請在服務商後台建立指定工作區的金鑰，再填入設定頁。",
  },
  AI_HARD_TIMEOUT: { cause: "模型回應逾時，簡幕已停止這次請求。", impact: MAYBE_BILLED, next: "請稍後再試。若仍逾時，請到設定頁改用回應較快的模型。" },
  AI_IDLE_TIMEOUT: { cause: "模型的回覆在傳輸時中斷。", impact: MAYBE_BILLED, next: "再試一次。" },
  AI_REFUSED: { cause: "模型拒絕了這次請求。", impact: MAYBE_BILLED, next: "請到設定頁更換模型後再試。原本的模型可能仍會拒絕請求。" },
  EMPTY_AI_RESPONSE: { cause: "模型沒有傳回內容。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  AI_RESPONSE_TOO_LARGE: { cause: "模型的回覆超過大小限制，簡幕無法接收。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  AI_RESPONSE_TRUNCATED: { cause: "模型尚未完成回覆就停止了。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  AI_THINKING_EXHAUSTED: {
    cause: THINKING_EXHAUSTED,
    impact: MAYBE_BILLED,
    next: "到設定頁的「推理強度」把這項功能調低一級再試。也可以在「按功能選模型」裡替它換個模型。",
  },
  AI_THINKING_EXHAUSTED_LOCKED: {
    cause: THINKING_EXHAUSTED,
    impact: MAYBE_BILLED,
    next: "目前無法再降低這個模型的推理強度。請到設定頁的「按功能選模型」為這項功能更換模型後再試。",
  },
  TASK_CANCELED: { cause: "這次操作已停止。", impact: "已送出的請求仍可能產生費用。" },
  AI_REQUEST_FAILED: { cause: "AI 請求失敗。", impact: NO_RESULT, next: "稍後再試。" },
};

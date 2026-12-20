// 后台路由的错误码给用户看的三段话，繁体这份。码由简体那份（routing.ts）定，少一条、多一条，类型检查就报错。
import type { ErrorCopy } from "./copy.ts";
import type { RoutingErrorCode } from "./routing.ts";

const NOT_ABOUT_ACCOUNTS = "這和影片網站的帳號、模型服務的金鑰和網路都無關。";

export const ROUTING_ERROR_TEXT_HANT: Readonly<Record<RoutingErrorCode, ErrorCopy>> = {
  FORBIDDEN: { cause: "目前的頁面不允許這項操作。", impact: "這項操作未執行。" },
  UNKNOWN_ROUTE: {
    cause: "簡幕的背景程式仍在執行舊版，無法處理這個請求。",
    impact: "這項操作未執行，筆記和概覽不受影響。",
    next: "重新載入簡幕後再試。",
  },
  NOT_ENABLED: { cause: "還沒啟用簡幕。", impact: "簡幕未讀取內容，也沒有傳給模型。", next: "在側邊欄或設定頁點選「啟用簡幕」。" },
  INVALID_REQUEST: { cause: "請求的內容不正確。", impact: "這次請求未處理。", next: "請關閉這個頁面，重新開啟後再試。" },
  CARD_DISABLED: { cause: "播放頁卡片已在設定中關閉。", next: "請到設定頁的「播放頁」區塊開啟卡片，或使用側邊欄。" },
  STORAGE_FULL: {
    cause: "瀏覽器給簡幕的儲存空間滿了。",
    impact: "這次未能儲存，原有的資料不受影響。",
    next: "請到設定頁點選「清除快取」釋出空間，再試一次。筆記和概覽都會保留。",
  },
  BACKGROUND_FAILED: { cause: "簡幕的背景程式發生錯誤。", impact: "這次操作未完成。", next: "稍後再試。" },
  BACKGROUND_UNREACHABLE: {
    cause: "簡幕的背景程式沒有回應，請求沒送出去。",
    impact: `這次沒有將請求傳給模型，也沒有使用 API 額度。${NOT_ABOUT_ACCOUNTS}`,
    next:
      "請到瀏覽器的擴充功能管理頁面停用簡幕，重新啟用後再試一次。這樣不會刪除筆記和概覽。"
      + "若仍需重新安裝，請先在設定頁點選「匯出備份」。移除簡幕會清除目前 Chrome 設定檔中的簡幕筆記和概覽。重新安裝後可用「還原備份」匯回。",
  },
  BACKGROUND_DROPPED: {
    cause: "處理請求時與簡幕的背景程式中斷連線，未收到結果。",
    impact: `請求可能已傳給模型，仍可能產生費用。${NOT_ABOUT_ACCOUNTS}`,
    next: "請先不要重試。稍後再開啟這部影片，確認結果是否已儲存。",
  },
};

// 解释当前画面的错误码给用户看的三段话，繁体这份。码由简体那份（frame.ts）定，少一条、多一条，类型检查就报错。
// 跟 frame.ts 一样只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进包，只从 errors.ts 的开关分支引用。
import type { ErrorCopy } from "./copy.ts";
import type { FrameErrorCode } from "./frame.ts";

const NOT_SENT = "這次沒有傳送畫面。";

export const FRAME_ERROR_TEXT_HANT: Readonly<Record<FrameErrorCode, ErrorCopy>> = {
  FRAME_NO_VIDEO: { cause: "頁面上沒找到影片。", impact: NOT_SENT, next: "請等影片載入後再試。" },
  FRAME_AD_PLAYING: { cause: "正在播廣告。", impact: NOT_SENT, next: "請等廣告結束後再試。" },
  FRAME_VIDEO_CHANGED: { cause: "頁面上的影片換了，或者還在切換。", impact: NOT_SENT, next: "請等新影片開始播放後再試。" },
  FRAME_NOT_READY: { cause: "畫面還沒載入好。", impact: NOT_SENT, next: "請等影片畫面載入後再試。" },
  FRAME_PROTECTED: { cause: "這部影片已加密，或暫時無法確認是否加密。", impact: "簡幕未擷取或傳送畫面。" },
  FRAME_UNREADABLE: { cause: "瀏覽器不允許簡幕讀取這部影片的畫面。", impact: NOT_SENT },
  FRAME_NOT_FOREGROUND: { cause: "影片頁不在前景。", impact: NOT_SENT, next: "請切回影片頁面再試。" },
  FRAME_UNREACHABLE: { cause: "影片頁還沒連上簡幕。", impact: NOT_SENT, next: "請重新整理影片頁面後再試。" },
  FRAME_BAD_CAPTURE: { cause: "擷取的畫面異常，簡幕沒有使用。", impact: NOT_SENT, next: "請再試一次。" },
  FRAME_RATE_LIMITED: { cause: "這個分頁已達每分鐘 6 次的畫面解釋上限。", impact: NOT_SENT, next: "請稍後再試。" },
  FRAME_INTERRUPTED: { cause: "簡幕的背景程式中斷，未能完成畫面解釋。", impact: "已送出的請求仍可能產生費用。", next: "請再試一次。" },
  AI_IMAGE_UNSUPPORTED: {
    cause: "用於畫面解釋的模型不支援圖片輸入。",
    impact: "這次未取得結果。",
    next: "請在設定頁的「按功能選模型」中，為畫面解釋選擇支援圖片輸入的模型。",
  },
};

// 播放页卡片的画面解释，繁体。
import type { CardFrameText } from "./frame-text.ts";

export const CARD_FRAME_HANT: CardFrameText = {
  button: "解釋畫面",
  notice: "你選的模型會收到一張影片畫面和時間點。如果有影片標題或前後幾句字幕，也會一起傳送。模型服務可能收費或消耗額度。",
  send: "傳送畫面",
  capturing: "正在擷取畫面…",
  thinking: "正在解釋畫面…",
  recent: "最近的畫面解釋",
  unavailable: "目前還不能傳送，請先到設定裡檢查模型服務。",
  login: "影片畫面沒有送出。請先登入 B 站，再試一次。",
  stopped: "已停止這次解釋。如果請求已經送出，仍可能收費或消耗額度。",
  more: "查看更早的解釋",
  less: "收合更早的解釋",
};

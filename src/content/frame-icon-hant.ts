// 播放页上「解释当前画面」图标的繁体文案：只从 frame-icon.ts 引用，跟它一起只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进包。
// 模块顶层只放字面量。
import type { FrameIconText } from "./frame-icon.ts";

export const FRAME_ICON_HANT: FrameIconText = {
  title: "解釋目前畫面",
  panelHint: "點選瀏覽器工具列上的簡幕圖示，即可在側邊欄查看結果。",
  sending: "傳送中…",
  tooMany: "點選太頻繁",
  notSent: "沒有送出",
  inPanel: "結果在側邊欄",
  clickIcon: "點選簡幕圖示看結果",
  refusals: {
    NO_VIDEO: { short: "找不到影片", long: "頁面上找不到影片，所以沒有擷取畫面。" },
    AD_PLAYING: { short: "正在播廣告", long: "正在播廣告，等廣告播完再試。" },
    VIDEO_CHANGED: { short: "影片還在切換", long: "影片已更換或正在切換，這次未擷取畫面。" },
    FRAME_NOT_READY: { short: "畫面載入中", long: "請等影片畫面載入後再試。" },
    PROTECTED: { short: "畫面受保護", long: "這部影片已加密，或無法確認是否加密，因此未擷取畫面。" },
    CANVAS_TAINTED: { short: "讀不到畫面", long: "瀏覽器限制存取影片畫面，因此未擷取畫面。" },
    NOT_FOREGROUND: { short: "影片頁不在前景", long: "請切回影片頁面再試。" },
  },
};

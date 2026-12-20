// 站点读取的错误码给用户看的三段话，繁体这份。码和 detail 由简体那份（site.ts）定，少一条、多一条，类型检查就报错。
// 教用户点 YouTube 页面上的按钮时，用 YouTube 台湾界面上的叫法。
import type { ErrorCopy, SameDetails } from "./copy.ts";
import type { SiteDetails, SiteErrorCode } from "./site.ts";

const NOT_READ = "這次沒有讀到所需內容，也沒有傳給模型或使用 API 額度。";
const IMPORT_FILE = "如果你有這部影片的字幕檔案，可以點選「匯入字幕檔案」。";

export const SITE_ERROR_TEXT_HANT: Readonly<Record<SiteErrorCode, ErrorCopy>> = {
  NEED_LOGIN: { cause: "影片網站要求先登入。", impact: "這次未能讀取字幕、官方總結或稍後再看清單。", next: "請登入後再試，或匯入自己的字幕檔案。" },
  NO_CAPTIONS: { cause: "這部影片沒有可用的字幕。", impact: NOT_READ, next: IMPORT_FILE },
  EMPTY_CAPTION_FILE: { cause: "影片網站給的字幕檔案是空的。", impact: NOT_READ, next: `稍後再試。${IMPORT_FILE}` },
  RATE_LIMITED: { cause: "影片網站暫時限制了請求頻率。", impact: "簡幕已暫停讀取，不會反覆重試。這次沒有使用 API 額度。", next: "過幾分鐘再試。" },
  UNPLAYABLE: { cause: "這部影片目前無法播放。", impact: "簡幕沒有讀取影片內容。" },
  NOT_FOUND: { cause: "找不到這部影片，可能已被刪除或不再公開。", impact: "簡幕沒有讀取影片內容。" },
  SEGMENT_OUT_OF_RANGE: { cause: "影片裡沒有這一 P。", impact: "簡幕沒有讀取影片內容。", next: "重新整理影片頁，從分 P 清單裡重新選。" },
  VIDEO_CHANGED: {
    cause: "頁面上的影片已經換了。",
    impact: "為了避免把資料存到其他影片，這次讀到的內容未採用。",
    next: "回到原來的影片再試，或者在新影片上重新開始。",
  },
  TAB_NOT_READY: { cause: "影片頁還沒載入好。", impact: NOT_READ, next: "請等頁面載入後再試。若仍無法讀取，請重新整理影片頁面。" },
  MALFORMED: { cause: "簡幕無法辨識影片網站傳回的內容。", impact: NOT_READ, next: "請稍後再試。若仍無法讀取，可能是網站改版了，請留意簡幕更新。" },
  NETWORK: { cause: "連不上影片網站。", impact: NOT_READ, next: "檢查一下網路再試。" },
  TIMEOUT: { cause: "讀取影片網站逾時了。", impact: NOT_READ, next: "稍後再試。" },
  PAGE_ACTION_NEEDED: {
    cause: "影片頁面上的轉錄稿尚未開啟。",
    impact: NOT_READ,
    next: "請在 YouTube 影片說明中點選「顯示轉錄稿」（Show transcript）。等文字出現後，再點選「讀取字幕」。",
  },
  UNAVAILABLE: { cause: "暫時讀不到這部影片的字幕。", impact: NOT_READ, next: `稍後再試。${IMPORT_FILE}` },
};

export const SITE_DETAIL_TEXT_HANT: SameDetails<SiteDetails> = {
  PAGE_ACTION_NEEDED: {
    reopen: {
      cause: "連上影片頁面之前，轉錄稿就已開啟。簡幕無法確認內容是否屬於這部影片。",
      impact: NOT_READ,
      next: "請重新整理影片頁面，再開啟轉錄稿。等文字出現後，點選「讀取字幕」。",
    },
    filtered: { cause: "影片頁上的轉錄稿正在依搜尋字詞篩選，只顯示了一部分。", impact: NOT_READ, next: "請清空轉錄稿上方的搜尋框，再點選「讀取字幕」。" },
    ad: { cause: "影片正在播廣告。", impact: "播放廣告期間，簡幕暫停讀取字幕。", next: "請等廣告結束後，再點選「讀取字幕」。" },
    chapters: { cause: "目前面板顯示的是章節。", impact: NOT_READ, next: "請在面板上方切換到「轉錄稿」（Transcript）。等文字出現後，點選「讀取字幕」。" },
  },
  UNAVAILABLE: {
    stale: { cause: "轉錄稿尚未切換到目前的影片。", impact: "簡幕未採用這份轉錄稿，以免混入其他影片的內容。", next: "請重新整理影片頁面，再開啟轉錄稿，然後點選「讀取字幕」。" },
    "no-entry": { cause: "這個影片頁上找不到轉錄稿入口。", impact: NOT_READ, next: `這部影片可能沒有轉錄稿，也可能是頁面改版了。${IMPORT_FILE}` },
    "no-page": { cause: "簡幕暫時無法連上影片頁面。", impact: NOT_READ, next: "請回到影片頁面點選「讀取字幕」。若仍無法讀取，請重新整理頁面。" },
    "player-none": { cause: "這個影片頁上沒有轉錄稿，播放器裡也沒讀到字幕。", impact: NOT_READ, next: `這部影片可能本來就沒有字幕。${IMPORT_FILE}` },
    "player-missed": { cause: "播放器已開啟字幕，但簡幕沒有取得字幕內容。", impact: NOT_READ, next: "請重新整理影片頁面。等影片開始播放後，點選「讀取字幕」。" },
  },
  UNPLAYABLE: {
    paid: { cause: "這是付費內容。", impact: "簡幕不讀取付費內容，這次也沒有將內容傳給模型。" },
  },
};

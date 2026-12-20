// 取字幕服务的错误码给用户看的三段话，繁体这份。码和 detail 由简体那份（transcript.ts）定，少一条、多一条，类型检查就报错。
import type { ErrorCopy, SameDetails } from "./copy.ts";
import type { TranscriptDetails, TranscriptErrorCode } from "./transcript.ts";

const NOT_IMPORTED = "這次未匯入字幕，原本的字幕不受影響。";
const OTHER_FILE = "換一個 SRT 或 VTT 字幕檔案再匯入。";

export const TRANSCRIPT_ERROR_TEXT_HANT: Readonly<Record<TranscriptErrorCode, ErrorCopy>> = {
  NOT_CACHED: { cause: "這台電腦上還沒有這部影片的字幕。", impact: "這次沒有向影片網站請求字幕，也沒有使用 API 額度。", next: "打開這部影片，讓簡幕先讀一次字幕。" },
  SUBTITLE_TRACK_MISSING: { cause: "沒找到這條字幕軌。", impact: "這次沒有讀到字幕，也沒有傳送內容給模型或使用 API 額度。", next: "換一種字幕語言，或者稍後再試。" },
  SITE_UNSUPPORTED: { cause: "簡幕還不能讀取這個網站的字幕。", impact: "這次沒有讀取字幕。" },
  SUBTITLE_MISMATCH: {
    cause: "字幕時間與影片長度不符，字幕可能屬於其他影片。",
    impact: "簡幕沒有切換字幕，以免顯示其他影片的內容。",
    next: "換回原來的語言，或者稍後再試。",
  },
  UNSUPPORTED_FILE: { cause: "只支援 .srt 和 .vtt 格式的字幕檔案。", impact: NOT_IMPORTED, next: OTHER_FILE },
  IMPORT_CHANGED: { cause: "字幕剛剛變了。", impact: "這次操作已取消。", next: "請確認目前的字幕後再試。" },
  IMPORT_UNREADABLE: {
    cause: "簡幕無法讀取先前匯入的字幕。", impact: "這次沒有更換字幕。",
    next: "從側邊欄重新匯入會覆寫這份舊字幕，請先確認電腦上還有原始檔案。",
  },
  CACHE_WRITE_FAILED: {
    cause: "無法清除快取中的舊字幕，瀏覽器儲存空間可能已滿。",
    impact: "原本的字幕不受影響。",
    next: "請到設定頁點選「清除快取」釋出空間，再試一次。",
  },
};

export const TRANSCRIPT_DETAIL_TEXT_HANT: SameDetails<TranscriptDetails> = {
  UNSUPPORTED_FILE: {
    EMPTY_FILE: { cause: "字幕檔案是空的。", impact: NOT_IMPORTED, next: OTHER_FILE },
    FILE_TOO_LARGE: { cause: "字幕檔案超過 2 MB 的匯入上限。", impact: NOT_IMPORTED, next: "請改用不超過 2 MB 的字幕檔案。" },
    TOO_MANY_ENTRIES: { cause: "字幕檔案超過 2 萬條字幕的匯入上限。", impact: NOT_IMPORTED, next: "請選擇字幕條數較少的檔案。" },
    NO_CUES: { cause: "無法讀取檔案中的字幕。簡幕支援 SRT 和 VTT 格式的文字字幕。", impact: NOT_IMPORTED, next: "請確認檔案是文字字幕。簡幕無法匯入圖片字幕。" },
  },
};

// 取字幕服务自己的错误码：只读缓存时缓存里没有、点名的字幕轨不在了、这个网站还没接上读取、换的那条字幕对不上视频，
// 以及导入字幕文件时文件读不了、缓存里的旧字幕清不掉。
import type { DetailTable, ErrorCopy, SameDetails } from "./copy.ts";

export type TranscriptErrorCode =
  | "NOT_CACHED"
  | "SUBTITLE_TRACK_MISSING"
  | "SITE_UNSUPPORTED"
  | "SUBTITLE_MISMATCH"
  | "UNSUPPORTED_FILE"
  | "IMPORT_CHANGED"
  | "IMPORT_UNREADABLE"
  | "CACHE_WRITE_FAILED";

const NOT_IMPORTED = "这次未导入字幕，原来的字幕不受影响。";
const OTHER_FILE = "换一个 SRT 或 VTT 字幕文件再导入。";

export const TRANSCRIPT_ERROR_TEXT: Readonly<Record<TranscriptErrorCode, ErrorCopy>> = {
  NOT_CACHED: { cause: "这台电脑上还没有这个视频的字幕。", impact: "这次没有向视频网站请求字幕，也没有使用 API 额度。", next: "打开这个视频，让简幕先读一次字幕。" },
  SUBTITLE_TRACK_MISSING: { cause: "没找到这条字幕轨。", impact: "这次没有读到字幕，也没有向模型发送内容或使用 API 额度。", next: "换一种字幕语言，或者稍后再试。" },
  SITE_UNSUPPORTED: { cause: "简幕还不能读取这个网站的字幕。", impact: "这次没有读取字幕。" },
  SUBTITLE_MISMATCH: {
    cause: "字幕时间与视频时长不符，字幕可能属于其他视频。",
    impact: "简幕没有切换字幕，以免显示其他视频的内容。",
    next: "换回原来的语言，或者稍后再试。",
  },
  UNSUPPORTED_FILE: { cause: "只支持 .srt 和 .vtt 格式的字幕文件。", impact: NOT_IMPORTED, next: OTHER_FILE },
  IMPORT_CHANGED: { cause: "字幕已更改。", impact: "这次操作已取消。", next: "请核对当前字幕后再试。" },
  IMPORT_UNREADABLE: {
    cause: "简幕读不出之前导入的字幕。", impact: "这次没有更换字幕。",
    next: "从侧边栏重新导入会覆盖原有字幕，请先确认电脑上还保留着原文件。",
  },
  CACHE_WRITE_FAILED: {
    cause: "未能清除缓存中的旧字幕，浏览器存储空间可能已满。",
    impact: "原来的字幕不受影响。",
    next: "请在设置页点击「清除缓存」腾出空间后重试。",
  },
};

/** 字幕文件读不了的几种原因。原因一段和解析时给的说法一致。 */
const TRANSCRIPT_DETAILS = {
  UNSUPPORTED_FILE: {
    EMPTY_FILE: { cause: "字幕文件是空的。", impact: NOT_IMPORTED, next: OTHER_FILE },
    FILE_TOO_LARGE: { cause: "字幕文件超过 2 MB 的导入上限。", impact: NOT_IMPORTED, next: "请改用不超过 2 MB 的字幕文件。" },
    TOO_MANY_ENTRIES: { cause: "字幕文件超过 2 万条字幕的导入上限。", impact: NOT_IMPORTED, next: "请选择字幕条数较少的文件。" },
    NO_CUES: { cause: "无法读取文件中的字幕。简幕支持 SRT 和 VTT 格式的文本字幕。", impact: NOT_IMPORTED, next: "请确认文件是文本字幕。简幕无法导入图片字幕。" },
  },
} satisfies DetailTable<TranscriptErrorCode>;

/** 按 detail 换说法的码和 detail，英文、繁体那份照它对齐。 */
export type TranscriptDetails = typeof TRANSCRIPT_DETAILS;

export const TRANSCRIPT_DETAIL_TEXT: DetailTable<TranscriptErrorCode> = TRANSCRIPT_DETAILS;

const NOT_IMPORTED_EN = "Nothing was imported, and the existing subtitles haven't changed.";
const OTHER_FILE_EN = "Choose a different SRT or VTT subtitle file and import it.";

export const TRANSCRIPT_ERROR_TEXT_EN: Readonly<Record<TranscriptErrorCode, ErrorCopy>> = {
  NOT_CACHED: { cause: "This computer doesn't have subtitles for this video yet.", impact: "Jianmu didn’t request subtitles from the video site or use any API credit.", next: "Open this video so Jianmu can read its subtitles first." },
  SUBTITLE_TRACK_MISSING: { cause: "This subtitle track couldn't be found.", impact: "Nothing was read or sent to the model, so no API credit was used.", next: "Choose a different subtitle language, or try again later." },
  SITE_UNSUPPORTED: { cause: "Jianmu can't read subtitles on this site yet.", impact: "Nothing was read." },
  SUBTITLE_MISMATCH: {
    cause: "The subtitle timing doesn’t match the video length. These subtitles may be for a different video.",
    impact: "Jianmu didn’t switch subtitles, to avoid showing content from a different video.",
    next: "Switch back to the original language, or try again later.",
  },
  UNSUPPORTED_FILE: { cause: "Only .srt and .vtt subtitle files are supported.", impact: NOT_IMPORTED_EN, next: OTHER_FILE_EN },
  IMPORT_CHANGED: { cause: "The subtitles have changed.", impact: "This action was cancelled.", next: "Check the current subtitles and try again." },
  IMPORT_UNREADABLE: {
    cause: "Jianmu couldn’t read the subtitles you imported earlier.", impact: "Nothing was replaced.",
    next: "Importing again from the side panel will overwrite the old subtitles. First check that the original file is still on your computer.",
  },
  CACHE_WRITE_FAILED: {
    cause: "Jianmu couldn't remove the old subtitles from the cache. The browser's storage may be full.",
    impact: "The original subtitles are unchanged.",
    next: "Click “Clear cache” in settings to free up space, then try again.",
  },
};

export const TRANSCRIPT_DETAIL_TEXT_EN: SameDetails<typeof TRANSCRIPT_DETAILS> = {
  UNSUPPORTED_FILE: {
    EMPTY_FILE: { cause: "The subtitle file is empty.", impact: NOT_IMPORTED_EN, next: OTHER_FILE_EN },
    FILE_TOO_LARGE: { cause: "The subtitle file exceeds the 2 MB import limit.", impact: NOT_IMPORTED_EN, next: "Choose a subtitle file that’s 2 MB or smaller." },
    TOO_MANY_ENTRIES: { cause: "This file exceeds the limit of 20,000 subtitle entries.", impact: NOT_IMPORTED_EN, next: "Choose a file with fewer subtitle entries." },
    NO_CUES: { cause: "No subtitles could be read from this file. Jianmu supports text subtitles in SRT or VTT format.", impact: NOT_IMPORTED_EN, next: "Check that the file contains text subtitles in SRT or VTT format." },
  },
};

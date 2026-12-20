// 设置页「YouTube」一节的文案，繁体这份：只从 youtube-text.ts 引用，跟它一起只在构建开关 FEATURE_YOUTUBE 打开时进包。
// 模块顶层只放字面量和函数。
import type { YoutubeText } from "./youtube-text.ts";

export const YOUTUBE_HANT: YoutubeText = {
  title: "YouTube",
  hint: "啟用後，簡幕會讀取 YouTube 影片頁面上的影片資訊和字幕。",
  disable: "停用",
  disableQuestion: "停用後，簡幕會從已開啟的 YouTube 頁面上移除，本機的筆記和概覽不會刪除。",
  disableConfirm: "停用",
  enable: "在 YouTube 上啟用",
  granted: "已啟用。已開啟的 YouTube 頁面不必重新整理。",
  declined: "尚未授權，暫時無法在 YouTube 上使用簡幕。",
  noPrompt: "無法顯示授權提示，請稍後再試。",
  disabled: "已停用。",
  disableFailed: "無法停用，請稍後再試。",
};

// 设置页「YouTube」一节的文案：只在构建开关 FEATURE_YOUTUBE 打开时进包，只从 youtube-section.tsx 引用。模块顶层只放字面量和函数。
import { inLang, type UiLang } from "../shared/ui-lang.ts";
import { YOUTUBE_HANT } from "./youtube-text-hant.ts";

const YOUTUBE_ZH = {
  title: "YouTube",
  hint: "启用后，简幕会读取 YouTube 播放页上的视频信息和字幕。",
  disable: "停用",
  disableQuestion: "停用后，简幕会从已打开的 YouTube 页面上移除，本机的笔记和概览不会删除。",
  disableConfirm: "停用",
  enable: "在 YouTube 上启用",
  granted: "已启用。已打开的 YouTube 页面无需刷新。",
  declined: "尚未授权，暂时无法在 YouTube 上使用简幕。",
  noPrompt: "无法显示授权提示，请稍后再试。",
  disabled: "已停用。",
  disableFailed: "未能停用，请稍后再试。",
};

export type YoutubeText = typeof YOUTUBE_ZH;

const YOUTUBE_EN: YoutubeText = {
  title: "YouTube",
  hint: "Once enabled, Jianmu reads video details and subtitles on YouTube watch pages.",
  disable: "Turn off",
  disableQuestion: "Jianmu will be removed from any open YouTube pages. Notes and overviews on this computer are kept.",
  disableConfirm: "Turn off",
  enable: "Turn on for YouTube",
  granted: "Turned on. YouTube pages that are already open don't need a refresh.",
  declined: "Access wasn't granted, so Jianmu can't be used on YouTube for now.",
  noPrompt: "Couldn't show the permission prompt. Try again later.",
  disabled: "Turned off.",
  disableFailed: "Couldn't turn it off. Try again later.",
};

export const youtubeText = (lang: UiLang): YoutubeText => inLang(lang, YOUTUBE_ZH, YOUTUBE_EN, YOUTUBE_HANT);

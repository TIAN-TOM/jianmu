// 侧边栏没认出视频时 YouTube 那一份的文案：只在构建开关 FEATURE_YOUTUBE 打开时进包，只从 youtube-gate.tsx 引用。
// 模块顶层只放字面量和函数。
import { inLang, type UiLang } from "../shared/ui-lang.ts";
import { YOUTUBE_HANT } from "./youtube-text-hant.ts";

const YOUTUBE_ZH = {
  title: "打开 B 站或 YouTube 视频",
  connected: "在 YouTube 播放页点「读取字幕」。",
  ready: "登录 B 站后，打开有字幕的视频。在 YouTube 播放页，点击「读取字幕」。",
  impact: "登录 B 站后，打开有字幕的视频。使用 YouTube 时，请先授权，再到播放页点击「读取字幕」。",
  enable: "在 YouTube 上启用",
  toSettings: "到设置页启用",
  declined: "尚未授权，暂时无法在 YouTube 上使用简幕。若没有看到授权提示，请到设置页启用。",
  noPrompt: "这里无法显示授权提示，请到设置页启用。",
};

export type YoutubeText = typeof YOUTUBE_ZH;

const YOUTUBE_EN: YoutubeText = {
  title: "Open a Bilibili or YouTube video",
  connected: "On YouTube, select “Read subtitles” on the video page.",
  ready: "Sign in to Bilibili and open a video with subtitles. On YouTube, open a video and select “Read subtitles”.",
  impact: "Sign in to Bilibili and open a video with subtitles. For YouTube, grant access below, then select “Read subtitles” on the video page.",
  enable: "Turn on for YouTube",
  toSettings: "Turn on in settings",
  declined: "Access wasn't granted, so Jianmu can't be used on YouTube for now. If the permission prompt didn't appear, turn it on in settings.",
  noPrompt: "The permission prompt can't be shown here. Turn it on in settings instead.",
};

export const youtubeText = (lang: UiLang): YoutubeText => inLang(lang, YOUTUBE_ZH, YOUTUBE_EN, YOUTUBE_HANT);

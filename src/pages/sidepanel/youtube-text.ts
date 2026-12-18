// 侧边栏没认出视频时 YouTube 那一份的文案：只在构建开关 FEATURE_YOUTUBE 打开时进包，只从 youtube-gate.tsx 引用。
// 模块顶层只放字面量和函数。
import { inLang, type UiLang } from "../shared/ui-lang.ts";
import { YOUTUBE_HANT } from "./youtube-text-hant.ts";

const YOUTUBE_ZH = {
  title: "打开一个 B 站或 YouTube 视频",
  ready: "生成概览后，先读结论和章节摘要，点时间回看原片。",
  impact: "在 B 站打开长视频，生成概览后先读结论，点时间回看原片。已打开 YouTube 视频？请先启用访问权限。",
  enable: "在 YouTube 上启用",
  toSettings: "到设置页启用",
  declined: "没有授权，YouTube 上暂时用不了。授权框没弹出来的话，到设置页启用。",
  noPrompt: "这里弹不出授权框，请到设置页启用。",
};

export type YoutubeText = typeof YOUTUBE_ZH;

const YOUTUBE_EN: YoutubeText = {
  title: "Open a Bilibili or YouTube video",
  ready: "Generate an overview, read the key points and select a timestamp to revisit the video.",
  impact: "On Bilibili, generate an overview and select a timestamp to revisit a key point. Already on YouTube? Turn on access below.",
  enable: "Turn on for YouTube",
  toSettings: "Turn on in settings",
  declined: "Access wasn't granted, so Jianmu can't be used on YouTube for now. If the permission prompt didn't appear, turn it on in settings.",
  noPrompt: "The permission prompt can't be shown here. Turn it on in settings instead.",
};

export const youtubeText = (lang: UiLang): YoutubeText => inLang(lang, YOUTUBE_ZH, YOUTUBE_EN, YOUTUBE_HANT);

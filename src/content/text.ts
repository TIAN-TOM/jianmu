// 播放页上简幕自己的字：笔记图标的悬停提示、点了以后闪的一句、卡片框架的名字、扩展更新后的提示。简体、英文、繁体（text-hant.ts）三份，简体那份定形状。
// 解释当前画面那个图标的字只在构建开关打开时进包，放在 frame-icon.ts 里，不放这里。模块顶层只放字面量和函数。
import type { ErrorCode } from "../core/errors.ts";
import { inLang, type OutputLang } from "../core/output-lang.ts";
import { CONTENT_HANT } from "./text-hant.ts";

const CONTENT_ZH = {
  noteTitle: "在当前时间点记笔记（快捷键 N）。同意使用模型后，自动润色可能产生费用。",
  cardTitle: "简幕总结卡片",
  reloadHint: "已更新，刷新页面后可用",
  reloadTitle: "简幕已更新，刷新页面后可用",
  adPlaying: "正在播广告",
  switching: "视频还在切换",
  saving: "正在保存…",
  duplicate: "这里已经记过了",
  savedUnpolished: "已保存（没润色）",
  saved: "已保存",
  saveFailed: "保存失败",
  // 保存失败的常见原因给个短说法，完整说明放在悬停提示里。图标旁地方窄，闪的字最长 8 个字。
  shortFailures: {
    NO_CAPTIONS: "没有字幕",
    NEED_LOGIN: "要先登录",
    STORAGE_FULL: "空间不够了",
    NOT_ENABLED: "还没启用",
  } satisfies Partial<Record<ErrorCode, string>>,
};

export type ContentText = typeof CONTENT_ZH;

const CONTENT_EN: ContentText = {
  noteTitle: "Add a note at the current time (shortcut N). Once you consent to model requests, automatic polishing may incur charges.",
  cardTitle: "Jianmu summary card",
  reloadHint: "Updated. Refresh the page to use it",
  reloadTitle: "Jianmu was updated. Refresh the page to use it",
  adPlaying: "Ad playing",
  switching: "Video still switching",
  saving: "Saving…",
  duplicate: "Already a note here",
  savedUnpolished: "Saved, not polished",
  saved: "Saved",
  saveFailed: "Couldn't save",
  shortFailures: {
    NO_CAPTIONS: "No subtitles",
    NEED_LOGIN: "Sign in first",
    STORAGE_FULL: "Out of space",
    NOT_ENABLED: "Not turned on",
  },
};

export const contentText = (lang: OutputLang): ContentText => inLang(lang, CONTENT_ZH, CONTENT_EN, CONTENT_HANT);

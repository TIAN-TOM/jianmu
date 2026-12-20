import type { TextTarget } from "../../core/notes/records.ts";
import { byLang } from "../shared/ui-lang.ts";
import { LANGUAGE_HANT } from "./language-text-hant.ts";

const targets = { en: "英文", zh: "简体中文", "zh-Hant": "繁体中文" };
const english = { en: "English", zh: "Simplified Chinese", "zh-Hant": "Traditional Chinese" };
const lines = (n: number) => n === 1 ? "1 line" : `${n} lines`;

const ZH = {
  view: "字幕显示方式",
  find: "搜索",
  modes: { original: "原文", translated: "译文", bilingual: "双语", tidy: "整理版" },
  files: "复制、导出或导入字幕",
  imported: "复制、导出或移除字幕",
  checking: "正在查找本机已保存的结果…",
  action: (target: TextTarget, n: number): string => target === "tidy" ? `整理 ${n} 段` : `翻译 ${n} 段`,
  missing: (tidy: boolean): string => tidy ? "还没整理的部分显示原文。" : "还没翻译的部分显示原文。",
  confirm: (target: TextTarget, n: number): string => target === "tidy"
    ? `会把视频标题和 ${n} 段字幕发给你选的模型，补标点、改明显的同音错字。可能产生 API 费用。`
    : `会把视频标题和 ${n} 段字幕发给你选的模型，翻译成${targets[target]}。可能产生 API 费用。`,
  start: (tidy: boolean): string => tidy ? "开始整理" : "开始翻译",
  working: (tidy: boolean): string => tidy ? "正在整理字幕" : "正在翻译字幕",
  stop: (tidy: boolean): string => tidy ? "停止整理" : "停止翻译",
  joined: "正在其他页面处理",
  stopped: "已停止，完成的部分仍可查看。",
  failed: "有几段没处理完，这部分仍显示原文。",
  saved: (tidy: boolean): string => tidy ? "字幕已整理好。" : "字幕已翻译好。",
  unsaved: "部分结果未能保存，请在离开前复制或导出。",
  stale: "字幕或设置变了，请重新检查后再继续。",
  check: "重新检查",
  unlock: "请先在设置里检查模型服务或解锁密钥。",
  unavailable: "这版字幕已失效，请重新读取。",
};

export type LanguageText = typeof ZH;

const EN: LanguageText = {
  view: "Subtitle view",
  find: "Find",
  modes: { original: "Original", translated: "Translated", bilingual: "Bilingual", tidy: "Cleaned up" },
  files: "Copy, export or import subtitles",
  imported: "Copy, export or remove subtitles",
  checking: "Checking this device for saved results…",
  action: (target, n) => target === "tidy" ? `Clean up ${lines(n)}` : `Translate ${lines(n)}`,
  missing: (tidy) => tidy ? "Lines not yet cleaned up show the original text." : "Untranslated lines show the original text.",
  confirm: (target, n) => target === "tidy"
    ? `Send the video title and ${lines(n)} to your model to add punctuation and fix obvious misheard words? API charges may apply.`
    : `Send the video title and ${lines(n)} to your model for translation into ${english[target]}? API charges may apply.`,
  start: (tidy) => tidy ? "Start cleanup" : "Start translating",
  working: (tidy) => tidy ? "Cleaning up subtitles" : "Translating subtitles",
  stop: (tidy) => tidy ? "Stop cleanup" : "Stop translating",
  joined: "In progress on another page",
  stopped: "Stopped. You can still read the lines that were finished.",
  failed: "Some lines couldn’t be processed. The original text is shown instead.",
  saved: (tidy) => tidy ? "Subtitles cleaned up." : "Subtitles translated.",
  unsaved: "Some results couldn’t be saved. Copy or export them before you leave.",
  stale: "The subtitles or settings changed. Check again before you continue.",
  check: "Check again",
  unlock: "In Settings, check your model setup or unlock your API key.",
  unavailable: "These subtitles are out of date. Load them again.",
};

export const languageText = (): LanguageText => byLang(ZH, EN, LANGUAGE_HANT);

// 速读时长、章节分组和原文核对在卡片与侧边栏里使用同一套措辞。
import { plural } from "../../core/output-lang.ts";
import { byLang } from "./ui-lang.ts";
import { READING_HANT } from "./reading-text-hant.ts";

export const READING_ZH = {
  brief: "速览",
  overviewRead: "要点梳理",
  chronology: "按章细读",
  checkCondition: "请对照本章的适用条件。",
  checkConclusion: "本章的说法可能与结论不一致，请核对原视频。",
  checkPercent: (label: string) => `字幕里没找到「${label}」这种写法，请核对结论中的数字。`,
  checkFigure: (claim: string, source: string) => `摘要写的是「${claim}」，本章字幕中出现的是「${source}」。请核对原文。`,
  checkTimings: "这两项用时相差较大，请核对各自指的是什么。",
  sourceText: "字幕原文",
  savedQuote: "概览摘录",
  profiles: {
    tutorial: { label: "操作指南", first: "准备工作", second: "操作步骤", third: "验证与排错" },
    interview: { label: "访谈要点", first: "提问与观点", second: "理由与经历", third: "分歧与回应" },
    lesson: { label: "知识梳理", first: "概念与定义", second: "原理与推导", third: "应用与例子" },
    news: { label: "事件梳理", first: "事件进展", second: "各方说法", third: "待核实与预测" },
    review: { label: "评测要点", first: "适用人群", second: "测试与对照", third: "优缺点与取舍" },
    documentary: { label: "纪实脉络", first: "时代背景", second: "人物经历", third: "转折与影响" },
  },
  sections: { limits: "条件与更正", points: "核心要点", examples: "例子与对照", context: "相关内容" },
  reviewVerdict: "回看结论",
  backToReading: "回到原处",
  readingTime: "阅读时间",
  shortRead: "30 秒",
  mediumRead: "3 分钟",
  deepRead: "10 分钟",
  fullRead: "不限",
  estimate: (seconds: number) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return ["约", min ? `${min} 分` : "", sec ? `${sec} 秒` : ""].filter(Boolean).join(" ");
  },
  selection: (count: number, total: number) => count ? `共 ${total} 章，选读 ${count} 章` : "只看结论",
  timingHint: "阅读时间按结论、章节、金句和字幕摘录的字数估算，不含回看视频和手动展开的原文。切换阅读时间不消耗 API 额度。",
};

export type ReadingText = typeof READING_ZH;

export const READING_EN: ReadingText = {
  brief: "In brief",
  overviewRead: "By topic",
  chronology: "In order",
  checkCondition: "Check the conditions in this chapter.",
  checkConclusion: "This chapter may not match the key takeaway. Check the video.",
  checkPercent: (label) => `The subtitles don’t show “${label}” in this form. Check the figure in the key takeaway.`,
  checkFigure: (claim, source) => `The summary says “${claim}”, but this chapter’s subtitles mention “${source}”. Check the original wording.`,
  checkTimings: "These times differ widely. Check which result each time refers to.",
  sourceText: "Transcript",
  savedQuote: "Overview quote",
  profiles: {
    tutorial: { label: "How-to guide", first: "Preparation", second: "Steps", third: "Checks and troubleshooting" },
    interview: { label: "Interview", first: "Questions and views", second: "Reasons and experience", third: "Disagreements" },
    lesson: { label: "Study guide", first: "Concepts", second: "How it works", third: "Applications and examples" },
    news: { label: "News brief", first: "Developments", second: "Statements and analysis", third: "Unconfirmed reports and forecasts" },
    review: { label: "Review", first: "Who it suits", second: "Tests and comparisons", third: "Trade-offs" },
    documentary: { label: "Documentary", first: "Background", second: "Personal accounts", third: "Turning points and impact" },
  },
  sections: { limits: "Conditions and corrections", points: "Key points", examples: "Examples and comparisons", context: "Related details" },
  reviewVerdict: "Takeaway",
  backToReading: "Back to reading",
  readingTime: "Reading time",
  shortRead: "30 sec",
  mediumRead: "3 min",
  deepRead: "10 min",
  fullRead: "Full",
  estimate: (seconds: number) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return ["About", min ? `${min} min` : "", sec ? `${sec} sec` : ""].filter(Boolean).join(" ");
  },
  selection: (count: number, total: number) => count ? `${count} of ${plural(total, "chapter", "chapters")}` : "Takeaway only",
  timingHint: "Reading time is based on the key takeaway, chapters, quotes and subtitle excerpts. It excludes playback and text you expand. Changing the reading time uses no API credit.",
};

export const readingText = (): ReadingText => byLang(READING_ZH, READING_EN, READING_HANT);

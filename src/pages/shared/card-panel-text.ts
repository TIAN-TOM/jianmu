// 卡片和侧边栏说的同一件事（同一个按钮、同一种状态）只在这里写一份，简体这份定下形状。繁体那份在 card-panel-text-hant.ts。
// 单开一个小模块，卡片只带上这几句，不带侧边栏自己的表。模块顶层只放字面量和函数。
import { byLang, inLang, type UiLang } from "./ui-lang.ts";
import { CARD_PANEL_HANT } from "./card-panel-text-hant.ts";

const CARD_PANEL_ZH = {
  openSettings: "打开设置",
  overview: {
    generate: "生成概览",
    regenerate: "重新生成概览",
    retryFailed: "补上缺的部分",
    failedParts: "部分内容生成失败。可以只重试失败的部分。",
    writingVerdict: "正在提炼核心结论…",
  },
  ask: {
    label: "针对这个视频提问",
    placeholder: "输入问题",
    cost: "提问可能消耗 API 额度，长视频用量可能更高。",
    context: "回答不参考之前的问答。追问请补充背景。",
    send: "发送",
    answering: "正在查找相关字幕并整理回答…",
    truncated: "回答被截断了，可能不完整。",
    unsaved: "这条回答未能保存到问答记录。",
  },
};

export type CardPanelText = typeof CARD_PANEL_ZH;

const CARD_PANEL_EN: CardPanelText = {
  openSettings: "Open settings",
  overview: {
    generate: "Generate overview",
    regenerate: "Regenerate overview",
    retryFailed: "Redo failed parts",
    failedParts: "Some parts couldn’t be generated. You can retry just those parts.",
    writingVerdict: "Writing the key takeaway…",
  },
  ask: {
    label: "Ask about this video",
    placeholder: "Ask a question",
    cost: "Questions may use API credit, especially for long videos.",
    context: "Answers don’t use earlier Q&A. Include context when following up.",
    send: "Send",
    answering: "Checking the subtitles for an answer…",
    truncated: "The answer was cut off and may be incomplete.",
    unsaved: "This answer couldn't be saved to your Q&A history.",
  },
};

/** 当前界面语言那份，组件渲染时调用。 */
export const cardPanelText = (): CardPanelText => byLang(CARD_PANEL_ZH, CARD_PANEL_EN, CARD_PANEL_HANT);

/** 指定语言那份。 */
export const cardPanelTextOf = (lang: UiLang): CardPanelText => inLang(lang, CARD_PANEL_ZH, CARD_PANEL_EN, CARD_PANEL_HANT);

// 解释当前画面要加进两份说明的条目：跟着画面功能走，只从 consent.ts 的开关分支引用，构建开关 FEATURE_FRAME_EXPLAIN 关着的构建里没有。
// 这几条在第 1 版里，条目跟着开关进出，指纹跟着变。英文措辞和中文并排写，同样只在这里，不进指纹。
import type { ActivationKind, DataConsentKind, NoticeItem } from "./consent.ts";

/** 首次启用说明：多读当前的一帧画面。 */
export const FRAME_ACTIVATION_ITEMS = [
  {
    kind: "read",
    id: "current-frame",
    text: "点「解释当前画面」时，视频当前的一帧画面，只用于这一次，不保存",
    en: "The current video frame when you click “Explain this frame”, used only that once and not saved",
  },
] as const satisfies readonly NoticeItem<ActivationKind>[];

/** 数据说明：多发当前的一帧画面，前后几句字幕已经在「字幕文本」里。 */
export const FRAME_DATA_ITEMS = [
  {
    kind: "category",
    id: "current-frame",
    text: "点「解释当前画面」时当前画面和时间点，简幕不保存图片",
    en: "The current frame and timestamp when you select “Explain this frame”. Jianmu does not save the image",
  },
  {
    kind: "purpose",
    id: "frame-explain",
    text: "解释当前画面",
    en: "Explaining the current frame",
    shownWith: {
      id: "ai-features",
      combined: "翻译、整理字幕（补标点、改同音错字）、概览、核心结论、划词解释、笔记润色、问答、速览写结论和解释当前画面",
      combinedEn: "Translation, subtitle tidy-up (adding punctuation and fixing misheard words), overviews, key takeaways, selection explanation, note polishing, Q&A, takeaways for your Watch Later overview, and explaining the current frame",
    },
  },
] as const satisfies readonly NoticeItem<DataConsentKind>[];

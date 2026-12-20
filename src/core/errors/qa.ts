// 问答和划词解释的错误码：问题是空的或太长、模型装不下这么多字幕、模型的回答读不出来、没有选中文字。
import type { ErrorCopy } from "./copy.ts";

export type QaErrorCode = "EMPTY_QUESTION" | "QUESTION_TOO_LONG" | "QA_INPUT_TOO_LONG" | "QA_PARSE_FAILED" | "EMPTY_SELECTION";

export const QA_ERROR_TEXT: Readonly<Record<QaErrorCode, ErrorCopy>> = {
  EMPTY_QUESTION: { cause: "问题是空的。", next: "先输入问题。" },
  QUESTION_TOO_LONG: { cause: "问题超过了 2000 个字符。", impact: "问题未发送，这次没有使用 API 额度。", next: "请缩短问题后重试。" },
  QA_INPUT_TOO_LONG: {
    cause: "这次提问所需的字幕超出了模型的输入上限。",
    impact: "这次未能获取回答。",
    next: "请把问题说得更具体，或在设置页的「按功能选模型」中为「问答」选择支持更长上下文的模型。",
  },
  QA_PARSE_FAILED: {
    cause: "模型返回的回答格式不正确，简幕无法读取。",
    impact: "未能获取回答，但请求已发出，仍可能产生费用。",
    next: "请重试。如果仍有问题，请在设置页的「按功能选模型」中为「问答」更换模型。",
  },
  EMPTY_SELECTION: { cause: "没有选中任何文字。", next: "先在字幕里选中要解释的文字。" },
};

export const QA_ERROR_TEXT_EN: Readonly<Record<QaErrorCode, ErrorCopy>> = {
  EMPTY_QUESTION: { cause: "The question is empty.", next: "Type a question first." },
  QUESTION_TOO_LONG: { cause: "The question is longer than 2,000 characters.", impact: "It wasn't sent, so no API credit was used.", next: "Shorten it and ask again." },
  QA_INPUT_TOO_LONG: {
    cause: "The subtitles for this question exceed the model’s input limit.",
    impact: "No answer this time.",
    next: "Try a more specific question, or choose a model with a larger context window for Q&A under “Models per feature” in settings.",
  },
  QA_PARSE_FAILED: {
    cause: "The model didn't answer in the expected format, so the answer couldn't be read.",
    impact: "No answer was returned, but your provider may still charge for the request.",
    next: "Try again. If it keeps happening, choose a different model for Q&A under “Models per feature” in settings.",
  },
  EMPTY_SELECTION: { cause: "No text is selected.", next: "First, select the text in the subtitles that you want explained." },
};

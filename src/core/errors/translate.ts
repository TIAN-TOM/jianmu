// 翻译的错误码：模型回的译文读不出来。
import type { ErrorCopy } from "./copy.ts";

export type TranslateErrorCode = "TRANSLATE_PARSE_FAILED";

export const TRANSLATE_ERROR_TEXT: Readonly<Record<TranslateErrorCode, ErrorCopy>> = {
  TRANSLATE_PARSE_FAILED: {
    cause: "模型返回的字幕格式不正确，简幕无法读取。",
    impact: "部分字幕未能处理。已发出的请求仍可能产生费用，此前保存的内容不受影响。",
    next: "请重试。如果仍有问题，请在设置页的「按功能选模型」中更换翻译或整理字幕所用的模型。",
  },
};

export const TRANSLATE_ERROR_TEXT_EN: Readonly<Record<TranslateErrorCode, ErrorCopy>> = {
  TRANSLATE_PARSE_FAILED: {
    cause: "The model returned subtitles in a format Jianmu couldn’t read.",
    impact: "Some subtitles couldn’t be processed. Your provider may still charge for requests already sent. Previously saved content is unchanged.",
    next: "Try again. If the problem continues, choose a different model for translation or subtitle tidy-up under “Models per feature” in settings.",
  },
};

// 概览的错误码：没有可用的字幕、模型没产出有效内容或读不出结果、补失败块时没有概览或对不上；用官方总结写结论时没有官方总结、模型没写出结论；「尽量整份」那一档请求太大。
import type { ErrorCopy } from "./copy.ts";

export type OverviewErrorCode =
  | "NO_TRANSCRIPT"
  | "EMPTY_ANALYSIS"
  | "ANALYSIS_PARSE_FAILED"
  | "NO_ANALYSIS"
  | "FAILED_CHUNKS_MISMATCH"
  | "NO_OFFICIAL_SUMMARY"
  | "EMPTY_VERDICT"
  | "WHOLE_CHUNK_TOO_BIG";

const MAYBE_BILLED = "这次未能获取结果，但请求已发出，仍可能产生费用。已保存的内容不受影响。";
const SWITCH_MODEL = "请重试。如果仍有问题，请在设置页的「按功能选模型」中为「概览」更换模型。";

export const OVERVIEW_ERROR_TEXT: Readonly<Record<OverviewErrorCode, ErrorCopy>> = {
  NO_TRANSCRIPT: {
    cause: "这个视频没有可用的字幕。",
    impact: "无法生成概览，这次没有使用 API 额度。",
    next: "如果有这个视频的字幕文件，可以点击「导入字幕文件」。",
  },
  EMPTY_ANALYSIS: { cause: "模型没有写出有效的章节或金句。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  ANALYSIS_PARSE_FAILED: { cause: "模型返回的概览格式不正确，简幕无法读取。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  NO_ANALYSIS: { cause: "当前没有可补全的概览。", next: "先点「生成概览」。" },
  FAILED_CHUNKS_MISMATCH: {
    cause: "简幕无法确认这份概览是否与当前字幕和输出语言匹配。",
    impact: "无法只重试失败的部分，这次没有使用 API 额度。",
    next: "如需更新整份概览，请点击「重新生成」。",
  },
  NO_OFFICIAL_SUMMARY: {
    cause: "这个视频没有官方总结。",
    impact: "无法根据官方总结生成结论，这次没有使用 API 额度。",
    next: "可以点击「生成概览」，改用字幕提炼要点。",
  },
  EMPTY_VERDICT: { cause: "模型没有写出有效的结论。", impact: MAYBE_BILLED, next: "再试一次。" },
  WHOLE_CHUNK_TOO_BIG: {
    cause: "使用「尽量整份」时，这次请求超时或超出了模型的输入上限。",
    impact: MAYBE_BILLED,
    next: "请在设置页将「概览分块」改为「自动」或「较长」，再点击「生成概览」。",
  },
};

const MAYBE_BILLED_EN = "No result was returned, but your provider may still charge for the request. Your saved content is unchanged.";
const SWITCH_MODEL_EN = "Try again. If it keeps happening, choose a different model for Overview under “Models per feature” in settings.";

export const OVERVIEW_ERROR_TEXT_EN: Readonly<Record<OverviewErrorCode, ErrorCopy>> = {
  NO_TRANSCRIPT: {
    cause: "This video has no subtitles Jianmu can use.",
    impact: "No overview could be generated, and no API credit was used.",
    next: "If you have a subtitle file for this video, select “Import subtitle file”.",
  },
  EMPTY_ANALYSIS: { cause: "The model didn't write any usable chapters or key quotes.", impact: MAYBE_BILLED_EN, next: SWITCH_MODEL_EN },
  ANALYSIS_PARSE_FAILED: { cause: "The model returned an overview in a format Jianmu couldn’t read.", impact: MAYBE_BILLED_EN, next: SWITCH_MODEL_EN },
  NO_ANALYSIS: { cause: "There’s no overview to complete yet.", next: "Click “Generate overview” first." },
  FAILED_CHUNKS_MISMATCH: {
    cause: "Jianmu couldn’t confirm that this overview matches the current subtitles and output language.",
    impact: "Jianmu can't fill in just the failed parts, and no API credit was used.",
    next: "Click “Regenerate” to generate the whole overview.",
  },
  NO_OFFICIAL_SUMMARY: {
    cause: "This video has no official summary.",
    impact: "Jianmu can't write a takeaway from it, and no API credit was used.",
    next: "Select “Generate overview” to get a takeaway based on the subtitles.",
  },
  EMPTY_VERDICT: { cause: "The model didn't write a usable takeaway.", impact: MAYBE_BILLED_EN, next: "Try again." },
  WHOLE_CHUNK_TOO_BIG: {
    cause: "With “Whole video where possible” selected, this request timed out or exceeded the model’s input limit.",
    impact: MAYBE_BILLED_EN,
    next: "Change “Overview chunk size” in settings back to “Automatic” or “Longer”, then click “Generate overview”.",
  },
};

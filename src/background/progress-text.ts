// 后台写进任务进度和任务收尾的那句话：页面在进度条和失败提示里原样显示。按任务冻结时的语言写（gen.outputLang，旧任务没有就是中文）。
// 中文那份定形状，英文、繁体那份少一条、多一条或签名不一样，类型检查就报错。繁体那份在 progress-text-hant.ts。模块顶层只放字面量和函数。
import { inLang, type OutputLang } from "../core/output-lang.ts";
import { PROGRESS_HANT } from "./progress-text-hant.ts";

const PROGRESS_ZH = {
  preparing: "正在准备…",
  findingTranscript: "正在查找文字稿…",
  readingPlayer: "正在读取播放器字幕…",
  qaSearching: "正在查找相关字幕…",
  qaAnswering: "正在回答…",
  qaShrinking: "字幕太长，正在缩小范围重新提问…",
  translateBatch: (done: number, total: number) => `已处理 ${done}/${total}`,
  translateRetry: "正在重试失败的部分",
  chunkRetry: "正在重试失败的部分",
  verdict: "正在提炼核心结论…",
  overviewChunk: (done: number, total: number) => `已处理 ${done}/${total} 段`,
  merging: "正在合并概览…",
  refillChunk: (done: number, total: number) => `已重试 ${done}/${total} 段`,
  refillIncomplete: "还有部分内容未能补上",
  unclaimed: "没有收到生成请求，已停止",
  canceled: "已取消",
  done: "已完成",
  failed: "生成失败",
};

export type ProgressText = typeof PROGRESS_ZH;

const PROGRESS_EN: ProgressText = {
  preparing: "Getting ready…",
  findingTranscript: "Looking for a transcript…",
  readingPlayer: "Reading subtitles from the player…",
  qaSearching: "Finding the relevant parts…",
  qaAnswering: "Putting the answer together…",
  qaShrinking: "The subtitles are too long for this model. Retrying with a smaller selection…",
  translateBatch: (done, total) => `Processed ${done} of ${total}`,
  translateRetry: "Retrying the parts that failed",
  chunkRetry: "Retrying the parts that failed",
  verdict: "Writing the key takeaway…",
  overviewChunk: (done, total) => `${done} of ${total} ${total === 1 ? "part" : "parts"} processed`,
  merging: "Merging the overview…",
  refillChunk: (done, total) => `${done} of ${total} ${total === 1 ? "part" : "parts"} retried`,
  refillIncomplete: "Some parts are still missing",
  unclaimed: "Stopped because no generation request arrived",
  canceled: "Cancelled",
  done: "Done",
  failed: "Generation failed",
};

/** 指定语言那份说法。 */
export const progressText = (lang: OutputLang): ProgressText => inLang(lang, PROGRESS_ZH, PROGRESS_EN, PROGRESS_HANT);

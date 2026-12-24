// 任务进度和任务收尾的那句话，繁体这份。形状由简体那份（progress-text.ts）定，少一条、多一条或签名不一样，类型检查就报错。
// 模块顶层只放字面量和函数。
import type { ProgressText } from "./progress-text.ts";

export const PROGRESS_HANT: ProgressText = {
  preparing: "正在準備…",
  findingTranscript: "正在尋找轉錄稿…",
  readingPlayer: "正在讀取播放器字幕…",
  qaSearching: "正在搜尋相關內容…",
  qaAnswering: "正在整理回答…",
  qaShrinking: "字幕太長，正在縮小範圍，重新向模型提問…",
  translateBatch: (done, total) => `已處理 ${done}/${total}`,
  translateRetry: "正在重試失敗的部分",
  chunkRetry: "正在重試失敗的部分",
  verdict: "正在擷取核心結論…",
  overviewChunk: (done, total) => `已處理 ${done}/${total} 段`,
  merging: "正在合併概覽…",
  refillChunk: (done, total) => `已重試 ${done}/${total} 段`,
  refillIncomplete: "還有部分內容未能補上",
  unclaimed: "沒有收到生成請求，已停止",
  canceled: "已取消",
  done: "已完成",
  failed: "生成失敗",
};

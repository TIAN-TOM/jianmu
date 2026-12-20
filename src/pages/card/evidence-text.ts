// 字幕名说明是哪条字幕，来源行另写这次是从哪里读到的。
import { byLang } from "../shared/ui-lang.ts";
import { EVIDENCE_HANT } from "./evidence-text-hant.ts";

const EVIDENCE_ZH = {
  source: "字幕来源",
  panel: "YouTube 文字稿",
  player: "播放器字幕",
  track: "B 站播放器字幕",
  local: "本机记录",
  imported: "导入的文件",
  official: "B 站官方总结",
  ai: "AI 字幕",
  unconfirmed: "字幕（类型未确认）",
  creator: "UP 主分段",
  back: "返回字幕",
  hide: "收起分段",
  missing: "这个视频没有可用的字幕。可以用「UP 主分段」跳到对应时间，也可以导入字幕。这次没有使用 API 额度。",
};

export type EvidenceText = typeof EVIDENCE_ZH;

const EVIDENCE_EN: EvidenceText = {
  source: "Subtitle source",
  panel: "YouTube transcript",
  player: "Player subtitles",
  track: "Bilibili player subtitles",
  local: "Saved on this device",
  imported: "Imported file",
  official: "Bilibili's official summary",
  ai: "AI subtitles",
  unconfirmed: "Subtitles (type unconfirmed)",
  creator: "Creator's chapters",
  back: "Back to subtitles",
  hide: "Hide chapters",
  missing: "No subtitles are available for this video. Use “Creator's chapters” to jump to a section, or import subtitles. No API credit was used.",
};

export const evidenceText = (): EvidenceText => byLang(EVIDENCE_ZH, EVIDENCE_EN, EVIDENCE_HANT);

// 字幕结果的来源标记和界面文案。后台组装、侧边栏和导出都按它注明来源，用的是同一句话。
import { inLang, type OutputLang } from "../output-lang.ts";
import { SOURCE_LABELS_HANT } from "./sources-hant.ts";

// 一份字幕的来源类别：人工、平台自动、官方总结附带、用户导入，以及读到了正文但确认不了是人工还是自动的。
export const CAPTION_KINDS = Object.freeze(["human", "auto", "official-ai", "imported", "unconfirmed"] as const);
export type CaptionKind = (typeof CAPTION_KINDS)[number];

/** 这次实际读到正文的途径，和人工或自动生成等来源类别分开。只在本次读取的回复里传递。 */
export type CaptionReadPath = "track" | "panel" | "player";

// 播放器一条字幕都没有、改用官方总结附带的 AI 字幕时记的名字。
export const OFFICIAL_SUBTITLE_LABEL = "B站官方总结里的 AI 字幕";

// 用户自己导入的字幕文件（SRT、VTT）记的名字。按视频存在本机，有它时优先用它，不再向平台取字幕。
export const IMPORTED_SUBTITLE_LABEL = "导入的字幕文件";

// 存下来的名字是简体这份；别的界面显示时换成那种语言的。
const SOURCE_LABELS_EN: Readonly<Partial<Record<CaptionKind, string>>> = {
  "official-ai": "AI subtitles from Bilibili's official summary",
  imported: "Imported subtitle file",
};

/** 简幕替官方总结字幕和导入文件起的名字按界面语言出；简体界面和别的来源回 null，照存下来的名字显示。 */
export function sourceLabel(kind: CaptionKind | undefined, lang: OutputLang): string | null {
  const labels = inLang<Readonly<Partial<Record<CaptionKind, string>>> | null>(lang, null, SOURCE_LABELS_EN, SOURCE_LABELS_HANT);
  return labels && kind ? (labels[kind] ?? null) : null;
}

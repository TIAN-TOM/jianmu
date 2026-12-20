// 设置和字幕入口共用的说明。调用处按开关选用，关闭的读取方式不进入页面包。
// 英文句首的空格用于接在上一句后面。
import { inLang, type UiLang } from "./ui-lang.ts";
import { OPENING_NOTE_HANT, PLAYER_NOTE_HANT } from "./youtube-read-text-hant.ts";

export const openingNote = (lang: UiLang): string =>
  inLang(lang, "读取字幕时，简幕会打开文字稿。", " To read subtitles, it opens the transcript.", OPENING_NOTE_HANT);

export const playerNote = (lang: UiLang): string =>
  inLang(
    lang,
    "若找不到文字稿入口，简幕会尝试读取播放器的字幕，必要时会临时开启字幕。",
    " If there’s no transcript button, Jianmu tries the player’s subtitles and may briefly turn them on.",
    PLAYER_NOTE_HANT,
  );

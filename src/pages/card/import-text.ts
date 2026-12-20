import { byLang } from "../shared/ui-lang.ts";
import { IMPORT_HANT } from "./import-text-hant.ts";

const IMPORT_ZH = {
  choose: "更换字幕文件",
  replaceTitle: "替换已导入的字幕？",
  checkTitle: "这是当前视频的字幕吗？",
  overrun: "字幕时间超出视频时长。",
  undercoverage: "字幕结束得比视频早很多，可能不完整。",
  previous: "现有字幕",
  next: "新字幕",
  selected: "所选文件",
  range: "字幕时间",
  duration: "视频时长",
  unknown: "未知",
  original: "只替换简幕里的字幕，电脑上的文件不变。",
  add: "仍要导入",
  replace: "替换",
  replaceAnyway: "仍要替换",
  video: "当前视频",
};

export type ImportText = typeof IMPORT_ZH;

const IMPORT_EN: ImportText = {
  choose: "Choose another subtitle file",
  replaceTitle: "Replace the imported subtitles?",
  checkTitle: "Is this the right file for this video?",
  overrun: "The subtitles run past the end of the video.",
  undercoverage: "The subtitles end well before the video does. The file may be incomplete.",
  previous: "Current subtitles",
  next: "New subtitles",
  selected: "Selected file",
  range: "Subtitle times",
  duration: "Video length",
  unknown: "Unknown",
  original: "Only Jianmu’s copy changes. Your files stay the same.",
  add: "Import anyway",
  replace: "Replace",
  replaceAnyway: "Replace anyway",
  video: "Video",
};

export const importText = () => byLang(IMPORT_ZH, IMPORT_EN, IMPORT_HANT);

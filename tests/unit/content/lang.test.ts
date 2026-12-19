// 播放页上的界面语言：外观到之前跟随浏览器；外观里带了语言选项就按它，选项变了才算变；
// 认不出的选项、没带选项都按跟随浏览器。播放页上的字按语言出，中文那份照旧。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createContentLang, languageSettingOf } from "../../../src/content/lang.ts";
import { contentText } from "../../../src/content/text.ts";
import { NOTE_TITLE, noteIcon } from "../../../src/content/hover-icons.ts";
import { frameIcon } from "../../../src/content/frame-icon.ts";

test("外观到之前按浏览器的界面语言定", () => {
  assert.equal(createContentLang(() => "zh-CN").current(), "zh");
  assert.equal(createContentLang(() => "en-AU").current(), "en");
  assert.equal(createContentLang(() => "").current(), "en", "读不到界面语言时按英文");
});

test("外观里的语言选项：选了就按它，跟随浏览器时看界面语言；变了才回 true", () => {
  const lang = createContentLang(() => "zh-CN");
  assert.equal(lang.update({ accentTheme: "marker", inPageCard: true, language: "zh" }), false);
  assert.equal(lang.update({ accentTheme: "marker", inPageCard: true, language: "en" }), true);
  assert.equal(lang.current(), "en");
  assert.equal(lang.update({ language: "en" }), false);
  assert.equal(lang.update({ language: "auto" }), true);
  assert.equal(lang.current(), "zh");
});

test("繁体：选了繁体就按它；跟随浏览器时台湾、香港、澳门和带 Hant 的界面语言算繁体", () => {
  assert.equal(createContentLang(() => "zh-TW").current(), "zh-Hant");
  assert.equal(createContentLang(() => "zh_HK").current(), "zh-Hant");
  assert.equal(createContentLang(() => "zh-Hant-MO").current(), "zh-Hant");
  const lang = createContentLang(() => "zh-CN");
  assert.equal(lang.update({ language: "zh-Hant" }), true);
  assert.equal(lang.current(), "zh-Hant");
  assert.equal(lang.update({ language: "zh-Hant" }), false);
  assert.equal(lang.update({ language: "zh" }), true);
  assert.equal(languageSettingOf({ language: "zh-Hant" }), "zh-Hant");
  assert.equal(languageSettingOf({ language: "zh-TW" }), "auto");
});

test("没带语言选项、选项认不出时按跟随浏览器", () => {
  assert.equal(languageSettingOf({ accentTheme: "marker", inPageCard: true }), "auto");
  assert.equal(languageSettingOf({ language: "fr" }), "auto");
  assert.equal(languageSettingOf(null), "auto");
  assert.equal(languageSettingOf({ language: "en" }), "en");
  const lang = createContentLang(() => "en-US");
  assert.equal(lang.update({ accentTheme: "marker", inPageCard: true }), false);
  assert.equal(lang.current(), "en");
});

test("播放页上的字：中文照旧，英文是英文", () => {
  assert.equal(contentText("zh").noteTitle, "在当前时间点记笔记（快捷键 N）。同意使用模型后，自动润色可能产生费用。");
  assert.equal(NOTE_TITLE, contentText("zh").noteTitle);
  assert.equal(noteIcon("zh").title, NOTE_TITLE);
  assert.equal(noteIcon("en").title, "Add a note at the current time (shortcut N). Once you consent to model requests, automatic polishing may incur charges.");
  assert.equal(contentText("en").cardTitle, "Jianmu summary card");
  assert.equal(frameIcon("zh").title, "解释当前画面");
  assert.equal(frameIcon("en").title, "Explain this frame");
});

test("播放页上的字：繁体是繁体那份", () => {
  assert.equal(contentText("zh-Hant").noteTitle, "在目前時間點做筆記（快速鍵 N）。同意使用模型後，自動潤飾可能產生費用。");
  assert.equal(noteIcon("zh-Hant").title, contentText("zh-Hant").noteTitle);
  assert.equal(frameIcon("zh-Hant").title, "解釋目前畫面");
});

test("记笔记以后图标旁闪的字：简体、繁体都不超过 8 个字，图标旁放得下", () => {
  for (const lang of ["zh", "zh-Hant"] as const) {
    const text = contentText(lang);
    const flashes = [text.saving, text.duplicate, text.savedUnpolished, text.saved, text.saveFailed, ...Object.values(text.shortFailures)];
    for (const flash of flashes) assert.ok([...flash].length <= 8, `${lang}：「${flash}」太长`);
  }
  assert.equal(contentText("zh").duplicate, "这里已经记过了");
  assert.equal(contentText("zh-Hant").shortFailures.NEED_LOGIN, "要先登入");
});

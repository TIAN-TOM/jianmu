import assert from "node:assert/strict";
import { test } from "node:test";
import { QUESTION_MAX, quoteQuestion } from "../../../src/pages/card/quote-question.ts";
import { readerText } from "../../../src/pages/card/reader-text.ts";
import { setUiLanguage } from "../../../src/pages/shared/ui-lang.ts";

test("选词提问：保留完整单词，跨行不会带入时间或换行，按每种语言实际的模板给输入框留空间", () => {
  for (const language of ["en", "zh-Hant", "zh"] as const) {
    setUiLanguage(language, language);
    const prompt = readerText().askPrompt;
    assert.equal(quoteQuestion("  line  ", prompt), prompt("line"));
    assert.equal(quoteQuestion(" short \r\n  example\n\n text ", prompt), prompt("short example text"));
    const available = QUESTION_MAX - prompt("").length;
    assert.equal(quoteQuestion("字".repeat(available), prompt).length, QUESTION_MAX);
    const cut = quoteQuestion("a".repeat(available - 2) + "🏔️" + "b".repeat(40), prompt);
    assert.ok(cut.length <= QUESTION_MAX);
    assert.equal(cut, prompt("a".repeat(available - 2) + "…"));
  }
});

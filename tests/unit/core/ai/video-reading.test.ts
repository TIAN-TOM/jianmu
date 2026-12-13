import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readingFocus, readingProfile, readingRole } from "../../../../src/core/ai/video-reading.ts";
import { classifyVideo } from "../../../../src/core/ratings.ts";
import { extractPromptSection, localizePrompt } from "../../../../src/core/ai/prompt.ts";
import { readingPlan } from "../../../../src/pages/sidepanel/reading-time.ts";

const cases = [
  ["安装教程", "tutorial", ["准备材料", "运行命令", "排查错误"]],
  ["專訪講者", "interview", ["來賓觀點", "過往經歷", "質疑與反駁"]],
  ["Science explained", "lesson", ["Concepts", "How it works", "Experiments"]],
  ["数据库公开课", "lesson", ["基本概念", "运行机制", "实际应用"]],
  ["Weekly roundup", "news", ["Timeline", "Statement", "Unconfirmed report"]],
  ["相机测评", "review", ["适合谁", "续航测试", "优缺点"]],
  ["城市紀錄片", "documentary", ["歷史背景", "親歷者", "轉折點"]],
] as const;

test("标题选读法，三个时间档保留原下标，长档按时间复原", () => {
  for (const [title, style, headings] of cases) {
    assert.equal(readingProfile(title), style, title);
    const rows = [...headings].reverse().map((text) => ({ title: text, summary: "内容", quote: "", key: false }));
    const brief = readingPlan(rows, "结论", 30, title);
    const middle = readingPlan(rows, "结论", 180, title);
    const deep = readingPlan(rows, "结论", 600, title);
    assert.equal(brief.selected.size, 2);
    assert.ok(brief.selected.has(style === "news" ? 0 : ["lesson", "tutorial"].includes(style) ? 1 : 2));
    assert.deepEqual(middle.indices, [2, 1, 0], title);
    assert.deepEqual([...middle.sections.values()], ["first", "second", "third"]);
    assert.deepEqual(deep.indices, [0, 1, 2]);
  }
});

test("混合标题保留原评分规则，读法可由章节补足，线索不足或冲突时不猜", () => {
  const title = "新闻访谈";
  assert.equal(classifyVideo(title), "interview");
  assert.equal(readingProfile(title), null);
  assert.equal(readingProfile(title, ["嘉宾观点", "反驳"]), "interview");
  assert.equal(readingProfile("", ["背景", "结果"]), null);
  assert.equal(readingProfile("", ["安装依赖"]), null);
  assert.equal(readingProfile("", ["安装", "输入"]), null);
  assert.equal(readingProfile("", ["准备材料", "输入命令"]), "tutorial");
  assert.equal(readingProfile("", ["准备材料", "输入命令", "事件进展", "各方声明"]), null);
  assert.equal(readingProfile("音乐会", ["准备材料", "输入命令"]), null);
  assert.equal(readingFocus(null), "");
});

test("新闻里的推测和访谈里的反驳不能因为标题含声明就归为普通陈述", () => {
  assert.equal(readingRole("news", "发布消息", "这条消息尚未确认"), "third");
  assert.equal(readingRole("news", "團隊聲明", "內容未經證實"), "third");
  assert.equal(readingRole("news", "Statement released", "This is unverified."), "third");
  assert.equal(readingRole("interview", "嘉宾回应", "我不同意"), "third");
  assert.equal(readingRole("review", "无关", ""), undefined);
});

test("三语分块和两种汇总只填一条固定的类型提示，不把外部文字拼入规则", () => {
  for (const file of ["chapters", "verdict", "verdict-comments"]) {
    const template = readFileSync(new URL("../../../../prompts/skim/" + file + ".md", import.meta.url), "utf8");
    for (const lang of ["zh", "zh-Hant", "en"] as const) {
      const md = localizePrompt(template, lang);
      for (const [title, style] of cases) {
        const focus = readingFocus(readingProfile(title + " {videoTitle}"));
        assert.equal(focus, readingFocus(style));
        assert.ok(focus.length > 0 && focus.length <= 55);
        const user = extractPromptSection(md, "用户提示词", { readingFocus: focus, videoTitle: title });
        assert.equal(user.split(focus).length, 2);
        assert.ok(!extractPromptSection(md, "系统提示词", { readingFocus: focus }).includes(focus));
      }
    }
  }
});

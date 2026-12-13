import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { QA_PROMPT, QA_USER_SECTIONS } from "../../../../src/background/services/qa.ts";
import { extractPromptSection, fillPromptVariables, localizePrompt, type PromptVariables } from "../../../../src/core/ai/prompt.ts";
import { groundQaAnswer } from "../../../../src/core/qa/citations.ts";

const PROMPTS_DIR = new URL("../../../../prompts/", import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, PROMPTS_DIR), "utf8");
// 这几份模板按输出语言填好再发；翻译另按方向取规则，整理字幕和笔记润色不分语言。
const LOCALIZED = new Set(["skim/chapters.md", "skim/verdict.md", "skim/verdict-comments.md", "common/qa.md", "study/explain.md", "study/frame-explain.md"]);
const readZh = (file: string): string => (LOCALIZED.has(file) ? localizePrompt(read(file), "zh") : read(file));

const SAMPLE_MARKDOWN = [
  "# 标题",
  "",
  "## 系统提示词",
  "",
  "```",
  "你好 {name}，时长 {duration}。",
  "```",
  "",
  "## 用户提示词",
  "",
  "```",
  "内容：{body}",
  "```",
  "",
  "## 变量",
  "",
  "- `{name}` — 名字",
].join("\n");

test("按小节标题取出代码块并替换变量", () => {
  assert.equal(
    extractPromptSection(SAMPLE_MARKDOWN, "系统提示词", {
      name: "小明",
      duration: "3:20",
    }),
    "你好 小明，时长 3:20。",
  );
  assert.equal(extractPromptSection(SAMPLE_MARKDOWN, "用户提示词", { body: "正文" }), "内容：正文");
});

test("只取本小节的代码块，不会串到下一节", () => {
  const section = extractPromptSection(SAMPLE_MARKDOWN, "系统提示词", {});
  assert.doesNotMatch(section, /内容/);
});

test("未提供的变量替换成空串，而不是留下占位符", () => {
  const section = extractPromptSection(SAMPLE_MARKDOWN, "系统提示词", {
    name: null,
    duration: undefined,
  });
  assert.equal(section, "你好 ，时长 。");
});

test("小节不存在或没有代码块时报错", () => {
  assert.throws(() => extractPromptSection(SAMPLE_MARKDOWN, "不存在"), /不存在/);
  assert.throws(() => extractPromptSection("## 空节\n\n没有代码块\n", "空节"), /代码块/);
});

test("字幕或简介里恰好写着 {变量} 时不会被再展开一次", () => {
  // 简介排在 chaptersText 前面替换：逐个 split/join 的话，简介里的
  // {chaptersText} 会在下一轮被换成章节正文。
  const user = extractPromptSection(read("skim/verdict.md"), "用户提示词", {
    videoTitle: "标题",
    ownerName: "UP 主",
    durationFormatted: "10:00",
    videoDescription: "简介原文：本期讲 {chaptersText} 和 $& 的区别",
    chaptersText: "[0:00] 开场：讲了开场",
    quotesText: "（无）",
    coverageNote: "章节摘要和金句覆盖了全片。",
  });
  assert.ok(user.includes("简介原文：本期讲 {chaptersText} 和 $& 的区别"));
  assert.equal(user.split("[0:00] 开场：讲了开场").length - 1, 1, "章节正文只该出现在章节摘要那一处");
});

test("变量替换一次扫完：没给值的占位符和 JSON 示例原样保留", () => {
  assert.equal(fillPromptVariables('{a}+{b}={c} {"json": 1}', { a: "{b}", b: "2" }), '{b}+2={c} {"json": 1}');
  assert.equal(fillPromptVariables("{a}", { a: null }), "");
  assert.equal(fillPromptVariables("{toString}", {}), "{toString}", "原型链上的名字不算变量");
});

/**
 * 服务传的变量名与提示词文件里写的占位符必须一一对应。
 * 对不上的话不会报错，只会把 `{videoTitle}` 这样的字面量原样发给模型——
 * 输出质量悄悄变差，很难在运行时发现。
 */
const PROMPTS: Readonly<Record<string, PromptVariables>> = {
  "skim/chapters.md": {
    readingFocus: "留意材料中的适用条件。\n",
    startFormatted: "0:00",
    durationFormatted: "10:00",
    lateThreshold: "7:30",
    videoTitle: "测试标题",
    ownerName: "测试 UP",
    videoDescription: "测试简介",
    transcriptText: "[0:00] 测试字幕",
    rangeNote: "（全片切成 3 段，这是第 1 段）",
    contextNote: "上一段末尾：[0:00] 上一段的结尾",
  },
  "study/explain.md": {
    videoTitle: "测试标题",
    selectedText: "测试选中",
    transcriptContext: "测试上下文",
  },
  "study/tidy.md": {
    videoTitle: "测试标题",
    segmentsJson: '{"segments":[{"id":"s1","text":"大家好"}]}',
  },
  "study/frame-explain.md": {
    videoTitle: "测试标题",
    frameTime: "1:23",
    transcriptContext: "1:20 测试字幕",
  },
  "study/translation.md": {
    targetLangName: "简体中文",
    langRules: "- 测试规则",
    videoTitle: "测试标题",
    segmentsJson: '{"segments":[{"id":"s1","text":"hello"}]}',
  },
  "study/note-polish.md": {
    videoTitle: "测试标题",
    fullContext: "测试上下文",
    beforeText: "前文",
    targetText: "目标",
    afterText: "后文",
  },
  "common/qa.md": {
    videoTitle: "测试视频",
    ownerName: "UP 主",
    question: "用户的问题",
    transcriptText: "[0:00] 字幕句子",
  },
  "skim/verdict.md": {
    readingFocus: "留意材料中的适用条件。\n",
    videoTitle: "测试标题",
    ownerName: "测试 UP",
    durationFormatted: "10:00",
    videoDescription: "测试简介",
    chaptersText: "[0:00] 开场：讲了开场",
    quotesText: "[0:05] 一句金句",
    coverageNote: "章节摘要和金句覆盖了全片。",
  },
  "skim/verdict-comments.md": {
    readingFocus: "留意材料中的适用条件。\n",
    videoTitle: "测试标题",
    ownerName: "测试 UP",
    durationFormatted: "10:00",
    videoDescription: "测试简介",
    chaptersText: "[0:00] 开场：讲了开场",
    quotesText: "[0:05] 一句金句",
    coverageNote: "章节摘要和金句覆盖了全片。",
    commentsText: "[1] 赞 3：测试评论",
  },
};

// 每份模板拼消息要读的小节：问答的用户消息分三块（见 services/qa.ts），其余是一段系统提示词加一段用户提示词。
const sectionsOf = (file: string): readonly string[] => ["系统提示词", ...(file === QA_PROMPT ? QA_USER_SECTIONS : ["用户提示词"])];

test("三种输出语言里，启用评论也沿用同一套回看标准。热度和评论立场不能直接改分", () => {
  for (const lang of ["zh", "zh-Hant", "en"] as const) {
    const text = (file: string) => extractPromptSection(localizePrompt(read(file), lang), "系统提示词", {});
    const rubric = (body: string) => body.slice(body.indexOf("criteria "), body.indexOf("translatedTitle："));
    const ordinary = text("skim/verdict.md");
    const comments = text("skim/verdict-comments.md");
    assert.match(rubric(ordinary), /detail[\s\S]*evidence[\s\S]*density[\s\S]*spread/);
    assert.equal(rubric(ordinary), rubric(comments));
    assert.match(comments, /点赞数、好评数量、情绪和号召都不能直接加减星/);
  }
});

// 形如 {videoTitle} 的占位符。提示词里的 JSON 示例都以引号开头（{"chapters"），不会误伤。
const PLACEHOLDER = /\{[A-Za-z][A-Za-z0-9_]*\}/;

for (const [file, variables] of Object.entries(PROMPTS)) {
  test(`${file} 含有系统提示词和用户消息的小节`, () => {
    const markdown = readZh(file);
    for (const heading of sectionsOf(file)) {
      const section = extractPromptSection(markdown, heading, variables);
      assert.ok(section.trim().length > 0, `${file}#${heading} 是空的`);
    }
  });

  test(`${file} 的占位符能被完全替换`, () => {
    const markdown = readZh(file);
    for (const heading of sectionsOf(file)) {
      const section = extractPromptSection(markdown, heading, variables);
      const leftover = section.match(PLACEHOLDER);
      assert.equal(leftover, null, `${file}#${heading} 残留未替换的占位符：${leftover?.[0]}`);
    }
  });

  test(`${file} 里的每个变量都真的被用到了`, () => {
    const markdown = readZh(file);
    const both = sectionsOf(file)
      .map((heading) => extractPromptSection(markdown, heading, {}))
      .join("\n");
    for (const key of Object.keys(variables)) {
      assert.ok(both.includes(`{${key}}`), `${file} 没有用到服务传入的变量 {${key}}`);
    }
  });
}

test("问答的示例回答守出处协议：每行都有能核对的出处，行首没有列表符号，三种语言一样", () => {
  const entries = [
    { start: 184, text: "连续的字幕原文" },
    { start: 492, text: "另一行的字幕原文" },
    { start: 570, text: "又一行的字幕原文" },
  ];
  for (const lang of ["zh", "zh-Hant", "en"] as const) {
    const system = extractPromptSection(localizePrompt(read("common/qa.md"), lang), "系统提示词", {});
    const example = system.split("\n").find((line) => line.startsWith('{"answer"')) ?? "";
    const answer = (JSON.parse(example) as { answer: string }).answer;
    const lines = answer.split("\n");
    for (const line of lines) assert.doesNotMatch(line, /^\s*(?:[-*•]|\d+[.、)])/, `${lang}: ${line}`);
    assert.equal(groundQaAnswer(answer, entries).answer.split("\n").length, lines.length, `${lang} 的示例有行通不过本机核对`);
  }
});

test("study/translation.md 的三套语言规则小节都存在且非空", () => {
  // 服务按翻译的目标语言在这几节里挑一节注入 {langRules}，
  // 调用处不是字面量，上面那条扫描测试逮不到它，这里单独守。
  for (const heading of ["中文规则", "英文规则", "繁体中文规则"]) {
    const rules = extractPromptSection(read("study/translation.md"), heading, {});
    assert.ok(rules.trim().length > 0, `study/translation.md#${heading} 是空的`);
  }
});

test("分批/分块任务的系统提示词保持稳定前缀，服务商缓存才能命中", () => {
  // 逐批变化的内容一旦混进系统提示词，几十个批次就要为同样的指令
  // 付几十次全价 prefill。segmentsJson 只允许出现在用户提示词里。
  const translationSystem = extractPromptSection(read("study/translation.md"), "系统提示词", {});
  assert.ok(!translationSystem.includes("{segmentsJson}"), "study/translation.md 的系统提示词不该包含逐批变化的 segmentsJson");
  const tidySystem = extractPromptSection(read("study/tidy.md"), "系统提示词", {});
  assert.ok(!/\{\w+\}/.test(tidySystem), "study/tidy.md 的系统提示词不带变量");
  // 概览分块时时长、门槛逐块不同，系统提示词必须全静态。
  const analysisSystem = extractPromptSection(readZh("skim/chapters.md"), "系统提示词", {});
  assert.equal(
    analysisSystem.match(PLACEHOLDER),
    null,
    `skim/chapters.md 系统提示词应为全静态，发现：${analysisSystem.match(PLACEHOLDER)?.[0]}`,
  );
});

test("每份提示词都按模式放：速读的在 skim/，精读的在 study/，两种模式共用的在 common/，后台内联的就是这几份", () => {
  for (const file of Object.keys(PROMPTS)) assert.match(file, /^(?:skim|study|common)\/[a-z-]+\.md$/, file);
  // 解释当前画面那一份、带评论区的结论那一份在开关模块里登记。
  const inlined = ["prompts.ts", "prompts-frame.ts", "prompts-comments.ts"].map((file) => readFileSync(new URL(`../../../../src/background/${file}`, import.meta.url), "utf8")).join("\n");
  const imported = [...inlined.matchAll(/from "prompt:([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(imported.sort(), Object.keys(PROMPTS).sort());
});

test("prompts/ 的源文件没有 \\r：模板按 \\n 解析", () => {
  const files = readdirSync(PROMPTS_DIR, { recursive: true }).map(String).filter((name) => name.endsWith(".md"));
  assert.deepEqual(files.sort(), Object.keys(PROMPTS).sort());
  for (const file of files) assert.ok(!read(file).includes("\r"), `${file} 含有 \\r`);
});

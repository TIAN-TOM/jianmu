import { readFileSync } from "node:fs";
import { overviewHarness, value } from "../helpers/overview-service.ts";
import { formatTimestamp } from "../../src/core/transcript/segment.ts";
import { examples, type Sample } from "./samples.ts";

// 另一组标题先冻结，测试不依赖产品里的词表。回放使用固定回复，不能评估在线服务的写作能力。
const variants = [
  "零基础上手：查询优化", "缓存的工作原理", "对话录音师", "城市要闻", "相机横向对比", "桥梁纪实", "随手记",
  "Export walkthrough", "Tides explained", "In conversation with an author", "City headlines",
  "Battery life review", "Island documentaries", "Notes from the road",
  "字型設定教學", "聲音的科學原理", "深度訪談：博物館", "交通快訊", "螢幕開箱", "村落紀實", "樹蔭下",
];

export function cases() {
  return examples.flatMap((sample, i) => {
    const first = sample.facts[0]!;
    const error = { ...sample, summary: sample.summary.replace(first.accept[0]!, first.reject[0]!) };
    const background = ["这一段重述讨论过程。", "這一段重述討論過程。", "This part recaps the discussion."][["zh", "zh-Hant", "en"].indexOf(sample.lang)]!;
    const chapters = Array.from({ length: 240 }, (_, j) => {
      const slot = [0, 12, 35 + i * 2, 165 + i * 3, 239].indexOf(j);
      const row = sample.chapters[slot] ?? { title: "#" + (j + 1), summary: background };
      return { ...row, at: j * 60 };
    });
    const long: Sample = { ...sample, title: variants[i]!, duration: 14400, chapters };
    return [{ track: "short", sample }, { track: "long", sample: long }, { track: "fault", sample: error }];
  });
}

export async function replay(sample: Sample) {
  let inputChars = 0;
  let outputChars = 0;
  let calls = 0;
  let material = "";
  const h = overviewHarness({
    title: sample.title, outputLang: sample.lang, durationSec: sample.duration,
    template: (file) => readFileSync(new URL("../../prompts/" + file, import.meta.url), "utf8"),
    segments: sample.chapters.map(({ at, summary }, i) => {
      const text = summary.padEnd(150, " ");
      return { id: String(i), start: at, text, texts: [text] };
    }),
    chunkOptions: { maxChars: 6000, singleChars: 8000 },
    respond: ({ user, isVerdict, request }) => {
      calls++;
      for (const message of request.messages ?? []) {
        if (typeof message.content !== "string") throw new Error("Expected text messages");
        inputChars += message.content.length;
      }
      const start = (at: number) => formatTimestamp(at);
      const body = user.split("这一段的字幕：").at(-1)!;
      const chapters = sample.chapters.filter((c) => body.includes("[" + start(c.at) + "] "));
      if (isVerdict) material = user;
      const text = JSON.stringify(isVerdict ? {
        summary: sample.summary, value: sample.detail, verdict: 3, reason: "",
        keyChapters: sample.chapters.filter((c) => c.key).map((c) => start(c.at)),
      } : { chapters: chapters.map((c) => ({ title: c.title, summary: c.summary, start: start(c.at) })), keyQuotes: [] });
      outputChars += text.length;
      return { text };
    },
  });
  const { analysis } = value(await h.generate().result);
  if (!analysis.verdict?.summary || h.verdictAsks().length !== 1 || analysis.chapters?.length !== sample.chapters.length) throw new Error("Incomplete replay: " + sample.id);
  const keys = new Set(Array.isArray(analysis.verdict.keyStarts) ? analysis.verdict.keyStarts : []);
  return {
    sample: { ...sample, summary: String(analysis.verdict.summary), detail: String(analysis.verdict.value ?? ""),
      chapters: analysis.chapters.map((c) => ({ at: c.timestampSeconds, title: String(c.title), summary: String(c.summary), key: keys.has(c.timestampSeconds) })) },
    material, cost: { calls, inputChars, outputChars },
  };
}

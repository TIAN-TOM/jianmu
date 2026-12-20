// 问答服务：检索、生成、引用校验、问答历史。先经任务登记（问题随登记一起交），再凭任务号开始；
// 回答只写进发起时那个视频的历史。
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { ANSWER_MAX_TOKENS, FALLBACK_ANSWER, QA_PROMPT, QA_USER_SECTIONS, QUESTION_MAX } from "../../../../src/background/services/qa.ts";
import { EFFORT_BUDGETS } from "../../../../src/core/ai/provider/effort.ts";
import { QA_ANSWER } from "../../../../src/core/ai/schemas.ts";
import { describe, type Result } from "../../../../src/core/errors.ts";
import type { QaRecord } from "../../../../src/core/notes/records.ts";
import type { TaskView } from "../../../../src/core/tasks.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import type { QaAnswerView, QaHistoryView } from "../../../../src/shared/messages/qa.ts";
import { deferred } from "../../../helpers/deferred.ts";
import { chatReply, type ServiceReply } from "../../../helpers/fake-model-service.ts";
import { SAMPLE_ID } from "../../../helpers/fake-site-service.ts";
import { senders } from "../../../helpers/chrome.ts";
import { studyBackground } from "../../../helpers/study-background.ts";
import { cue, OTHER, studyHarness, VIDEO } from "../../../helpers/study-service.ts";
import { until } from "../../../helpers/wait-until.ts";

// 测引用边界的几条用例按放宽前的 12000 字预算造样例，字数不用跟着正式预算涨。
const OLD_BUDGET = { chars: 12_000, fallbackChars: 12_000 };

const codeOf = (result: Result<unknown>): string => (result.ok ? "ok" : result.code);

const answerOf = (result: Result<QaAnswerView>): QaRecord => {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value.entry;
};

type Sent = { readonly messages?: readonly { readonly role: string; readonly content: unknown }[] | null };

/** 用户消息的几块，按发出的先后。 */
const userParts = (request: Sent): readonly { readonly type: string; readonly text?: string; readonly cache?: true }[] => {
  const content = request.messages?.find((message) => message.role === "user")?.content;
  return Array.isArray(content) ? content : [{ type: "text", text: String(content ?? "") }];
};

const userMessage = (request: Sent): string => userParts(request).map((part) => part.text ?? "").join("\n\n");

// ============================================================
// 走真实后台分发
// ============================================================

const FIRST = videoKey({ platform: "bilibili", videoId: SAMPLE_ID, segment: 1 });
const SECOND = videoKey({ platform: "bilibili", videoId: SAMPLE_ID, segment: 2 });

async function startQa(send: ReturnType<typeof studyBackground>["send"], question: string, video = FIRST) {
  const started = await send<{ readonly task: TaskView; readonly joined: boolean }>("task.start", { kind: "qa", video, question });
  return started;
}

test("问答端到端：检索、生成、引用校验、历史落库与删除", async () => {
  const bg = studyBackground({
    cues: [{ start: 0, duration: 60, text: "字幕原句" }],
    handler: () => chatReply(JSON.stringify({ answer: "结论 【0:00|字幕原句】" })),
  });
  const started = await startQa(bg.send, "这个视频讲了什么？");
  assert.ok(started.ok, JSON.stringify(started));
  const result = await bg.send<QaAnswerView>("qa.ask", { video: FIRST, taskId: started.value.task.id });
  const entry = answerOf(result);
  assert.equal(entry.answer, "结论 [0:00]");
  // 依据由本地从字幕里取，不靠模型摘录。
  assert.deepEqual(entry.citations, [{ startSeconds: 0, quote: "字幕原句" }]);
  assert.ok(entry.clickable.includes(0), "正文里的时间点可以点");
  assert.equal(entry.derived.basis.source, "transcript");
  assert.equal(entry.derived.gen?.feature, "qa");

  const history = await bg.send<QaHistoryView>("qa.history", { video: FIRST });
  assert.ok(history.ok);
  assert.deepEqual(history.value.entries.map((item) => item.question), ["这个视频讲了什么？"]);
  const otherPart = await bg.send<QaHistoryView>("qa.history", { video: SECOND });
  assert.deepEqual(otherPart.ok && otherPart.value.entries, [], "分 P 之间互相隔离");

  assert.deepEqual(await bg.send("qa.delete", { id: entry.id }), { ok: true, value: {} });
  const emptied = await bg.send<QaHistoryView>("qa.history", { video: FIRST });
  assert.deepEqual(emptied.ok && emptied.value.entries, []);
  assert.equal(
    bg.ai.posts()[0]?.body?.max_tokens,
    ANSWER_MAX_TOKENS + EFFORT_BUDGETS.low.outputHeadroom,
    "回答不限字数，输出上限按长回答留；测试服务认不出，另按低档给思考留余量",
  );
  const listed = await bg.send<{ readonly tasks: readonly TaskView[] }>("task.list", {});
  assert.deepEqual(listed.ok && listed.value.tasks, [], "问答任务跑完就收尾");
});

test("卡片提问：登记换到一次性令牌，凭令牌开始，用一次就作废；卡片不收任务号，侧边栏不收令牌；卡片读不了问答历史", async () => {
  const bg = studyBackground({
    cues: [{ start: 0, duration: 60, text: "字幕原句" }],
    handler: () => chatReply(JSON.stringify({ answer: "结论 【0:00|字幕原句】" })),
  });
  const card = senders.cardFor(FIRST);
  const started = await bg.send<{ readonly task: TaskView; readonly joined: boolean; readonly token?: string }>("task.start", { kind: "qa", video: FIRST, question: "卡片上的问题" }, card);
  assert.ok(started.ok && started.value.token, JSON.stringify(started));
  const token = started.value.token;
  assert.equal(codeOf(await bg.send("qa.ask", { video: FIRST, taskId: started.value.task.id }, card)), "FORBIDDEN", "卡片不收任务号");
  assert.equal(codeOf(await bg.send("qa.ask", { video: FIRST, token })), "FORBIDDEN", "侧边栏不收令牌");
  for (const req of [{ video: FIRST, taskId: "t", token }, { video: FIRST, token: "" }, { video: FIRST, token, extra: 1 }]) {
    assert.equal(codeOf(await bg.send("qa.ask", req, card)), "INVALID_REQUEST", JSON.stringify(req));
  }
  const entry = answerOf(await bg.send<QaAnswerView>("qa.ask", { video: FIRST, token }, card));
  assert.equal(entry.question, "卡片上的问题");
  assert.equal(codeOf(await bg.send("qa.ask", { video: FIRST, token }, card)), "TASK_NOT_FOUND", "令牌用一次就作废");
  const history = await bg.send<QaHistoryView>("qa.history", { video: FIRST }, card);
  assert.ok(history.ok && history.value.entries.some((item) => item.id === entry.id));
  assert.equal(codeOf(await bg.send("qa.history", { video: SECOND }, card)), "VIDEO_CHANGED");
  assert.equal(codeOf(await bg.send("explain.selection", { video: FIRST, taskId: "t" }, card)), "FORBIDDEN");
});

test("再次提问的时间写成了开头时，用实际问句和答句定位；找不到独立依据的补充不显示", async () => {
  const h = studyHarness({
    transcripts: { [VIDEO]: [
      cue(12, "We picked the canal route."), cue(18, "There are three bridges."),
      cue(22, "We set off tomorrow."), cue(28, "Take your boots."),
      cue(262, "Was it three bridges on that route?"), cue(268, "Yes, all three are open."),
    ] },
    ai: { replies: { qa: JSON.stringify({ answer: [
      "走运河，经过三座桥。【0:18|There are three bridges.】",
      "后来又核对了桥的数量。【0:22|Was it three bridges on that route?】【0:28|Yes, all three are open.】",
      "第三次又问了一遍。【0:28|What about the fourth bridge?】",
    ].join("\n") }) } },
  });
  const entry = answerOf(await h.ask("走哪条路，经过几座桥？").result);
  assert.equal(entry.answer, "走运河，经过三座桥。[0:18]\n后来又核对了桥的数量。[4:22][4:28]");
  assert.deepEqual(entry.clickable, [18, 262, 268]);
  assert.deepEqual(entry.citations.map((citation) => citation.quote), [
    "There are three bridges.", "Was it three bridges on that route?", "Yes, all three are open.",
  ]);
  assert.deepEqual((await h.qaStore.byVideo(VIDEO))[0], entry);
});

test("空问题与超长问题在入口被拦下，不发起模型请求", async () => {
  const bg = studyBackground({ handler: () => chatReply(JSON.stringify({ answer: "x" })) });
  assert.deepEqual(await startQa(bg.send, "   "), { ok: false, code: "EMPTY_QUESTION" });
  assert.equal(QUESTION_MAX, 2000);
  assert.deepEqual(await startQa(bg.send, "问".repeat(2001)), { ok: false, code: "QUESTION_TOO_LONG" });
  assert.equal((await startQa(bg.send, "问".repeat(2000))).ok, true, "2000 个字以内照常登记");
  assert.equal(bg.ai.posts().length, 0);
  assert.equal(bg.site.calls.length, 0, "登记时不取字幕");
});

// 完整的信封切在后半句之前：内层正文和外层的结束原因一起丢了，补齐以后才读得出来。
function cutChatEnvelope(content: string, marker: string): ServiceReply {
  const full = JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] });
  const raw = full.slice(0, full.indexOf(marker));
  assert.throws(() => JSON.parse(raw), "切出来的信封本身不是合法 JSON");
  return { ok: true, status: 200, text: async () => raw, json: async () => JSON.parse(raw) };
}

test("问答的回答来自补齐的信封：返回的结果和存下的记录都标着可能不完整", async () => {
  const bg = studyBackground({
    cues: [{ start: 0, duration: 10, text: "字幕依据" }],
    handler: () => cutChatEnvelope(JSON.stringify({ answer: "【0:00|字幕依据】 前半句已经到达，后半句尚未到达" }), "后半句"),
  });
  const started = await startQa(bg.send, "字幕说了什么？");
  assert.ok(started.ok);
  const entry = answerOf(await bg.send<QaAnswerView>("qa.ask", { video: FIRST, taskId: started.value.task.id }));
  assert.equal(entry.answer, "[0:00] 前半句已经到达，");
  assert.equal(entry.truncated, true);
  assert.equal(bg.ai.posts().length, 1, "断掉的连接加大预算也补不回来，不再付一次费");
  const history = await bg.send<QaHistoryView>("qa.history", { video: FIRST });
  assert.ok(history.ok);
  const [saved] = history.value.entries;
  assert.equal(saved?.answer, entry.answer);
  assert.equal(saved?.truncated, true);
});

test("同一个问题连点两下：登记接上同一个任务，两次开始只发一次模型请求，拿到同一份回答", async () => {
  const { promise: gate, resolve: release } = deferred();
  const bg = studyBackground({ handler: async () => (await gate, chatReply(JSON.stringify({ answer: "第一句 【0:00|字幕】" }))) });
  const first = await startQa(bg.send, "讲了什么");
  const second = await startQa(bg.send, "  讲了什么  ");
  assert.ok(first.ok && second.ok);
  assert.equal(second.value.task.id, first.value.task.id, "去掉首尾空白后是同一个问题");
  assert.equal(second.value.joined, true);
  const different = await startQa(bg.send, "别的问题");
  assert.ok(different.ok);
  assert.notEqual(different.value.task.id, first.value.task.id, "同一视频的不同问题各起各的，没有互斥");

  const asking = [first, second].map((started) => bg.send<QaAnswerView>("qa.ask", { video: FIRST, taskId: started.ok ? started.value.task.id : "" }));
  assert.ok(await until(() => bg.ai.posts().length === 1));
  release();
  const [one, two] = await Promise.all(asking);
  assert.deepEqual(one, two);
  assert.equal(bg.ai.posts().length, 1);
});

// ============================================================
// 服务本身
// ============================================================

test("引用全是幻觉时整条回答替换为兜底文案", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "编造的结论，没有任何时间戳" }) } } });
  const entry = answerOf(await h.ask("随便问点什么").result);
  assert.equal(entry.answer, FALLBACK_ANSWER);
  assert.deepEqual(entry.citations, []);
  assert.match(entry.answer, /无法核实/);
});

test("取消问答任务返回 TASK_CANCELED 且不落历史", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  h.fake.hold("qa");
  const { taskId, result } = h.ask("会话中途取消");
  assert.ok(await until(() => h.fake.count("qa") === 1), "请求已经发出去");
  assert.ok(h.tasks.cancel(await taskId));
  assert.deepEqual(await result, { ok: false, code: "TASK_CANCELED" });
  assert.deepEqual(await h.qaStore.byVideo(VIDEO), []);
  assert.deepEqual(h.tasks.list(), [], "任务按取消收尾");
  assert.deepEqual(h.logs, [], "用户点停止不是故障，不报错误");
});

test("问答历史落库失败时，已生成的回答照常返回并如实标注", async () => {
  const h = studyHarness({
    ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } },
    wrapQa: (inner) => ({ ...inner, commit: async () => Promise.reject(Object.assign(new Error("磁盘满"), { name: "UnknownError" })) }),
  });
  const result = await h.ask("结论？").result;
  assert.ok(result.ok, "落库失败不吞掉已经生成、已经花了钱的回答");
  assert.equal(result.value.historySaved, false);
  assert.equal(result.value.entry.answer, "结论 [0:00]");
  assert.deepEqual(h.logs, [{ level: "error", label: "问答历史保存失败" }]);
});

test("核对短引后保留正文的标点和排版", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "  “结论 【0:00|字幕句子】。”  " }) } } });
  const entry = answerOf(await h.ask("问题").result);
  assert.equal(entry.answer, "  “结论 [0:00]。”  ", "模型输出原样保存，样式归页面管");
  assert.deepEqual(entry.citations, [{ startSeconds: 0, quote: "字幕句子" }], "依据由本地从字幕提取");
  assert.equal(h.fake.count("qa"), 1);
});

test("回答由被截断的正文补齐得到时，标上可能不完整并随历史保存", async () => {
  const h = studyHarness({ ai: { replies: { qa: { text: '{"answer":"结论是 【0:00|字幕句子】 讲到了一半', truncated: true } } } });
  const entry = answerOf(await h.ask("问题").result);
  assert.equal(entry.answer, "结论是 [0:00] 讲到了一半");
  assert.equal(entry.truncated, true);
  const [saved] = await h.qaStore.byVideo(VIDEO);
  assert.equal(saved?.truncated, true, "截断标记随问答历史落库");
});

test("没被截断、或换成了兜底文案时，问答记录不带截断标记", async () => {
  const complete = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  assert.equal("truncated" in answerOf(await complete.ask("问题").result), false);

  // 截断后的回答一条引用都没有：整条换成兜底文案，那段正文没用上。
  const fallback = studyHarness({ ai: { replies: { qa: { text: '{"answer":"没有时间戳的半句', truncated: true } } } });
  const replaced = answerOf(await fallback.ask("问题").result);
  assert.equal(replaced.answer, FALLBACK_ANSWER);
  assert.equal("truncated" in replaced, false);
  const [saved] = await fallback.qaStore.byVideo(VIDEO);
  assert.equal(saved && "truncated" in saved, false);
});

test("问答按回答正文的 schema 请求结构化输出", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  answerOf(await h.ask("问题").result);
  assert.deepEqual(
    h.fake.calls.map((call) => call.request.responseFormat),
    [QA_ANSWER],
  );
  assert.equal(h.fake.calls[0]?.frozen?.feature, "qa", "按登记时取定的问答配置发");
});

test("服务限流或过载、传输层要等一会儿再重发时，等待提示写进问答任务的进度", async () => {
  const h = studyHarness({
    ai: {
      replies: {
        qa: (request) => {
          request.onRetry?.({ status: 529, delayMs: 3000, message: "服务繁忙，3 秒后重试…" });
          return JSON.stringify({ answer: "结论 【0:00|字幕句子】" });
        },
      },
    },
  });
  const { taskId, result } = h.ask("问题");
  answerOf(await result);
  const id = await taskId;
  assert.ok(
    h.broadcasts.some((message) => message.type === "task.changed" && message.task.id === id && message.task.message === "服务繁忙，3 秒后重试…"),
    JSON.stringify(h.broadcasts),
  );
});

// 不认结构化输出的中转站、不守约定的模型会直接用散文回答。
test("模型用散文回答时保留这份已付费的回答，引用照样校验", async () => {
  const h = studyHarness({ ai: { replies: { qa: "根据字幕，结论在 【0:00|字幕句子】 讲到。" } } });
  const entry = answerOf(await h.ask("结论？").result);
  assert.equal(entry.answer, "根据字幕，结论在 [0:00] 讲到。");
  assert.equal(entry.citations.length, 1);
  assert.equal((await h.qaStore.byVideo(VIDEO)).length, 1, "存进了问答历史");
});

test("散文回答里没有落在字幕范围内的引用：照旧换成兜底文案", async () => {
  const h = studyHarness({ ai: { replies: { qa: "这个视频讲了很多方法。" } } });
  assert.equal(answerOf(await h.ask("结论？").result).answer, FALLBACK_ANSWER);
});

test("像 JSON 又解析不了的回答报 QA_PARSE_FAILED，提示换模型，不显示 V8 的报错", async () => {
  const h = studyHarness({ ai: { replies: { qa: "{oops 不是 JSON [" } } });
  const result = await h.ask("结论？").result;
  assert.deepEqual(result, { ok: false, code: "QA_PARSE_FAILED" }, "不带解析器的报错");
  assert.match(describe("QA_PARSE_FAILED", undefined, "zh"), /按功能选模型/);
  assert.doesNotMatch(describe("QA_PARSE_FAILED", undefined, "zh"), /Unexpected token|JSON/);
  assert.deepEqual(await h.qaStore.byVideo(VIDEO), []);
});

test("回答回来时侧边栏已经换了视频：回答只写进发起时那个视频的历史", async () => {
  const h = studyHarness({
    transcripts: { [VIDEO]: [cue(0, "原视频的字幕", 60)], [OTHER]: [cue(0, "新视频的字幕", 60)] },
    ai: { replies: { qa: (request) => JSON.stringify({ answer: `${userMessage(request).includes("原视频") ? "原视频" : "新视频"}的回答 【0:00|的字幕】` }) } },
  });
  const release = h.fake.hold("qa");
  const original = h.ask("原视频讲了什么", VIDEO);
  assert.ok(await until(() => h.fake.count("qa") === 1));
  // 用户换到另一个视频，又问了一句；这时原视频的回答才回来。
  const switched = h.ask("新视频讲了什么", OTHER);
  assert.ok(await until(() => h.fake.count("qa") === 2));
  release();
  answerOf(await original.result);
  answerOf(await switched.result);
  assert.deepEqual((await h.qaStore.byVideo(VIDEO)).map((item) => [item.question, item.answer]), [["原视频讲了什么", "原视频的回答 [0:00]"]]);
  assert.deepEqual((await h.qaStore.byVideo(OTHER)).map((item) => [item.question, item.answer]), [["新视频讲了什么", "新视频的回答 [0:00]"]]);
});

test("等模型的工夫清除了本机数据：回答照常交回，不写进问答历史", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  const release = h.fake.hold("qa");
  const { result } = h.ask("问题");
  assert.ok(await until(() => h.fake.count("qa") === 1));
  await h.guard.clear("all", async () => {});
  release();
  const answered = await result;
  assert.ok(answered.ok);
  assert.equal(answered.value.historySaved, false);
  assert.deepEqual(await h.qaStore.byVideo(VIDEO), []);
});

test("只认登记成问答、而且是这个视频的任务号：别的任务、别的视频都不认，不取字幕也不发请求", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  const explainTask = await h.register("explain", { selection: "词", context: "" });
  assert.deepEqual(await h.qa.ask(explainTask, VIDEO), { ok: false, code: "TASK_NOT_FOUND" });
  const qaTask = await h.register("qa", { question: "问题" });
  assert.deepEqual(await h.qa.ask(qaTask, OTHER), { ok: false, code: "TASK_NOT_FOUND" });
  assert.deepEqual(await h.qa.ask("missing", VIDEO), { ok: false, code: "TASK_NOT_FOUND" });
  assert.equal(h.reads().ensure, 0);
  assert.equal(h.fake.count(), 0);
});

test("问答开始后，同一视频能接上在跑的任务，换了视频不能接走原来的回答", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  const task = await h.register("qa", { question: "问题" });
  const [first, joined, other] = await Promise.all([h.qa.ask(task, VIDEO), h.qa.ask(task, VIDEO), h.qa.ask(task, OTHER)]);
  assert.ok(first.ok);
  assert.deepEqual(joined, first);
  assert.deepEqual(other, { ok: false, code: "TASK_NOT_FOUND" });
  assert.equal(h.reads().ensure, 1);
  assert.equal(h.fake.count("qa"), 1);
});

test("没有字幕时照实报取字幕的错，不发模型请求", async () => {
  const h = studyHarness({ transcripts: { [VIDEO]: "NEED_LOGIN" }, ai: { replies: { qa: JSON.stringify({ answer: "x" }) } } });
  assert.deepEqual(await h.ask("问题").result, { ok: false, code: "NEED_LOGIN" });
  const empty = studyHarness({ transcripts: { [VIDEO]: [] }, ai: { replies: { qa: JSON.stringify({ answer: "x" }) } } });
  assert.deepEqual(await empty.ask("问题").result, { ok: false, code: "NO_TRANSCRIPT" });
  assert.equal(h.fake.count() + empty.fake.count(), 0);
});

test("只送字幕骨架时，引用不能用同一行被截掉的原文", async () => {
  const long = (index: number) => `第${index + 1}分钟这一段讲的是普通的田间管理，`.repeat(25) + "末尾才提到番茄。";
  const cues = Array.from({ length: 30 }, (_, index) => cue(index * 60, long(index), 60));
  const fabricated = studyHarness({ transcripts: { [VIDEO]: cues }, qaBudget: OLD_BUDGET, ai: { replies: { qa: JSON.stringify({ answer: "开头讲的是种番茄 【0:00|末尾才提到番茄】" }) } } });
  const made = answerOf(await fabricated.ask("总结一下").result);
  assert.match(made.answer, /部分字幕.*无法核实/, "送出的骨架只有行首，不能用同一行末尾的话作证");
  assert.deepEqual(made.citations, []);

  const grounded = studyHarness({ transcripts: { [VIDEO]: cues }, qaBudget: OLD_BUDGET, ai: { replies: { qa: JSON.stringify({ answer: "开头讲田间管理 【0:00|第1分钟这一段讲的是普通的田间管理】" }) } } });
  const kept = answerOf(await grounded.ask("总结一下").result);
  assert.equal(kept.answer, "开头讲田间管理 [0:00]");
  assert.deepEqual(kept.clickable, [0]);
});

test("只挑了部分块时：紧挨着没送进去的块，它起点那一秒的引用不算依据，也不能点；送进去的最后一句照常认", async () => {
  // 每条字幕 1900 字、三条一块；只有第 14 条讲嫁接，检索挑中它所在的块和前一块，后一块超出预算没送。
  const filler = (index: number) => `第${index + 1}条：${"田间管理要点。".repeat(280)}`.slice(0, 1900);
  const cues = Array.from({ length: 30 }, (_, index) => cue(index * 60, index === 13 ? `嫁接先削口。${filler(index)}`.slice(0, 1900) : filler(index), 60));
  const ask = async (answer: string) => {
    const h = studyHarness({ transcripts: { [VIDEO]: cues }, info: { durationSec: 1800 }, qaBudget: OLD_BUDGET, ai: { replies: { qa: JSON.stringify({ answer }) } } });
    const result = await h.ask("嫁接怎么做？").result;
    assert.ok(result.ok && result.value.retrievalMode === "selected", JSON.stringify(result.ok && result.value.retrievalMode));
    assert.match(userMessage(h.fake.calls[0]!.request), /\[14:00\]/);
    assert.doesNotMatch(userMessage(h.fake.calls[0]!.request), /\[15:00\]/, "后一块没送进去");
    return answerOf(result);
  };

  const outside = await ask("后面还讲了别的 【15:00|第16条：】");
  assert.match(outside.answer, /部分字幕.*无法核实/, "第 15 分钟那句模型没看到，不能拿它当依据");
  assert.deepEqual(outside.citations, []);

  const mixed = await ask("这一句来自第十五条 【14:00|第15条：】\n后面还讲了别的 【15:00|第16条：】");
  assert.deepEqual(mixed.citations.map((citation) => citation.startSeconds), [840]);
  assert.match(mixed.citations[0]?.quote ?? "", /^第15条/, "第 14 分钟确实送进去了");
  assert.deepEqual(mixed.clickable, [840], "没送进去的那一秒不能点");
});

test("问答模板不限回答字数，简洁为先；引用和找不到依据如实说的要求还在", () => {
  const markdown = readFileSync(new URL(`../../../../prompts/${QA_PROMPT}`, import.meta.url), "utf8");
  assert.doesNotMatch(markdown, /\d+ 个字以内/);
  assert.match(markdown, /简洁为先/);
  assert.match(markdown, /只写一个时间点/);
  assert.match(markdown, /给到的字幕里没有讲到这一点/);
});

test("问答模板的用户消息按视频信息、字幕、问题排，问题在字幕之后", () => {
  const markdown = readFileSync(new URL(`../../../../prompts/${QA_PROMPT}`, import.meta.url), "utf8");
  const at = QA_USER_SECTIONS.map((heading) => markdown.indexOf(`## ${heading}\n`));
  assert.ok(at.every((index) => index > 0), "三块都在");
  assert.deepEqual([...at].sort((a, b) => a - b), at, "按视频信息、字幕、问题的先后写");
  const sectionAt = (start: number | undefined): string => {
    const from = start ?? 0;
    const next = markdown.indexOf("\n## ", from + 1);
    return markdown.slice(from, next === -1 ? undefined : next);
  };
  const transcript = sectionAt(at[1]);
  const question = sectionAt(at[2]);
  assert.match(transcript, /\{transcriptText\}/);
  assert.doesNotMatch(transcript, /\{question\}/);
  assert.match(question, /\{question\}/);
  assert.doesNotMatch(question, /\{transcriptText\}/);
});

test("发出的问答：字幕单独一块并打缓存标记，问题在最后一块", async () => {
  const h = studyHarness({ ai: { replies: { qa: JSON.stringify({ answer: "结论 【0:00|字幕句子】" }) } } });
  answerOf(await h.ask("竹竿插多深").result);
  const parts = userParts(h.fake.calls[0]!.request);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((part) => part.cache === true), [false, true, false], "只有字幕那块带缓存标记");
  assert.doesNotMatch(parts[0]?.text ?? "", /竹竿插多深/);
  assert.match(parts[1]?.text ?? "", /\[0:0\d\]/, "字幕那块带时间点");
  assert.doesNotMatch(parts[1]?.text ?? "", /竹竿插多深/, "问题不进字幕那块");
  assert.match(parts[2]?.text ?? "", /竹竿插多深/);
});

// ============================================================
// 预算：装得下就整份送，模型装不下时缩小再发一次
// ============================================================

/** 每条字幕约 1000 字、一分钟一条，共 count 条；第 3 条讲嫁接。 */
const bulky = (count: number) =>
  Array.from({ length: count }, (_, index) => cue(index * 60, `${index === 2 ? "嫁接先削口。" : ""}第${index + 1}条：${"田间管理要点。".repeat(150)}`.slice(0, 1000), 60));
const tooLong = (): Error => Object.assign(new Error("This model's maximum context length is 32768 tokens."), { status: 400 });

test("预算放宽到约 6 万字：五万字的字幕整份送进去", async () => {
  const h = studyHarness({ transcripts: { [VIDEO]: bulky(50) }, ai: { replies: { qa: JSON.stringify({ answer: "先削口 【2:00|嫁接先削口】" }) } } });
  const result = await h.ask("嫁接怎么做？").result;
  assert.ok(result.ok && result.value.retrievalMode === "full", JSON.stringify(result.ok && result.value.retrievalMode));
  assert.match(userMessage(h.fake.calls[0]!.request), /第50条/, "最后一条也送进去了");
});

test("模型嫌太长：缩到小预算再发一次，这一次不再自己重发；回答的依据按第二次送的范围算", async () => {
  let sent = 0;
  const h = studyHarness({
    transcripts: { [VIDEO]: bulky(50) },
    qaBudget: { chars: 60_000, fallbackChars: 12_000 },
    ai: {
      replies: {
        qa: async () => {
          sent += 1;
          if (sent === 1) throw tooLong();
          return JSON.stringify({ answer: "先削口 【2:00|嫁接先削口】\n后面讲了收尾 【49:00|第50条：】" });
        },
      },
    },
  });
  const entry = answerOf(await h.ask("嫁接怎么做？").result);
  assert.equal(h.fake.calls.length, 2);
  assert.equal(h.fake.calls[0]?.request.selfRetry, true);
  assert.equal(h.fake.calls[1]?.request.selfRetry, false, "缩小后的那次算在重发次数里，传输层不再自己重发");
  const second = userMessage(h.fake.calls[1]!.request);
  assert.ok(second.length < userMessage(h.fake.calls[0]!.request).length / 2, "第二次送的字幕少得多");
  assert.match(second, /嫁接先削口/);
  assert.deepEqual(entry.citations.map((citation) => citation.startSeconds), [120], "第二次没送的第 49 分钟不算依据");
});

test("缩小以后还是太长：报模型装不下，一共只发两次", async () => {
  const h = studyHarness({ transcripts: { [VIDEO]: bulky(50) }, ai: { replies: { qa: async () => { throw tooLong(); } } } });
  assert.deepEqual(await h.ask("嫁接怎么做？").result, { ok: false, code: "QA_INPUT_TOO_LONG" });
  assert.equal(h.fake.calls.length, 2);
});

test("第一次已经重发过、或者字幕本来就不比小预算多：不再缩小重发，直接报模型装不下", async () => {
  const exhausted = studyHarness({
    transcripts: { [VIDEO]: bulky(50) },
    ai: { replies: { qa: async () => { throw Object.assign(tooLong(), { noAutoRetry: true }); } } },
  });
  assert.deepEqual(await exhausted.ask("嫁接怎么做？").result, { ok: false, code: "QA_INPUT_TOO_LONG" });
  assert.equal(exhausted.fake.calls.length, 1);

  const short = studyHarness({ transcripts: { [VIDEO]: bulky(5) }, ai: { replies: { qa: async () => { throw tooLong(); } } } });
  assert.deepEqual(await short.ask("嫁接怎么做？").result, { ok: false, code: "QA_INPUT_TOO_LONG" });
  assert.equal(short.fake.calls.length, 1, "缩了也一样长，不白发");
});

test("别的 400 不缩小重发，照原样报", async () => {
  const h = studyHarness({
    transcripts: { [VIDEO]: bulky(50) },
    ai: { replies: { qa: async () => { throw Object.assign(new Error("Unsupported parameter"), { status: 400 }); } } },
  });
  const result = await h.ask("嫁接怎么做？").result;
  assert.equal(result.ok, false);
  assert.notEqual(!result.ok && result.code, "QA_INPUT_TOO_LONG");
  assert.equal(h.fake.calls.length, 1);
});

test("缩小预算时重新分块，保住指定时刻的原句，不能把整块超长字幕再发一次", async () => {
  const cues = Array.from({ length: 20 }, (_, i) => cue(i * 60, "普通讲解。".repeat(42) + (i === 18 ? "最后先洗手。" : ""), 60));
  let sent = 0;
  const h = studyHarness({
    transcripts: { [VIDEO]: cues },
    qaBudget: { chars: 6000, fallbackChars: 1200 },
    ai: { replies: { qa: async () => {
      if (++sent === 1) throw tooLong();
      return JSON.stringify({ answer: "先洗手。【18:00|最后先洗手】" });
    } } },
  });
  const entry = answerOf(await h.ask("18:00 要做什么？").result);
  assert.deepEqual(entry.clickable, [1080]);
  assert.equal(sent, 2);
  const retry = userMessage(h.fake.calls[1]!.request);
  assert.ok(retry.length < 1400);
  assert.doesNotMatch(retry, /\[0:00\]/);
});

test("区分按提示拒答、无法核实的引文和缺少回答字段，不显示未经核对的内容", async () => {
  const ask = (reply: object) => studyHarness({ ai: { replies: { qa: JSON.stringify(reply) } } }).ask("说了什么？").result;
  const refusal = answerOf(await ask({ answer: "给到的字幕里没有讲到这一点。还有未经核实的细节。" }));
  assert.match(refusal.answer, /没有找到/);
  assert.doesNotMatch(refusal.answer, /未经核实的细节/);
  for (const answer of ["结论。【0:00|并不存在】", "【0:00|字幕句子】", "独立一行。\n【0:00|字幕句子】"]) {
    const entry = answerOf(await ask({ answer }));
    assert.match(entry.answer, /无法核实/);
    assert.deepEqual(entry.clickable, []);
  }
  assert.equal(codeOf(await ask({ text: "错误字段" })), "QA_PARSE_FAILED");
});

test("英文拒答和英文引用失败分开提示，拒答附带的无依据说法不进入历史", async () => {
  const run = async (answer: string) => {
    const h = studyHarness({ outputLang: "en", ai: { replies: { qa: JSON.stringify({ answer }) } } });
    const result = answerOf(await h.ask("What is covered?").result);
    assert.equal((await h.qaStore.byVideo(VIDEO))[0]?.answer, result.answer);
    assert.doesNotMatch(result.answer, /unsupported claim|\p{Script=Han}/u);
    return result.answer;
  };
  assert.match(await run("The subtitles provided don't cover this. unsupported claim"), /no answer/);
  assert.match(await run("unsupported claim【1:00|missing】"), /verifiable/);
});

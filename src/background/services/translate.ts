// 翻译和整理字幕：侧边栏经端口发起，后台分批请求模型，每批回来就推给页面、并进译文仓储。
// 整理字幕只补标点、改同音错字，本机核对改得太多的段不用，记成原文，照旧显示原文、下次也不再为它花钱。
// 本机已经存着的段直接交回，不再花钱；换了字幕版本时，原文没变的段从同视频、同目标语言的旧版带过来。
// 偶发失败的批次静默补一轮，补轮那一批传输层不再自己重发；全军覆没不补，多半是配置不对。
// 用户点了就在后台做完：关掉侧边栏不停，重开侧边栏能接上进度。点停止、清除本机数据、发起的标签页换了视频或关掉、
// 服务说额度用完或密钥不对时停下，连在途的一起中止。
// 写回前核对清除代数和字幕代数：等模型的工夫清除了全部数据、换过字幕文件，在途的译文照常交给页面、不存，之后的批次不再发。
import { estimateOutputTokens, planTranslationBatches, TRANSLATION_BATCH_MAX_SEGMENTS, type TranslationItem } from "../../core/ai/chunking.ts";
import { parseLooseJson } from "../../core/ai/parse.ts";
import { extractPromptSection, LANG_SECTIONS } from "../../core/ai/prompt.ts";
import { SEGMENT_BATCH } from "../../core/ai/schemas.ts";
import { taskCanceledError, throwIfTaskCanceled } from "../../core/ai/transport/index.ts";
import { alignTranslatedSegments } from "../../core/ai/validate.ts";
import type { ClearGuard } from "../../core/clear-guard.ts";
import { mapWithConcurrency, waitOrStop } from "../../core/concurrency.ts";
import { fail, ok, type Result } from "../../core/errors.ts";
import type { Derived, TextTarget } from "../../core/notes/records.ts";
import { outputLangOf, type OutputLang } from "../../core/output-lang.ts";
import type { FrozenGen, TaskView } from "../../core/tasks.ts";
import { registerTranslation, translationInput, TIDY_FEATURE, TRANSLATE_FEATURE, type CardTranslation, type Job, type TranslateListener, type TranslateStart } from "./translate-input.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { TranslateFailure, TranslateOut } from "../../shared/messages/translate.ts";
import { AI_CONCURRENCY } from "../../shared/settings-schema.ts";
import { pauseReasonOf } from "./auto-generate.ts";
import { errorLabel, type Log } from "../log.ts";
import { progressText } from "../progress-text.ts";
import { failureOf, genInfo, parseFailed, targetOf, tidiedOf, toTranslateFailure, videoOfUrl } from "./translate-parts.ts";

export { targetOf, TIDY_FEATURE, TRANSLATE_FEATURE };
import type { TranslationStore } from "../stores/translations.ts";
import { PAGES_LEFT, type TaskRun, type TaskRunner, type Timers } from "../tasks.ts";
import { isTransientChunkFailure, promptMessages } from "./overview/chunks.ts";
import type { TranscriptService } from "./transcript/index.ts";

// 翻译提示词里「译成什么」的写法。
const TARGET_LANG_NAMES: Readonly<Record<OutputLang, string>> = { zh: "简体中文", "zh-Hant": "繁体中文", en: "英文" };

export const TRANSLATE_PROMPT = "study/translation.md";
export const TIDY_PROMPT = "study/tidy.md";
/** 偶发失败（限流、超时抖动）补一轮之前的等待。太短会撞回同一次限流窗口。 */
export const TRANSLATE_RETRY_DELAY_MS = 1500;
/** 一次请求最多带几段：和分批的条数上限一致，这里再兜一道。 */
const MAX_SEGMENTS_PER_REQUEST = TRANSLATION_BATCH_MAX_SEGMENTS;
/** 一批最多 4000 字，中英互译按两倍估输出，默认 8192 的上限会截断，放到 16384。上限本身不收费，按实际生成计费。 */
const BATCH_OUTPUT_CEILING = 16384;

export type { TranslateListener, TranslateStart } from "./translate-input.ts";

export interface TranslateService {
  /** 翻译这个视频现在的字幕：结果经 listener 推回去，一轮结束才返回。 */
  start(video: VideoKey, options: TranslateStart): Promise<void>;
  /** 页面点了停止：停掉它发起或接上的翻译，在途的请求一起中止。 */
  stop(listenerId: string): void;
  /** 页面断开了：退订，在跑的照常做完。 */
  leave(listenerId: string): void;
  /** 标签页换了地址或关掉（url 为 null）：从这个标签页发起、地址上的视频对不上的停下。没给标签页或地址没变（undefined）时什么都不做。 */
  tabChanged(tabId: number | undefined, url: string | null | undefined): void;
  recheckCards(): Promise<void>;
}

export interface TranslateServiceDeps {
  readonly tasks: Pick<TaskRunner, "register" | "run" | "cancel" | "unsubscribe">;
  readonly transcript: Pick<TranscriptService, "ensure" | "generation">;
  readonly translations: TranslationStore;
  /** 登记任务时取定「翻译」或「整理字幕」这一项的生成配置。 */
  readonly freeze: (feature: typeof TRANSLATE_FEATURE | typeof TIDY_FEATURE, options?: { readonly localOnly?: boolean }) => Promise<FrozenGen>;
  readonly prompt: (file: string) => string;
  /** 现在设置的语言，定翻译方向用。 */
  readonly outputLang: () => Promise<OutputLang>;
  readonly guard: ClearGuard;
  readonly timers: Pick<Timers, "setTimeout" | "clearTimeout">;
  readonly concurrency?: number;
  readonly log: Log;
}

/** 一轮翻译：在跑的任务、听它的页面、已经交出去的译文（后接上的页面先补这些）。 */
interface Session {
  readonly taskId: string;
  readonly listeners: Map<string, TranslateListener>;
  readonly translated: Record<string, string>;
  saveFailed: boolean;
  /** 在做哪个视频的哪一样，后接上的页面按这个认；登记好才有。 */
  started?: { readonly video: VideoKey; readonly target: TextTarget; readonly event: Extract<TranslateOut, { type: "translate.started" }> };
  /** 发起的标签页。 */
  readonly tabIds: Set<number>;
  cardOwner?: CardTranslation;
  /** 同一时刻只允许最初发起的那张卡片，或它断开后同一标签页重新连上的卡片，停止本任务。 */
  controller?: string;
}

/** 停下的原因：发起的标签页换了视频或关掉了。 */
const VIDEO_LEFT = Object.freeze({ code: "VIDEO_CHANGED" });
const canceled = (): TranslateOut => ({ type: "translate.done", state: "canceled", totalBatches: 0, failedBatches: 0 });

/** 一次还在准备的发起：准备期间点了停止就记下。 */
interface Preparing {
  halted: boolean;
  readonly card?: CardTranslation;
  /** 发起的标签页和视频：准备的工夫它换了视频或关掉，就不登记、不发。 */
  readonly tabId?: number | undefined;
  readonly video?: VideoKey;
  left: boolean;
}

interface BatchOutcome {
  /** 没译完的批次：整批失败的，加上补过一轮还漏着段的。 */
  readonly failed: number;
  /** 整批失败、一段都没译成的批次。 */
  readonly rejected: number;
  readonly total: number;
  readonly first?: unknown;
}

export function createTranslateService(deps: TranslateServiceDeps): TranslateService {
  const { log } = deps;
  const concurrency = deps.concurrency ?? AI_CONCURRENCY;
  const sessions = new Map<string, Session>();
  /** 每个页面发起或接上了哪些翻译；断开以后就不在这里。 */
  const joined = new Map<string, Set<string>>();
  /** 还在准备（读字幕、读本机译文、登记）的发起，按页面记：点停止只停这时已经在准备的那几次，之后再点的翻译不受影响。 */
  const preparing = new Map<string, Set<Preparing>>();
  /** 还在准备的发起，不分页面：标签页换了视频或关掉时要在这里也认一遍。 */
  const preparingTabs = new Set<Preparing>();

  function sessionOf(taskId: string): Session {
    let session = sessions.get(taskId);
    if (!session) {
      session = { taskId, listeners: new Map(), translated: {}, saveFailed: false, tabIds: new Set() };
      sessions.set(taskId, session);
    }
    return session;
  }

  function attach(taskId: string, listener: TranslateListener | undefined): Session {
    const session = sessionOf(taskId);
    if (listener) {
      session.listeners.set(listener.id, listener);
      if (listener.card && !session.controller && session.cardOwner?.tabId === listener.card.tabId) session.controller = listener.id;
      joined.get(listener.id)?.add(taskId);
    }
    return session;
  }

  const broadcast = (session: Session, event: TranslateOut): void => {
    for (const listener of session.listeners.values()) listener.post(event);
  };

  async function checkCardBatch(job: Job, session: Session): Promise<void> {
    if (!job.card) return;
    const refused = await job.card.check(true);
    if (refused || !job.current()) {
      deps.tasks.cancel(session.taskId, VIDEO_LEFT);
      throw taskCanceledError();
    }
  }

  // 一批：请求模型、按编号对回原位、存下、推给页面。requests 只在点停止、清除本机数据时中止，页面都走了不中止在途的。
  // 交回这一批里没译成的段（模型漏了、编号对不上、原文抄回来）：译成的照常存下、推给页面，漏的另补。
  async function translateBatch(run: TaskRun, job: Job, session: Session, batch: readonly TranslationItem[], requests: AbortSignal, retryRound: boolean): Promise<TranslationItem[]> {
    throwIfTaskCanceled(run.signal);
    // 等着的工夫换过字幕文件或清除了全部数据：这一版的译文存不下，页面也不再显示它，不为它再花钱。
    if (!job.current()) throw taskCanceledError();
    if (job.card) await checkCardBatch(job, session);
    const tidy = job.target === "tidy";
    const markdown = deps.prompt(tidy ? TIDY_PROMPT : TRANSLATE_PROMPT);
    const segmentsJson = JSON.stringify({ segments: batch.map(({ id, text }) => ({ id, text })) });
    const variables = job.target === "tidy"
      ? { videoTitle: job.title || "未知", segmentsJson }
      : {
          targetLangName: TARGET_LANG_NAMES[job.target],
          langRules: extractPromptSection(markdown, LANG_SECTIONS[job.target]),
          videoTitle: job.title || "未知",
          segmentsJson,
        };
    const { text, sends } = await run.ai.requestAiCompletion({
      // 中英互译字符数会变，按字符估 token 时放宽；整理字幕只多出标点，也留些余量。
      maxTokens: estimateOutputTokens(segmentsJson.length, { ratio: tidy ? 1.5 : 2, floor: 2048, ceiling: BATCH_OUTPUT_CEILING }),
      // 照着原文来，不是创作，温度越低越贴近原意。
      temperature: tidy ? 0.1 : 0.2,
      responseFormat: SEGMENT_BATCH,
      signal: requests,
      // 限流、过载后的自动重发还没发出去：页面都走了也一并撤掉。
      retrySignal: run.signal,
      ...(job.card ? { stillWanted: job.current } : {}),
      selfRetry: !retryRound,
      messages: promptMessages(markdown, variables),
    });
    throwIfTaskCanceled(requests);
    if (job.card) await checkCardBatch(job, session);
    throwIfTaskCanceled(requests);
    let parsed: unknown;
    try {
      parsed = parseLooseJson(text);
    } catch {
      throw parseFailed(sends);
    }
    const translated = tidy ? tidiedOf(parsed, batch, job) : alignTranslatedSegments(parsed, batch, { targetLang: job.target }).translated;
    // 一条都对不上（漏了、编号改了、原文抄回来）不能算成功，不然这一批悄悄缺着；当作读不出来，偶发的补轮再试一次。
    if (!Object.keys(translated).length) throw parseFailed(sends);
    const byHash: Record<string, string> = {};
    for (const [id, value] of Object.entries(translated)) {
      const hash = job.hashes.get(id);
      if (hash) byHash[hash] = value;
    }
    let saveFailed = false;
    if (job.current()) {
      try {
        const derived: Derived = { basis: { source: "transcript", transcript: job.transcript }, gen: genInfo(run.gen) };
        await deps.translations.merge({ transcript: job.transcript, target: job.target, segments: byHash, derived }, { since: job.since, still: job.current });
      } catch (error) {
        // 译文已经付过费：存不下也照样交给页面，只说明重开以后可能要再译一次。
        log.error("译文保存失败", errorLabel(error));
        saveFailed = true;
      }
    }
    if (job.card && (!job.current() || requests.aborted)) throw taskCanceledError();
    Object.assign(session.translated, translated);
    if (saveFailed) session.saveFailed = true;
    broadcast(session, {
      type: "translate.segments",
      taskId: session.taskId,
      fingerprint: job.transcript.fingerprint,
      translated,
      ...(saveFailed ? { saveFailed: true as const } : {}),
    });
    return batch.filter((item) => !Object.hasOwn(translated, item.id));
  }

  async function translateAll(run: TaskRun, job: Job, session: Session, todo: readonly TranscriptSegment[]): Promise<Result<BatchOutcome>> {
    const batches = planTranslationBatches(todo).map((batch) => batch.slice(0, MAX_SEGMENTS_PER_REQUEST));
    const requests = new AbortController();
    const stopRequests = (): void => {
      if (run.signal.reason !== PAGES_LEFT) requests.abort(run.signal.reason);
    };
    if (run.signal.aborted) stopRequests();
    else run.signal.addEventListener("abort", stopRequests, { once: true });
    const say = progressText(outputLangOf(run.gen));
    const label = (done: number, total: number): string => say.translateBatch(done, total);
    run.progress({ done: 0, total: batches.length, phase: "generating", message: label(0, batches.length) });
    // 额度用完、密钥不对：等多久都不会好，后面的批次不再发，在途的一起中止。
    let fatal: unknown;
    const one = async (batch: readonly TranslationItem[], retryRound: boolean): Promise<TranslationItem[]> => {
      if (fatal !== undefined) throw fatal;
      try {
        return await translateBatch(run, job, session, batch, requests.signal, retryRound);
      } catch (error) {
        if (fatal === undefined && pauseReasonOf(error)) {
          fatal = error;
          requests.abort(error);
        }
        throw error;
      }
    };
    const results = await mapWithConcurrency(batches, concurrency, (batch) => one(batch, false), (done, total) =>
      run.progress({ done, total, phase: "generating", message: label(done, total) }),
    );
    const rejected = (): number => results.filter((result) => result.status === "rejected").length;
    // 传输层已经重发过或特意不重发的不补：补了等于同一批多发几次。全军覆没也不补。
    const retry = results.flatMap((result, index) => (result.status === "rejected" && isTransientChunkFailure(result.reason) ? [index] : []));
    // 译成了一部分的批次，漏的那几段另外凑成批次补。
    const gaps = planTranslationBatches(results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])));
    let unfinished = 0;
    if ((retry.length || gaps.length) && rejected() < batches.length && !run.signal.aborted && fatal === undefined) {
      run.progress({ phase: "retrying", message: say.translateRetry });
      await waitOrStop(deps.timers, TRANSLATE_RETRY_DELAY_MS, run.signal);
      const again = await mapWithConcurrency([...retry.map((index) => batches[index] ?? []), ...gaps], concurrency, (batch) => one(batch, true));
      retry.forEach((batchIndex, i) => {
        const result = again[i];
        if (result?.status === "fulfilled") results[batchIndex] = result;
      });
      unfinished = again.filter((result) => result.status === "fulfilled" && result.value.length > 0).length + again.slice(retry.length).filter((result) => result.status === "rejected").length;
    } else {
      unfinished = gaps.length;
    }
    if (run.signal.aborted || !job.current()) return fail("TASK_CANCELED");
    const first = fatal !== undefined ? { status: "rejected" as const, reason: fatal } : results.find((result) => result.status === "rejected");
    const outcome: BatchOutcome = {
      failed: Math.min(batches.length, rejected() + unfinished),
      rejected: rejected(),
      total: batches.length,
      ...(first?.status === "rejected" ? { first: first.reason } : {}),
    };
    return ok(outcome);
  }

  async function runJob(job: Job, session: Session, todo: readonly TranscriptSegment[]): Promise<void> {
    const counted: { outcome?: BatchOutcome; lang?: OutputLang } = {};
    const result = await deps.tasks.run(
      session.taskId,
      async (run) => {
        const lang = outputLangOf(run.gen);
        const settled = await translateAll(run, job, session, todo);
        if (!settled.ok) return settled;
        counted.outcome = settled.value;
        counted.lang = lang;
        // 一批都没成：任务按失败收尾。译成了一部分的不算，页面按没译完的批数提示再点一次补齐。
        const { rejected, total, first } = settled.value;
        // 额度用完、密钥不对时按失败收尾，原因说清；只是部分批次没成的，页面按没成的批数提示再点一次补齐。
        if (first !== undefined && pauseReasonOf(first)) return { ok: false as const, ...failureOf(first, lang) };
        return rejected > 0 && rejected === total ? { ok: false as const, ...failureOf(first, lang) } : settled;
      },
      { autoFinish: true },
    );
    const { outcome, lang } = counted;
    const canceled = !result.ok && result.code === "TASK_CANCELED";
    const failure = canceled || result.ok ? undefined : outcome?.first !== undefined && lang ? failureOf(outcome.first, lang) : toTranslateFailure(result);
    broadcast(session, {
      type: "translate.done",
      taskId: session.taskId,
      state: canceled ? "canceled" : result.ok ? "completed" : "failed",
      totalBatches: outcome?.total ?? 0,
      failedBatches: outcome?.failed ?? 0,
      ...(failure ? { failure } : {}),
      ...(session.saveFailed ? { saveFailed: true as const } : {}),
    });
    sessions.delete(session.taskId);
    for (const tasks of joined.values()) tasks.delete(session.taskId);
  }

  async function start(video: VideoKey, options: TranslateStart, mine: Preparing, prepared: () => void): Promise<void> {
    const { listener, storedOnly, tabId } = options;
    const card = listener?.card;
    // 页面已经断开的不再推：断开的端口收不到，也省得把后来的消息记到别的页面头上。
    const post = (event: TranslateOut): void => {
      if (!listener || !joined.has(listener.id)) return;
      if (card && event.type === "translate.started") {
        listener.post({ ...event, canStop: sessions.get(event.task.id)?.controller === listener.id });
      } else listener.post(event);
    };
    const refuse = (failure: TranslateFailure, task?: TaskView): void =>
      post({ type: "translate.refused", failure, ...(task ? { task } : {}) });
    if (listener && !joined.has(listener.id)) joined.set(listener.id, new Set());
    const input = await translationInput(deps, video, options);
    if (!input.ok) return refuse(toTranslateFailure(input));
    const { job, known, todo } = input.value;
    const { transcript } = job;
    const finishRead = (): void => post({
      type: "translate.done", state: "completed", totalBatches: 0, failedBatches: 0,
      ...(card ? { fingerprint: transcript.fingerprint, target: job.target, pending: todo.length } : {}),
    });
    if (card && (mine.halted || mine.left)) return post(canceled());
    if (card && !job.current()) return refuse({ code: "VIDEO_CHANGED" });
    if (Object.keys(known).length) post({ type: "translate.segments", fingerprint: transcript.fingerprint, translated: known, stored: true });
    if (storedOnly) {
      // 同一份正在后台跑（比如关掉侧边栏以前点的）：接上它，之后的批次照常推过来。
      const running = [...sessions.values()].find(
        (item) => item.started?.video === video && item.started.target === job.target && item.started.event.transcript.fingerprint === transcript.fingerprint,
      );
      if (!running?.started) return finishRead();
      attach(running.taskId, listener);
      post({ ...running.started.event, joined: true });
      if (Object.keys(running.translated).length) post({ type: "translate.segments", taskId: running.taskId, fingerprint: transcript.fingerprint, translated: { ...running.translated } });
      return;
    }
    if (!todo.length) return finishRead();
    const registered = await registerTranslation(deps, input.value, options, () => mine.left || mine.halted);
    if ("error" in registered) return registered.error === "TASK_CANCELED" ? post(canceled()) : refuse({ code: registered.error });
    if ("refused" in registered) {
      if (mine.halted || mine.left || !job.current()) return post(canceled());
      return refuse({ code: card ? "CARD_RATE_LIMITED" : "TASK_ALREADY_RUNNING" });
    }
    if ("conflict" in registered) return refuse({ code: "TASK_ALREADY_RUNNING" }, registered.conflict);
    const { task } = registered;
    // 登记的工夫页面已经关了：照常做完，只是不再推给它。
    const departed = listener !== undefined && !joined.has(listener.id);
    const session = attach(task.id, departed ? undefined : listener);
    // 观察者没有取消别人的权限。卡片与侧边栏互相接上时，只按最初发起的标签页跟踪离开。
    if (!registered.joined && card) {
      session.cardOwner = card;
      if (!departed) session.controller = listener?.id;
    }
    if (tabId !== undefined && (!registered.joined || (!card && !session.cardOwner))) session.tabIds.add(tabId);
    if (registered.joined && (card || session.cardOwner) && (mine.halted || mine.left)) {
      if (listener) {
        session.listeners.delete(listener.id);
        if (session.controller === listener.id) session.controller = undefined;
        joined.get(listener.id)?.delete(task.id);
        // 一轮卡片只用一个端口。侧边栏可用同一端口看其他任务，离开端口时再统一取消订阅。
        if (card) deps.tasks.unsubscribe(listener.id);
      }
      return post(canceled());
    }
    // 登记的工夫点了停止：和登记好以后点停止一样，停掉这个任务。
    // 点过停止就停，页面后来关了也一样。
    if (mine.halted) deps.tasks.cancel(task.id);
    else if (mine.left) deps.tasks.cancel(task.id, VIDEO_LEFT);
    prepared();
    const startedEvent = { type: "translate.started" as const, task, joined: registered.joined, transcript, target: job.target, pending: todo.length };
    if (!registered.joined) session.started = { video, target: job.target, event: startedEvent };
    post(startedEvent);
    if (registered.joined) {
      if (Object.keys(session.translated).length) {
        post({ type: "translate.segments", taskId: task.id, fingerprint: transcript.fingerprint, translated: { ...session.translated } });
      }
      return;
    }
    await runJob(job, session, todo);
  }

  return {
    async start(video, options) {
      const id = options.listener?.id;
      const mine: Preparing = { halted: false, card: options.listener?.card, tabId: options.tabId, video, left: false };
      if (id !== undefined) preparing.set(id, (preparing.get(id) ?? new Set()).add(mine));
      preparingTabs.add(mine);
      // 准备阶段一结束（登记好、或者没登记就结束了）就不再算在准备里，之后的停止按任务来。
      const prepared = (): void => {
        preparingTabs.delete(mine);
        if (id === undefined) return;
        const pending = preparing.get(id);
        pending?.delete(mine);
        if (pending && !pending.size) preparing.delete(id);
      };
      try {
        await start(video, options, mine, prepared);
      } catch (error) {
        log.error("翻译失败", errorLabel(error));
        options.listener?.post({ type: "translate.refused", failure: { code: "BACKGROUND_FAILED" } });
      } finally {
        prepared();
      }
    },
    stop(listenerId) {
      for (const pending of preparing.get(listenerId) ?? []) pending.halted = true;
      for (const taskId of joined.get(listenerId) ?? []) {
        const session = sessions.get(taskId);
        const listener = session?.listeners.get(listenerId);
        if (!listener || !session) continue;
        if (listener.card && session.controller !== listenerId) {
          session.listeners.delete(listenerId);
          joined.get(listenerId)?.delete(taskId);
          listener.post(canceled());
        } else deps.tasks.cancel(taskId);
      }
    },
    leave(listenerId) {
      // 尚未登记的卡片操作随端口离开而失效；已经开始的任务仍以发起标签页为准。
      for (const pending of preparing.get(listenerId) ?? []) if (pending.card) pending.halted = true;
      joined.delete(listenerId);
      for (const session of sessions.values()) {
        session.listeners.delete(listenerId);
        if (session.controller === listenerId) session.controller = undefined;
      }
      deps.tasks.unsubscribe(listenerId);
    },
    tabChanged(tabId, url) {
      if (tabId === undefined || url === undefined) return;
      const video = videoOfUrl(url);
      for (const pending of preparingTabs) {
        if (pending.tabId !== tabId || pending.video === video) continue;
        pending.left = true;
        pending.card?.invalidate("VIDEO_CHANGED");
      }
      for (const session of sessions.values()) {
        if (session.started?.video === video) continue;
        for (const listener of session.listeners.values()) {
          if (listener.card?.tabId === tabId) listener.card.invalidate("VIDEO_CHANGED");
        }
        if (session.tabIds.has(tabId)) {
          session.cardOwner?.invalidate("VIDEO_CHANGED");
          deps.tasks.cancel(session.taskId, VIDEO_LEFT);
        }
      }
    },
    async recheckCards() {
      await Promise.all([...sessions.values()].map(async (session) => {
        if (session.cardOwner && await session.cardOwner.check(true, "refresh") && sessions.get(session.taskId) === session) {
          deps.tasks.cancel(session.taskId, VIDEO_LEFT);
        }
      }));
    },
  };
}


// 批次服务：稍后再看速览和本窗口全部生成都在后台跑，页面经端口连着；本窗口全部生成的部分在 window.ts。
// 速览同一时间只跑一步，别的页面发来同一步就接上，发来别的一步就回正在跑。
// 第一步按 OFFICIAL_INTERVAL_MS 逐个读，被限流、连着要登录、这条读取路线读不了就整批停下；第二步与概览共用并发上限。
// 订阅的页面都断开了、或者用户点了停止：不再开始新的条目，正在读的读完，已经发给模型的照常回来、存下，钱已经花了。
import type { ClearEpoch, ClearGuard } from "../../../core/clear-guard.ts";
import { waitOrStop } from "../../../core/concurrency.ts";
import type { ErrorCode } from "../../../core/errors.ts";
import { OFFICIAL_INTERVAL_MS, officialTodo, runOfficialBatch, runVerdictBatch, verdictTodo, type Outcome, type SleepFn } from "../../../core/triage/batch.ts";
import { hasVerdict, type TriageVerdict } from "../../../core/triage/groups.ts";
import { sameListedVideo, type TriageItem } from "../../../core/triage/state.ts";
import type { VideoKey } from "../../../core/video-ref.ts";
import type { KeepAlive } from "../../../platform/keepalive.ts";
import { isQuotaError } from "../../../platform/storage.ts";
import type { WindowTab } from "../../../platform/tabs.ts";
import type { BatchIn, BatchOut, TriageSnapshot, TriageStart, TriageStep, TriageStop, WindowIn } from "../../../shared/messages/batch.ts";
import type { SiteRules } from "../../../sites/types.ts";
import { AI_CONCURRENCY } from "../../../shared/settings-schema.ts";
import type { AiWiring } from "../../ai.ts";
import { errorLabel, type Log } from "../../log.ts";
import type { OverviewStore } from "../../stores/overviews.ts";
import type { TriageStore } from "../../stores/triage.ts";
import type { TaskRunner, Timers } from "../../tasks.ts";
import type { OverviewService } from "../overview/index.ts";
import type { VerdictService } from "../overview/verdict.ts";
import type { SiteAccess } from "../transcript/read.ts";
import type { TranscriptService } from "../transcript/index.ts";
import type { PageTranscript } from "../page-transcript.ts";
import { fetchOfficial, readList, verdictMaterial, verdictView, writeVerdict, type ItemOutcome, type VerdictRound, type WatchLaterDeps } from "./watch-later.ts";
import { createWindowBatch, type WindowBatch } from "./window.ts";

/** 一项读取最多撑着后台多久：两次平台请求各有自己的超时，这里再留足余量。 */
const ITEM_KEEPALIVE_MS = 2 * 60_000;

/** 收这一步消息的一方：经端口连着的页面。 */
export interface BatchListener {
  readonly id: string;
  readonly post: (event: BatchOut) => void;
}

export interface BatchService {
  stopAll(): void;
  /** 端口上来的一条消息：开始一步要等这一步结束才返回。 */
  handle(message: BatchIn, listener: BatchListener): Promise<void>;
  /** 页面断开了：退订；订阅的页面都走了，正在跑的那一步不再开始新的条目。 */
  leave(listenerId: string): void;
  /** 速览页要显示的：列表、官方总结、已经写好的结论和正在跑的那一步。 */
  state(): Promise<TriageSnapshot>;
  /** 速览或本窗口全部生成还有没跑完的：条目之间的间隔里也算。 */
  busy(): boolean;
}

export interface BatchServiceDeps {
  readonly triage: TriageStore;
  readonly sites: SiteAccess;
  readonly rules: readonly SiteRules[];
  /** 本窗口全部生成清点用：这个窗口里地址匹配得上视频页的标签页。 */
  readonly windowTabs: (windowId: number) => Promise<readonly WindowTab[]>;
  readonly transcript: Pick<TranscriptService, "get" | "ensure">;
  /** 经页面读字幕的站怎么读；构建里没有代开文字稿面板时是 null，这些站标成要逐个打开。 */
  readonly pageTranscript?: PageTranscript | null;
  readonly overviews: Pick<OverviewStore, "find">;
  readonly overview: Pick<OverviewService, "generate" | "retryFailed">;
  readonly tasks: Pick<TaskRunner, "register" | "cancel" | "unsubscribe" | "list">;
  readonly verdict: Pick<VerdictService, "fromOfficial">;
  readonly ai: Pick<AiWiring, "configCheck" | "freeze">;
  readonly guard: ClearGuard;
  readonly keepAlive: KeepAlive;
  readonly timers: Pick<Timers, "now" | "setTimeout" | "clearTimeout">;
  /** 第二步同时写几个；默认和模型请求的并发上限一样。 */
  readonly concurrency?: number;
  readonly newId: () => string;
  readonly log: Log;
}

/** 在跑的一步。 */
interface Run {
  readonly id: string;
  readonly step: TriageStep;
  readonly listeners: Map<string, BatchListener>;
  /** 用户停止、页面都走了：不再开始新的条目。 */
  readonly halt: AbortController;
  readonly since: ClearEpoch | undefined;
  /** 第二步在跑的写结论任务。 */
  readonly taskIds: Set<string>;
  total: number;
  skipped: number;
  done: number;
  /** 列表在途中不在了。 */
  gone: boolean;
  /** 中途加入的页面可能漏掉读快照到订阅之间的进度。 */
  joined: boolean;
}

const isWindowIn = (message: BatchIn): message is WindowIn => message.type.startsWith("window.");

const unexpected = (error: unknown): ErrorCode => (isQuotaError(error) ? "STORAGE_FULL" : "BACKGROUND_FAILED");

// 清单可能在另一个页面变过。逐条核对视频键，每个键只能用一次。
function withinConfirmation(todo: readonly TriageItem[], videos: readonly VideoKey[]): boolean {
  const confirmed = new Set(videos);
  return todo.every((item) => confirmed.delete(item.videoKey));
}

export function createBatchService(deps: BatchServiceDeps): BatchService {
  const { guard, timers, log } = deps;
  const concurrency = deps.concurrency ?? AI_CONCURRENCY;
  const source: WatchLaterDeps = { triage: deps.triage, sites: deps.sites, transcript: deps.transcript, tasks: deps.tasks, verdict: deps.verdict, guard, now: timers.now };
  let current: Run | null = null;

  // 两项之间的间隔按注入的计时器等，用户停止时马上结束。
  const sleep: SleepFn = (ms, signal) => waitOrStop(timers, ms, signal);

  const windows: WindowBatch = createWindowBatch({
    rules: deps.rules,
    windowTabs: deps.windowTabs,
    overviews: deps.overviews,
    transcript: deps.transcript,
    pageTranscript: deps.pageTranscript ?? null,
    overview: deps.overview,
    tasks: deps.tasks,
    ai: deps.ai,
    guard,
    keepAlive: deps.keepAlive,
    sleep,
    now: timers.now,
    log,
  });

  function handleWindow(message: WindowIn, listener: BatchListener): Promise<void> {
    switch (message.type) {
      case "window.count":
        return windows.count(message.windowId, listener);
      case "window.start":
        return windows.start(message.windowId, listener);
      case "window.stop":
        windows.stop(message.windowId);
        return Promise.resolve();
      case "window.retry":
        return windows.retry(message.windowId, message.video, listener);
      case "window.watch":
        windows.watch(message.windowId, listener);
        return Promise.resolve();
      case "window.dismiss":
        windows.dismiss(message.windowId, listener);
        return Promise.resolve();
    }
  }

  function emit(run: Run, event: BatchOut): void {
    for (const listener of run.listeners.values()) {
      try {
        listener.post(event);
      } catch (error) {
        log.warn("速览的消息没送到页面", errorLabel(error));
      }
    }
  }

  async function verdictsOf(items: readonly TriageItem[]): Promise<Record<string, TriageVerdict>> {
    const verdicts: Record<string, TriageVerdict> = {};
    await Promise.all(
      items.map(async ({ videoKey }) => {
        const verdict = (await deps.overviews.find(videoKey))?.analysis.verdict;
        const view = verdict && verdictView(verdict);
        if (hasVerdict(view)) verdicts[videoKey] = view;
      }),
    );
    return verdicts;
  }

  async function state(): Promise<TriageSnapshot> {
    const triage = await deps.triage.read();
    return { list: triage.list, official: triage.official, verdicts: await verdictsOf(triage.list?.items ?? []), running: current?.step ?? null };
  }

  function stopOf(run: Run, stop: TriageStop | null): { readonly stop?: TriageStop } {
    if (stop) return { stop };
    return run.halt.signal.aborted && !run.gone ? { stop: "stopped" } : {};
  }

  async function runList(run: Run): Promise<void> {
    const read = await deps.keepAlive.during(ITEM_KEEPALIVE_MS, () => readList(source, run.since));
    if (!read.ok) return emit(run, { type: "triage.done", step: "list", done: 0, total: 1, failure: { code: read.code } });
    emit(run, { type: "triage.done", step: "list", done: 1, total: 1, state: await state(), dropped: read.value.dropped });
  }

  function itemEvent(run: Run, step: "official" | "verdict", item: TriageItem, outcome: Outcome<ItemOutcome>, done: number): void {
    run.done = done;
    if ("error" in outcome) {
      log.error("速览处理一个视频失败", errorLabel(outcome.error));
      return emit(run, { type: "triage.item", step, video: item.videoKey, done, failure: { code: unexpected(outcome.error) } });
    }
    if (outcome.listGone) {
      run.gone = true;
      run.halt.abort();
      return;
    }
    const { official, display, verdict, unavailable, failure } = outcome;
    emit(run, {
      type: "triage.item",
      step,
      video: item.videoKey,
      done,
      ...(official ? { official } : {}),
      ...(display ? { display } : {}),
      ...(verdict ? { verdict } : {}),
      ...(unavailable ? { unavailable } : {}),
      ...(failure ? { failure: { code: failure.code, ...(failure.said ? { said: failure.said } : {}) } } : {}),
    });
  }

  function refuse(run: Run, code: ErrorCode): void {
    emit(run, { type: "triage.refused", step: run.step, failure: { code } });
  }

  async function runOfficial(run: Run, videos: readonly VideoKey[]): Promise<void> {
    const { list, official } = await deps.triage.read();
    if (!list) return refuse(run, "TRIAGE_LIST_CLEARED");
    const todo = officialTodo(list.items, official);
    if (!withinConfirmation(todo, videos)) return refuse(run, "TRIAGE_LIST_CHANGED");
    Object.assign(run, { total: todo.length, skipped: list.items.length - todo.length });
    emit(run, { type: "triage.started", step: "official", total: run.total, skipped: run.skipped, joined: false });
    const result = await runOfficialBatch({
      items: todo,
      step: ({ item }) => deps.keepAlive.during(ITEM_KEEPALIVE_MS, () => fetchOfficial(source, item, run.since)),
      signal: run.halt.signal,
      intervalMs: OFFICIAL_INTERVAL_MS,
      sleep,
      now: timers.now,
      onResult: (item, outcome, done) => itemEvent(run, "official", item, outcome, done),
    });
    const final = run.joined || run.gone ? await state() : null;
    const cleared = guard.clearedSince(run.since, "cache") || (run.gone && !final?.list);
    emit(run, {
      type: "triage.done", step: "official", done: result.done, total: result.total, ...stopOf(run, run.gone && !cleared ? "stopped" : result.stop),
      ...(cleared ? { failure: { code: "TRIAGE_LIST_CLEARED" } } : final ? { state: { ...final, running: null } } : {}),
    });
  }

  async function runVerdicts(run: Run, videos: readonly VideoKey[]): Promise<void> {
    const { list, official } = await deps.triage.read();
    if (!list) return refuse(run, "TRIAGE_LIST_CLEARED");
    const todo = verdictTodo(list.items, official, await verdictsOf(list.items));
    if (!withinConfirmation(todo, videos)) return refuse(run, "TRIAGE_LIST_CHANGED");
    if (todo.length > 0 && !(await deps.ai.configCheck()).ready) return refuse(run, "NO_AI_CONFIG");
    const round: VerdictRound = { id: run.id, gen: await deps.ai.freeze("verdict"), since: run.since, taskIds: run.taskIds, signal: run.halt.signal };
    // 等模型配置时，用户可能已在别处刷新列表。视频键相同也可能换了正文或总结，开始前再核一次。
    const latest = await deps.triage.read();
    if (!latest.list || guard.clearedSince(run.since, "cache")) return refuse(run, "TRIAGE_LIST_CLEARED");
    const currentItems = new Map(latest.list.items.map((item) => [item.videoKey, item]));
    if (todo.some((item) => {
      const now = currentItems.get(item.videoKey);
      return !now || now.available === false || !sameListedVideo(item, now) || official[item.videoKey]?.fingerprint !== latest.official[item.videoKey]?.fingerprint ||
        official[item.videoKey]?.skipTranscriptCache !== latest.official[item.videoKey]?.skipTranscriptCache;
    })) return refuse(run, "TRIAGE_LIST_CHANGED");
    Object.assign(run, { total: todo.length, skipped: list.items.length - todo.length });
    emit(run, { type: "triage.started", step: "verdict", total: run.total, skipped: run.skipped, joined: false });
    const material = verdictMaterial(source, official);
    const elsewhere: TriageItem[] = [];
    const result = await runVerdictBatch({
      items: todo,
      step: (request) => writeVerdict(source, request, round, material),
      concurrency,
      signal: run.halt.signal,
      onResult(item, outcome, done) {
        if (!("error" in outcome) && outcome.elsewhere) elsewhere.push(item);
        itemEvent(run, "verdict", item, outcome, done);
      },
    });
    // 别处同时在写的：这一轮结束时读一次，写好了就摆出来；没读到的再点开始会接着写。
    const written = await verdictsOf(elsewhere);
    for (const item of elsewhere) {
      const verdict = written[item.videoKey];
      if (verdict) emit(run, { type: "triage.item", step: "verdict", video: item.videoKey, done: run.done, verdict });
    }
    emit(run, { type: "triage.done", step: "verdict", done: result.done, total: result.total, ...stopOf(run, run.gone ? "stopped" : null) });
  }

  function join(run: Run, step: TriageStep, listener: BatchListener): void {
    if (run.step !== step || run.halt.signal.aborted) {
      listener.post({ type: "triage.refused", step, failure: { code: "BATCH_RUNNING" } });
      return;
    }
    run.joined = true;
    run.listeners.set(listener.id, listener);
    listener.post({ type: "triage.started", step, total: run.total, skipped: run.skipped, joined: true });
  }

  async function start(message: TriageStart, listener: BatchListener): Promise<void> {
    const { step } = message;
    if (current) return join(current, step, listener);
    const run: Run = {
      id: `batch-${deps.newId()}`,
      step,
      listeners: new Map([[listener.id, listener]]),
      halt: new AbortController(),
      since: guard.epoch(),
      taskIds: new Set(),
      total: 0,
      skipped: 0,
      done: 0,
      gone: false,
      joined: false,
    };
    current = run;
    try {
      if (step === "list") await runList(run);
      else if (step === "official") await runOfficial(run, message.videos);
      else await runVerdicts(run, message.videos);
    } catch (error) {
      log.error("速览这一步没做完", errorLabel(error));
      emit(run, { type: "triage.done", step, done: run.done, total: run.total, failure: { code: unexpected(error) } });
    } finally {
      if (current === run) current = null;
    }
  }

  // 停下这一步：不再开始新的条目；写结论还在排队的撤掉，已经发出去的照常回来。
  function halt(run: Run, pagesLeft: boolean): void {
    run.halt.abort();
    if (pagesLeft) deps.tasks.unsubscribe(run.id);
    else for (const taskId of [...run.taskIds]) deps.tasks.cancel(taskId);
  }

  return {
    stopAll() {
      if (current) halt(current,false);
      windows.stopAll();
    },
    busy: () => current !== null || windows.busy(),
    handle(message, listener) {
      if (isWindowIn(message)) return handleWindow(message, listener);
      if (message.type === "triage.stop") {
        if (current?.listeners.has(listener.id)) halt(current, false);
        return Promise.resolve();
      }
      if (message.type === "triage.watch") {
        if (current) join(current, message.step, listener);
        else listener.post({ type: "triage.idle" });
        return Promise.resolve();
      }
      return start(message, listener);
    },
    leave(listenerId) {
      windows.leave(listenerId);
      const run = current;
      if (!run?.listeners.delete(listenerId) || run.listeners.size > 0) return;
      halt(run, true);
    },
    state,
  };
}

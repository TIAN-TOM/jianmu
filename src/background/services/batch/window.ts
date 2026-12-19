// 本窗口全部生成，分两段。确认前只在本机清点，跟着页面走：只看标签页的地址和标题、本机已有的概览和任务表，不向平台读，
// 清点结果记在发起清点的端口上，端口断开就忘掉。确认后不跟页面走：后台逐个读字幕（两项之间有间隔，被限流、连着要登录、
// 读取路线读不了就整批停下），读到了就登记一个概览任务交给概览服务，模型请求和单个概览排同一道并发闸门；
// 关掉侧边栏照常做完，重开时按窗口接上；清除本机数据以后整批停下。同一个视频同一分 P 只算一次。这一批只记在内存里。
// 经页面读字幕的站（YouTube）经视频所在的标签页读：让视频页替用户点开文字稿面板，读完关上；页面还没准备好时等几次。
// 构建里没有代开文字稿面板时，这些站只列出来、标成要逐个打开。
import { hasAnalysisContent } from "../../../core/ai/verdict.ts";
import type { ClearEpoch, ClearGuard } from "../../../core/clear-guard.ts";
import type { ErrorCode, Result } from "../../../core/errors.ts";
import { OFFICIAL_INTERVAL_MS, runPaced, type BatchStop, type PacedOutcome, type SleepFn } from "../../../core/triage/batch.ts";
import { parseVideoKey, videoKey, type Platform, type VideoKey, type VideoRef } from "../../../core/video-ref.ts";
import type { KeepAlive } from "../../../platform/keepalive.ts";
import type { WindowTab } from "../../../platform/tabs.ts";
import type { WindowCountItem, WindowEntryStatus, WindowEntryView, WindowOut, WindowRunView } from "../../../shared/messages/batch.ts";
import type { OverviewResultView } from "../../../shared/messages/overview.ts";
import { captionsInPage, watchRefOf } from "../../../sites/rules.ts";
import type { SiteRules } from "../../../sites/types.ts";
import type { AiWiring } from "../../ai.ts";
import { errorLabel, type Log } from "../../log.ts";
import type { OverviewStore } from "../../stores/overviews.ts";
import type { TaskRunner } from "../../tasks.ts";
import type { OverviewService } from "../overview/index.ts";
import type { TranscriptService } from "../transcript/index.ts";
import { PAGE_WAIT_MS } from "../auto-generate.ts";
import type { PageTranscript } from "../page-transcript.ts";

/** 读一个视频的字幕最多撑着后台多久：平台请求各有自己的超时，这里再留足余量。 */
const READ_KEEPALIVE_MS = 2 * 60_000;
/** 经页面读的站页面还没准备好时最多问几次，每次隔 PAGE_WAIT_MS。 */
const PAGE_TRIES = 3;

export interface WindowListener {
  readonly id: string;
  readonly post: (event: WindowOut) => void;
}

export interface WindowBatchDeps {
  readonly rules: readonly SiteRules[];
  /** 这个窗口里地址匹配得上视频页的标签页。 */
  readonly windowTabs: (windowId: number) => Promise<readonly WindowTab[]>;
  readonly overviews: Pick<OverviewStore, "find">;
  readonly transcript: Pick<TranscriptService, "ensure" | "get">;
  readonly pageTranscript: PageTranscript | null;
  readonly overview: Pick<OverviewService, "generate" | "retryFailed">;
  readonly tasks: Pick<TaskRunner, "register" | "cancel" | "list">;
  readonly ai: Pick<AiWiring, "configCheck" | "freeze">;
  readonly guard: ClearGuard;
  readonly keepAlive: KeepAlive;
  readonly sleep: SleepFn;
  readonly now: () => number;
  readonly log: Log;
}

export interface WindowBatch {
  count(windowId: number, listener: WindowListener): Promise<void>;
  start(windowId: number, listener: WindowListener): Promise<void>;
  stop(windowId: number): void;
  stopAll(): void;
  retry(windowId: number, video: VideoKey, listener: WindowListener): Promise<void>;
  watch(windowId: number, listener: WindowListener): void;
  dismiss(windowId: number, listener: WindowListener): void;
  /** 端口断开：忘掉它的清点、退订各窗口的推送。已经确认的这一批照常做完。 */
  leave(listenerId: string): void;
  /** 有没有哪个窗口的一批还有没做完的条目。 */
  busy(): boolean;
}

interface Entry {
  readonly video: VideoKey;
  readonly title: string;
  status: WindowEntryStatus;
  taskId?: string | undefined;
  failure?: ErrorCode | undefined;
  partial?: boolean | undefined;
  /** 全部停止时记下：还在读字幕、没登记任务的这一条，读完也不再生成。 */
  stopRequested?: boolean | undefined;
}

interface Run {
  readonly windowId: number;
  readonly entries: Map<VideoKey, Entry>;
  readonly listeners: Map<string, WindowListener>;
  readonly halt: AbortController;
  /** 单条重来时各自读字幕用的停止信号：这一批先前停过也不受影响，全部停止时一起停。 */
  readonly retries: Set<AbortController>;
  /** 确认时记下的清除代数：之后清除了本机数据，这一批就停下。 */
  readonly since: ClearEpoch | undefined;
  stopping: boolean;
  stop?: BatchStop | undefined;
  /** 逐个读的那一圈还在走。 */
  pacing: boolean;
}

const SETTLED: ReadonlySet<WindowEntryStatus> = new Set<WindowEntryStatus>(["completed", "failed", "canceled", "skipped"]);
const RETRYABLE: ReadonlySet<WindowEntryStatus> = new Set<WindowEntryStatus>(["failed", "canceled"]);

/** 标签页的标题带着站名后缀，清单里只留视频名。 */
export function titleOfTab(title: string, fallback: string): string {
  const trimmed = title.replace(/[_-]哔哩哔哩.*$/u, "").replace(/\s+-\s+YouTube$/u, "").replace(/^\(\d+\)\s+/u, "").trim();
  return trimmed || fallback;
}


export function createWindowBatch(deps: WindowBatchDeps): WindowBatch {
  const { log } = deps;
  const { rules } = deps;
  let session = 0;
  const runs = new Map<number, Run>();
  /** 每个端口最近一次清点的结果，按窗口记。 */
  const counted = new Map<string, Map<number, readonly WindowCountItem[]>>();

  function videoOf(url: string): VideoKey | null {
    const ref = watchRefOf(url, rules);
    if (!ref) return null;
    try {
      return videoKey(ref);
    } catch {
      return null;
    }
  }

  const cleared = (since: ClearEpoch | undefined): boolean => deps.guard.clearedSince(since, "cache");
  /** 要经页面读字幕的站：按注入的地址规则问，没登记的站也算。 */
  const inPage = (platform: Platform): boolean => captionsInPage(platform, rules);

  /**
   * 读一项的字幕。经页面读的站找到视频所在的标签页去读，页面还没准备好时隔一会儿再问，问够了报暂时读不了；
   * signal 停了就不再读页面，报已经停下（再读一次会又替用户点开文字稿面板）。标签页已经关了的，本机有字幕就用本机的。
   */
  async function readEntry(run: Run, ref: VideoRef, video: VideoKey, signal: AbortSignal): Promise<Result<unknown>> {
    const page = deps.pageTranscript;
    if (!inPage(ref.platform) || !page) return deps.transcript.ensure(ref);
    const tab = (await deps.windowTabs(run.windowId)).find((item) => videoOf(item.url) === video);
    if (!tab) {
      const local = await deps.transcript.get(ref, { mode: "local" });
      return local.ok ? local : { ok: false, code: "VIDEO_CHANGED" };
    }
    for (let tries = 1; ; tries += 1) {
      // 等页面的时候点了停止，sleep 会提前返回：每次读之前都看一眼。
      if (signal.aborted) return { ok: false, code: "TASK_CANCELED" };
      const reply = await page.read(ref, tab.tabId);
      if (!("later" in reply)) return reply;
      if (tries >= PAGE_TRIES) return { ok: false, code: "UNAVAILABLE" };
      await deps.sleep(PAGE_WAIT_MS, signal);
    }
  }

  const cancelEntry = (run: Run, entry: Entry): PacedOutcome => {
    entry.status = "canceled";
    entry.taskId = undefined;
    publish(run);
    return { requested: false };
  };

  const busy = (run: Run): boolean => run.pacing || [...run.entries.values()].some((entry) => !SETTLED.has(entry.status));

  function view(run: Run): WindowRunView {
    const entries = [...run.entries.values()].map(
      ({ video, title, status, taskId, failure, partial }): WindowEntryView => ({
        video,
        title,
        status,
        ...(taskId && status === "running" ? { taskId } : {}),
        ...(failure && status === "failed" ? { failure: { code: failure } } : {}),
        ...(partial && status === "completed" ? { partial: true } : {}),
      }),
    );
    return { entries, stopping: run.stopping && busy(run), ...(run.stop ? { stop: run.stop } : {}) };
  }

  function post(listener: WindowListener, event: WindowOut): void {
    try {
      listener.post(event);
    } catch (error) {
      log.warn("本窗口全部生成的消息没送到页面", errorLabel(error));
    }
  }

  function publish(run: Run): void {
    const event: WindowOut = { type: "window.state", windowId: run.windowId, run: view(run) };
    for (const listener of run.listeners.values()) post(listener, event);
  }

  const refuse = (listener: WindowListener, windowId: number, code: ErrorCode): void => post(listener, { type: "window.refused", windowId, failure: { code } });

  function settle(run: Run, entry: Entry, result: Result<OverviewResultView>): void {
    entry.taskId = undefined;
    entry.failure = undefined;
    entry.partial = undefined;
    if (result.ok) {
      entry.status = result.value.canceled ? "canceled" : "completed";
      if (!result.value.canceled && result.value.failedChunks > 0) entry.partial = true;
    } else if (result.code === "TASK_CANCELED") {
      entry.status = "canceled";
    } else {
      entry.status = "failed";
      entry.failure = result.code;
    }
    publish(run);
  }

  /**
   * 登记一个概览任务、交给概览服务。任务不跟页面走：关掉侧边栏照常做完。同一个视频别处用同样的设置在生成就接上它，
   * 用别的设置在生成就跳过。生成在后台继续，这里不等它做完。
   */
  async function launch(run: Run, entry: Entry, mode: "generate" | "retry", since: ClearEpoch | undefined): Promise<void> {
    // 等取定配置、等登记的工夫点了停止或者清除了本机数据：不再开始。
    const dropped = (): boolean => entry.stopRequested === true || cleared(since);
    const gen = await deps.ai.freeze("analysis");
    const stages = [await deps.ai.freeze("verdict")];
    if (dropped()) return void cancelEntry(run, entry);
    const registered = await deps.tasks.register({ kind: "overview", origin: "batch", video: entry.video, gen, stages, followsPage: false }, {});
    if (!("task" in registered)) {
      entry.status = "skipped";
      publish(run);
      return;
    }
    if (dropped()) {
      // 新起的任务撤掉；接上的是别处的任务，留给它自己。
      if (!registered.joined) deps.tasks.cancel(registered.task.id);
      return void cancelEntry(run, entry);
    }
    const taskId = registered.task.id;
    entry.taskId = taskId;
    entry.status = "running";
    publish(run);
    const work = mode === "retry" ? deps.overview.retryFailed(taskId, entry.video) : deps.overview.generate(taskId, entry.video, { fresh: false });
    void work.then(
      (result) => settle(run, entry, result),
      (error: unknown) => {
        log.error("本窗口全部生成里一个视频没做完", errorLabel(error));
        settle(run, entry, { ok: false, code: "BACKGROUND_FAILED" });
      },
    );
  }

  /** 逐个读字幕的一项：读到了才登记任务。读不成的码交给停止规则。 */
  async function step(run: Run, entry: Entry): Promise<PacedOutcome> {
    const ref = parseVideoKey(entry.video);
    // 清除了本机数据：整批停下，之前开始的这一批不再登记新的任务。
    if (cleared(run.since)) run.halt.abort();
    if (!ref || entry.stopRequested || run.halt.signal.aborted) return cancelEntry(run, entry);
    entry.status = "running";
    publish(run);
    const snapshot = await deps.keepAlive.during(READ_KEEPALIVE_MS, () => readEntry(run, ref, entry.video, run.halt.signal));
    if (!snapshot.ok && snapshot.code === "TASK_CANCELED") return { ...cancelEntry(run, entry), requested: true };
    if (!snapshot.ok) {
      entry.status = "failed";
      entry.failure = snapshot.code;
      publish(run);
      // 取字幕服务交回的失败不带影响范围：格式不对时按整体读不了算，整批停下。经页面读的只算这一项读不成。
      return { requested: true, failure: { code: snapshot.code, ...(inPage(ref.platform) ? { reach: "item" as const } : {}) } };
    }
    if (cleared(run.since)) run.halt.abort();
    if (entry.stopRequested || cleared(run.since)) return { ...cancelEntry(run, entry), requested: true };
    await launch(run, entry, "generate", run.since);
    return { requested: true };
  }

  async function pace(run: Run): Promise<void> {
    run.pacing = true;
    try {
      const result = await runPaced([...run.entries.values()], (entry) => step(run, entry), {
        signal: run.halt.signal,
        intervalMs: OFFICIAL_INTERVAL_MS,
        sleep: deps.sleep,
        now: deps.now,
        onResult(entry, outcome) {
          if (!("error" in outcome)) return;
          log.error("本窗口全部生成读字幕失败", errorLabel(outcome.error));
          entry.status = "failed";
          entry.failure = "BACKGROUND_FAILED";
        },
      });
      if (result.stop) run.stop = result.stop;
    } finally {
      run.pacing = false;
      // 停下了（用户停止或整批停下）：没轮到的都算停掉，列在下面可以单独重来。
      for (const entry of run.entries.values()) if (entry.status === "pending") entry.status = "canceled";
      publish(run);
    }
  }

  return {
    busy: () => [...runs.values()].some((run) => [...run.entries.values()].some((entry) => entry.status === "pending" || entry.status === "running")),
    async count(windowId, listener) {
      const mine = counted.get(listener.id) ?? new Map<number, readonly WindowCountItem[]>();
      counted.set(listener.id, mine);
      const tabs = await deps.windowTabs(windowId);
      const seen = new Map<VideoKey, WindowTab>();
      for (const tab of tabs) {
        const video = videoOf(tab.url);
        if (video && !seen.has(video)) seen.set(video, tab);
      }
      const running = new Set(deps.tasks.list().filter((task) => task.kind === "overview" && task.state === "running").map((task) => task.video));
      const items: WindowCountItem[] = [];
      for (const [video, tab] of seen) {
        // 只用官方总结写过结论的不算有概览：章节和金句都还没有。
        const existing = hasAnalysisContent((await deps.overviews.find(video))?.analysis);
        const platform = parseVideoKey(video)?.platform;
        const state = existing ? "existing" : running.has(video) ? "running" : platform && inPage(platform) && !deps.pageTranscript ? "open-each" : "to-generate";
        items.push({ video, title: titleOfTab(tab.title, parseVideoKey(video)?.videoId ?? video), state });
      }
      // 清点期间页面走了：不记，也不回。
      if (counted.get(listener.id) !== mine) return;
      mine.set(windowId, items);
      post(listener, { type: "window.counted", windowId, items });
    },

    async start(windowId, listener) {
      const current = runs.get(windowId);
      if (current && busy(current)) return refuse(listener, windowId, "BATCH_RUNNING");
      const items = counted.get(listener.id)?.get(windowId)?.filter((item) => item.state === "to-generate") ?? [];
      if (items.length === 0) return refuse(listener, windowId, "BATCH_NOT_COUNTED");
      const expected = session;
      if (!(await deps.ai.configCheck()).ready || session !== expected) return refuse(listener, windowId, "NO_AI_CONFIG");
      // 等配置检查的工夫别的页面已经开了一批。
      const again = runs.get(windowId);
      if (again && busy(again)) return refuse(listener, windowId, "BATCH_RUNNING");
      counted.get(listener.id)?.delete(windowId);
      const run: Run = {
        windowId,
        entries: new Map(items.map((item) => [item.video, { video: item.video, title: item.title, status: "pending" as const }])),
        listeners: new Map([...(again?.listeners ?? []), [listener.id, listener]]),
        halt: new AbortController(),
        retries: new Set(),
        since: deps.guard.epoch(),
        stopping: false,
        pacing: false,
      };
      runs.set(windowId, run);
      publish(run);
      await pace(run);
    },

    stopAll() {
      session++;
      counted.clear();
      for (const id of runs.keys()) this.stop(id);
    },
    stop(windowId) {
      const run = runs.get(windowId);
      if (!run || !busy(run)) return;
      run.stopping = true;
      run.halt.abort();
      for (const halt of run.retries) halt.abort();
      for (const entry of run.entries.values()) {
        if (entry.status !== "running") continue;
        entry.stopRequested = true;
        if (entry.taskId) deps.tasks.cancel(entry.taskId);
      }
      publish(run);
    },

    async retry(windowId, video, listener) {
      const run = runs.get(windowId);
      const entry = run?.entries.get(video);
      if (!run || !entry || !RETRYABLE.has(entry.status)) return;
      const expected = session;
      if (!(await deps.ai.configCheck()).ready || session !== expected) return refuse(listener, windowId, "NO_AI_CONFIG");
      if (!RETRYABLE.has(entry.status)) return;
      const since = deps.guard.epoch();
      run.stopping = false;
      entry.stopRequested = undefined;
      entry.failure = undefined;
      entry.status = "running";
      publish(run);
      // 经页面读的站先经它所在的标签页读到字幕（本机有就不碰页面），概览服务自己读不了页面。这一批先前停过也照样读。
      const ref = parseVideoKey(video);
      if (ref && inPage(ref.platform) && deps.pageTranscript) {
        const halt = new AbortController();
        run.retries.add(halt);
        const read = await deps.keepAlive.during(READ_KEEPALIVE_MS, () => readEntry(run, ref, video, halt.signal)).finally(() => run.retries.delete(halt));
        if (!read.ok && read.code === "TASK_CANCELED") return void cancelEntry(run, entry);
        if (!read.ok) {
          entry.status = "failed";
          entry.failure = read.code;
          publish(run);
          return;
        }
      }
      // 停掉时存下了一部分的，只补没做完的块；别的从头生成，读字幕交给概览服务自己做。
      const stored = await deps.overviews.find(video);
      const gaps = hasAnalysisContent(stored?.analysis) && (stored?.analysisFailures?.length ?? 0) > 0;
      await launch(run, entry, gaps ? "retry" : "generate", since);
    },

    watch(windowId, listener) {
      const run = runs.get(windowId);
      if (run) run.listeners.set(listener.id, listener);
      post(listener, { type: "window.state", windowId, run: run ? view(run) : null });
    },

    dismiss(windowId, listener) {
      const run = runs.get(windowId);
      if (run && !busy(run)) runs.delete(windowId);
      counted.get(listener.id)?.delete(windowId);
      const current = runs.get(windowId);
      post(listener, { type: "window.state", windowId, run: current ? view(current) : null });
    },

    leave(listenerId) {
      counted.delete(listenerId);
      for (const run of runs.values()) run.listeners.delete(listenerId);
    },
  };
}

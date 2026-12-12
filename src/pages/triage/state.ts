// 粗筛页的状态和动作。三步都经长连接 batch 交给后台做：读列表、逐个取官方总结、写一句话结论；后台做完一个推一个。
// 页面开着连接就开着，关掉页面连接断开，后台撤掉还在排队的。开始前就地确认，写清数量、跳过规则和费用。
// 这一页刚读完列表时直接摆出第一步的确认（第一步不花额度）；重新打开页面、本机已有列表时不自动弹。
import { computed, signal, type ReadonlySignal } from "@preact/signals";
import { describe, errorCopy, type Failure } from "../../core/errors.ts";
import { hasOfficialContent, OFFICIAL_INTERVAL_MS, officialTodo, verdictTodo } from "../../core/triage/batch.ts";
import { exportFileName, toMarkdown } from "../../core/triage/export.ts";
import { hasVerdict, type GroupKey } from "../../core/triage/groups.ts";
import type { TriageItem } from "../../core/triage/state.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { PortEvent } from "../../shared/messages.ts";
import type { BatchFailure, TriageOut, TriageSnapshot, TriageStart, TriageStep } from "../../shared/messages/batch.ts";
import type { OptionsSection } from "../../shared/messages/core.ts";
import { AI_CONCURRENCY } from "../../shared/settings-schema.ts";
import type { PageApi, PagePort } from "../shared/api.ts";
import type { UiLang } from "../shared/ui-lang.ts";
import { listSummary, officialCounts, stopText } from "./status.ts";
import { canOrder, createTriageOrder } from "./order.ts";
import { triageTextOf } from "./text.ts";

export type Tone = "ok" | "warn" | "error";

export interface Status {
  readonly text: string;
  readonly tone?: Tone;
  /** 要去设置页 AI 服务那一节处理：状态行后面跟一个「打开设置」。 */
  readonly settings?: true;
}

/** 第二步为什么没有可写的：第一步还没取完、取完了却都没有官方总结、或者都已经写过了。 */
export type VerdictIdle = "no-official" | "none-available" | "all-written";

/** 第二步这会儿有没有可写的；没有时说为什么。 */
function idleReason(list: readonly TriageItem[], official: TriageSnapshot["official"], verdicts: TriageSnapshot["verdicts"]): VerdictIdle | null {
  if (verdictTodo(list, official, verdicts).length) return null;
  if (list.some((item) => hasOfficialContent(official[item.videoKey]))) return "all-written";
  return officialTodo(list, official).length ? "no-official" : "none-available";
}

/** 第二步没有可写的视频时说的那句。 */
export function idleText(idle: VerdictIdle, lang: UiLang): string {
  const t = triageTextOf(lang);
  return idle === "all-written" ? t.allWritten : idle === "none-available" ? t.noneAvailable : t.noneToWrite;
}

/** 要用户点确认的那一步：说明几行，确认后开始。 */
export interface Pending {
  readonly step: "official" | "verdict";
  readonly videos: readonly VideoKey[];
  readonly lines: readonly string[];
}

export type Filter = GroupKey | "all";

export interface TriageDeps {
  readonly api: Pick<PageApi, "send" | "connect">;
  /** 视频页的地址，按站点规则拼。 */
  readonly videoUrl: (item: TriageItem) => string;
  /** 视频地址的前缀，导出 Markdown 用：按列表里的一个视频算。 */
  readonly videoBase: (videoKey: string) => string;
  readonly download: (filename: string, text: string) => void;
  readonly now?: () => number;
  /** 界面语言：状态行和确认的几行按写出来那一刻的语言写，导出的清单和文件名也按它。 */
  readonly lang: () => UiLang;
}

export interface TriageState {
  /** 还没问到是 null。 */
  readonly snapshot: ReadonlySignal<TriageSnapshot | null>;
  readonly loadFailure: ReadonlySignal<Failure | null>;
  /** 后台正在跑的一步：这一页发起的，或者别的页面发起、这一页接上的。 */
  readonly running: ReadonlySignal<TriageStep | null>;
  readonly stopping: ReadonlySignal<boolean>;
  readonly pending: ReadonlySignal<Pending | null>;
  readonly listStatus: ReadonlySignal<Status | null>;
  readonly officialStatus: ReadonlySignal<Status | null>;
  readonly verdictStatus: ReadonlySignal<Status | null>;
  /** 这一次打开页面里写结论失败的原因，连同模型服务自己说的话，只显示，不存。 */
  readonly errors: ReadonlySignal<Readonly<Record<string, ItemError>>>;
  readonly filter: ReadonlySignal<Filter>;
  readonly order: ReturnType<typeof createTriageOrder>;
  readonly items: ReadonlySignal<readonly TriageItem[]>;
  /** 第二步这会儿没有可写结论的视频时说为什么，有可写的或正在写时是 null。 */
  readonly verdictIdle: ReadonlySignal<VerdictIdle | null>;
  readonly videoUrl: (item: TriageItem) => string;
  load(): Promise<void>;
  readList(): void;
  askOfficial(): void;
  askVerdicts(): Promise<void>;
  confirm(): void;
  cancel(): void;
  stop(): void;
  setFilter(filter: Filter): void;
  exportMarkdown(): void;
  /** 打开设置页，带节名时滚到那一节；打不开时是 false。 */
  openSettings(section?: OptionsSection): Promise<boolean>;
  /** 设置页清除了本机数据：列表和官方总结都没了。 */
  cleared(): void;
  dispose(): void;
}

const EMPTY: TriageSnapshot = { list: null, official: {}, verdicts: {}, running: null };

/** 一个视频写结论失败的说明；said 是模型服务自己说的话。 */
export interface ItemError {
  readonly text: string;
  readonly said?: string;
}

export function createTriageState(deps: TriageDeps): TriageState {
  const { api } = deps;
  const now = deps.now ?? Date.now;
  const lang = (): UiLang => deps.lang();
  const t = () => triageTextOf(lang());
  const failureText = (failure: BatchFailure): string => describe(failure.code, undefined, lang());
  const snapshot = signal<TriageSnapshot | null>(null);
  const loadFailure = signal<Failure | null>(null);
  const running = signal<TriageStep | null>(null);
  const stopping = signal(false);
  const pending = signal<Pending | null>(null);
  const listStatus = signal<Status | null>(null);
  const officialStatus = signal<Status | null>(null);
  const verdictStatus = signal<Status | null>(null);
  const errors = signal<Readonly<Record<string, ItemError>>>({});
  const filter = signal<Filter>("all");
  const items = computed(() => snapshot.value?.list?.items ?? []);
  const verdictIdle = computed<VerdictIdle | null>(() => {
    if (running.value === "verdict") return null;
    const { official, verdicts } = snapshot.value ?? EMPTY;
    return idleReason(items.value, official, verdicts);
  });
  let port: PagePort<"batch"> | null = null;
  // 清除、离开、重读列表或开始新任务后，旧快照和旧确认都失效。
  let revision = 0;
  let question = 0;
  /** 正在读的列表是这一页发起的：读完直接摆出第一步的确认。 */
  let listedHere = false;
  /** 这一轮写结论里写好、失败的个数。 */
  let tally = { written: 0, failed: 0 };
  /** 正在跑的那一步一共几个。 */
  let runningTotal = 0;

  const current = (): TriageSnapshot => snapshot.peek() ?? EMPTY;
  const order = createTriageOrder(api, () => current().list);
  const statusOf = (step: TriageStep) => (step === "list" ? listStatus : step === "official" ? officialStatus : verdictStatus);

  function apply(next: TriageSnapshot): void {
    if (next.list?.fetchedAt !== current().list?.fetchedAt || !canOrder(next.list?.items ?? [], next.verdicts)) order.reset();
    snapshot.value = next;
    running.value = next.running;
  }

  async function load(notice?: { readonly step: TriageStep; readonly failure: BatchFailure }): Promise<void> {
    const asked = ++revision;
    const reply = await api.send("triage.state", {});
    if (asked !== revision) return;
    if (!reply.ok) {
      loadFailure.value = reply;
      return;
    }
    loadFailure.value = null;
    pending.value = null;
    apply(reply.value);
    if (reply.value.list) {
      listStatus.value = { text: `${listSummary(reply.value, lang())}${t().readAgain}` };
      officialStatus.value = { text: officialCounts(reply.value.list.items, reply.value.official, lang()) };
    } else {
      listStatus.value = null;
      officialStatus.value = null;
      verdictStatus.value = null;
    }
    if (notice && !reply.value.running) {
      statusOf(reply.value.list ? notice.step : "list").value = { text: failureText(notice.failure), tone: "warn" };
    }
    // 快照到达时任务可能已经结束。只订阅，不能替用户重开一次读取或付费请求。
    const step = reply.value.running;
    if (step && !ensurePort().post({ type: "triage.watch", step })) {
      running.value = null;
      statusOf(step).value = { text: t().noBackground, tone: "error" };
    }
  }

  function onItem(event: Extract<TriageOut, { type: "triage.item" }>): void {
    const shown = current();
    const official = event.official ? { ...shown.official, [event.video]: event.official } : shown.official;
    const verdicts = event.verdict ? { ...shown.verdicts, [event.video]: event.verdict } : shown.verdicts;
    const list =
      event.unavailable && shown.list
        ? { ...shown.list, items: shown.list.items.map((item) => (item.videoKey === event.video ? { ...item, available: false } : item)) }
        : shown.list;
    snapshot.value = { ...shown, list, official, verdicts };
    if (event.unavailable && !canOrder(list?.items ?? [], verdicts)) order.reset();
    if (event.step === "verdict") {
      if (event.verdict) tally = { ...tally, written: tally.written + 1 };
      else if (event.failure && event.failure.code !== "TASK_CANCELED" && event.failure.code !== "TASK_ALREADY_RUNNING") {
        tally = { ...tally, failed: tally.failed + 1 };
        const text = t().verdictFailed(errorCopy(event.failure.code, undefined, lang()).cause);
        errors.value = { ...errors.peek(), [event.video]: event.failure.said ? { text, said: event.failure.said } : { text } };
      }
    }
    if (!stopping.peek()) statusOf(event.step).value = { text: t().progress(event.step === "official" ? t().fetching : t().writing, event.done, runningTotal) };
  }

  function onDone(event: Extract<TriageOut, { type: "triage.done" }>): void {
    running.value = null;
    stopping.value = false;
    const status = statusOf(event.step);
    if (event.step === "list") {
      const askNext = listedHere;
      listedHere = false;
      if (event.failure) {
        status.value = { text: failureText(event.failure), tone: "error" };
        return;
      }
      if (event.state) apply({ ...event.state, running: null });
      errors.value = {};
      filter.value = "all";
      const dropped = event.dropped ? t().dropped(event.dropped) : "";
      status.value = { text: `${listSummary(current(), lang())}${dropped}`.trimEnd() };
      officialStatus.value = { text: officialCounts(items.peek(), current().official, lang()) };
      // 第一步不花额度，读完就把它的确认摆出来，数量照样先给用户看。
      if (askNext) askOfficial();
      return;
    }
    if (event.failure) {
      status.value = { text: failureText(event.failure), tone: "error" };
      if (event.failure.code === "TRIAGE_LIST_CLEARED") void load({ step: event.step, failure: event.failure });
      return;
    }
    if (event.step === "official") {
      if (event.state) apply({ ...event.state, running: null });
      const counts = officialCounts(items.peek(), current().official, lang());
      const stopped = stopText(event.stop, event.done, event.total, t().stopped.officialAgain, lang());
      status.value = stopped ? { text: `${stopped}${counts}`, tone: event.stop === "stopped" ? undefined : "warn" } : { text: t().officialDone(counts) };
      return;
    }
    const written = t().written(tally.written, tally.failed);
    status.value =
      event.stop === "stopped"
        ? { text: t().verdictStopped(written) }
        : { text: t().verdictDone(written), ...(tally.failed ? { tone: "warn" as const } : {}) };
    // 别处同时写好的、停止时还在路上后来写好的，都从本机重新读一次。
    void load();
  }

  function onEvent(event: PortEvent<"batch">): void {
    switch (event.type) {
      case "triage.idle": {
        const step = running.peek();
        if (step) statusOf(step).value = null;
        running.value = null;
        stopping.value = false;
        void load();
        return;
      }
      case "triage.started": {
        running.value = event.step;
        runningTotal = event.total;
        if (event.step !== "list") {
          const verb = event.step === "official" ? t().fetching : t().writing;
          statusOf(event.step).value = { text: event.joined ? t().joined(verb) : t().progress(verb, 0, event.total) };
        }
        return;
      }
      case "triage.item":
        return onItem(event);
      case "triage.done":
        return onDone(event);
      case "triage.refused":
        if (event.step === "list") listedHere = false;
        if (running.peek() === event.step) {
          running.value = null;
          stopping.value = false;
        }
        statusOf(event.step).value = { text: failureText(event.failure), tone: "error" };
        if (event.failure.code === "TRIAGE_LIST_CHANGED" || event.failure.code === "TRIAGE_LIST_CLEARED") void load(event);
        return;
      case "port.error":
        statusOf(running.peek() ?? "list").value = { text: describe(event.code, undefined, lang()), tone: "error" };
        return;
      default:
        // 本窗口全部生成的消息不归这一页。
        return;
    }
  }

  function ensurePort(): PagePort<"batch"> {
    if (port?.isOpen()) return port;
    port = api.connect("batch", {
      onEvent,
      onClose(code) {
        port = null;
        listedHere = false;
        const step = running.peek();
        if (step) statusOf(step).value = { text: t().stepStopped(describe(code, undefined, lang())), tone: "error" };
        running.value = null;
        stopping.value = false;
      },
    });
    return port;
  }

  function start(request: TriageStart): void {
    if (running.peek()) return;
    const { step } = request;
    ++revision;
    pending.value = null;
    loadFailure.value = null;
    running.value = step;
    if (step === "verdict") tally = { written: 0, failed: 0 };
    if (step === "list") {
      order.reset();
      listStatus.value = { text: t().listReading };
      listedHere = true;
    }
    const sent = ensurePort().post(request);
    if (!sent) {
      listedHere = false;
      running.value = null;
      statusOf(step).value = { text: t().noBackground, tone: "error" };
    }
  }

  function askOfficial(): void {
    if (running.peek()) return;
    ++question;
    const list = items.peek();
    const todo = officialTodo(list, current().official);
    if (!todo.length) {
      officialStatus.value = { text: t().nothingToFetch(officialCounts(list, current().official, lang())) };
      return;
    }
    const skipped = list.length - todo.length;
    const minutes = Math.max(1, Math.ceil((todo.length * OFFICIAL_INTERVAL_MS) / 60_000));
    const ask = t().askOfficial;
    pending.value = { step: "official", videos: todo.map((item) => item.videoKey), lines: [ask.request(todo.length, skipped), ask.cost(minutes), ask.stop] };
  }

  async function askVerdicts(): Promise<void> {
    if (running.peek()) return;
    const check = ++question;
    const list = items.peek();
    const shown = current();
    const { official, verdicts } = shown;
    const todo = verdictTodo(list, official, verdicts);
    const idle = idleReason(list, official, verdicts);
    if (idle) {
      verdictStatus.value = { text: idleText(idle, lang()) };
      return;
    }
    const asked = revision;
    const config = await api.send("config.check", {});
    if (check !== question || asked !== revision || shown !== current() || running.peek()) return;
    if (!config.ok || !config.value.ready) {
      verdictStatus.value = config.ok ? { text: t().notConfigured, tone: "error", settings: true } : { text: describe(config.code, config.detail, lang()), tone: "error" };
      return;
    }
    // 设置好以后回来再点：上次「还没设置好」的那句和「打开设置」不再留在确认旁边。
    verdictStatus.value = null;
    const withVerdict = list.filter((item) => hasVerdict(verdicts[item.videoKey])).length;
    const withoutOfficial = list.filter((item) => !hasVerdict(verdicts[item.videoKey]) && !hasOfficialContent(official[item.videoKey])).length;
    const ask = t().askVerdict;
    pending.value = {
      step: "verdict",
      videos: todo.map((item) => item.videoKey),
      lines: [
        ask.count(todo.length),
        ask.cost(AI_CONCURRENCY),
        ...(withVerdict ? [ask.skipWritten(withVerdict)] : []),
        ...(withoutOfficial ? [ask.skipNoOfficial(withoutOfficial)] : []),
      ],
    };
  }

  function reset(cleared: boolean): void {
    ++revision;
    order.reset();
    port?.close();
    port = null;
    listedHere = false;
    snapshot.value = cleared ? EMPTY : null;
    loadFailure.value = null;
    running.value = null;
    stopping.value = false;
    pending.value = null;
    errors.value = {};
    filter.value = "all";
    officialStatus.value = null;
    verdictStatus.value = null;
    listStatus.value = cleared ? { text: t().cleared } : null;
  }

  return {
    snapshot,
    loadFailure,
    running,
    stopping,
    pending,
    listStatus,
    officialStatus,
    verdictStatus,
    errors,
    filter,
    order,
    items,
    verdictIdle,
    videoUrl: deps.videoUrl,
    load,
    readList: () => start({ type: "triage.start", step: "list" }),
    askOfficial,
    askVerdicts,
    confirm() {
      const ask = pending.peek();
      pending.value = null;
      if (ask) start({ type: "triage.start", step: ask.step, videos: ask.videos });
    },
    cancel() {
      ++question;
      pending.value = null;
    },
    stop() {
      if (!running.peek() || stopping.peek() || !port?.isOpen()) return;
      stopping.value = true;
      port.post({ type: "triage.stop" });
      const step = running.peek();
      if (step === "verdict") verdictStatus.value = { text: t().verdictStopping };
      if (step === "official") officialStatus.value = { text: t().officialStopping };
    },
    setFilter(next) {
      filter.value = next;
    },
    exportMarkdown() {
      const { list, official, verdicts } = current();
      if (!list?.items.length) return;
      const at = now();
      const first = list.items[0];
      const text = toMarkdown({ items: list.items, official, verdicts, exportedAt: at }, first ? deps.videoBase(first.videoKey) : "", lang());
      deps.download(exportFileName(at, lang()), text);
    },
    async openSettings(section) {
      const reply = await api.send("options.open", section ? { section } : {});
      return reply.ok;
    },
    cleared: () => reset(true),
    dispose: () => reset(false),
  };
}

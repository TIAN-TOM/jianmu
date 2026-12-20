// 切换显示方式只看本机。确认时重新开一个端口，绑定用户看到的字幕、目标和段数。
// 不复用侧边栏「切到译文就开始」的行为，也不把尚未完成的读取排成付费任务。
import { signal } from "@preact/signals";
import type { ErrorCode } from "../../core/errors.ts";
import type { TextTarget } from "../../core/notes/records.ts";
import { isOutputLang } from "../../core/output-lang.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { TranscriptMode } from "../../shared/messages/transcript.ts";
import type { TranslateOut } from "../../shared/messages/translate.ts";
import type { PageApi, PagePort } from "../shared/api.ts";

export type SubtitleDisplay = TranscriptMode | "tidy";
export type Operation = "translate" | "tidy";
export type Lines = Readonly<Record<string, string>>;
export type Quote = {
  readonly fingerprint: string;
  readonly target: TextTarget;
  readonly pending: number;
  readonly retained?: readonly string[];
};
type Status = "idle" | "checking" | "ready" | "starting" | "running" | "stopping" | "stopped" | "failed" | "finished";
interface Progress {
  readonly phase: Status;
  readonly target?: TextTarget;
  readonly total: number;
  readonly done: number;
  readonly observing: boolean;
  readonly saveFailed: boolean;
  readonly error?: ErrorCode;
}
const blank = (): Progress => ({ phase: "idle", total: 0, done: 0, observing: false, saveFailed: false });
const working = (s: Progress) => s.phase === "starting" || s.phase === "running" || s.phase === "stopping";
const purposeOf = (mode: SubtitleDisplay): Operation | null => mode === "original" ? null : mode === "tidy" ? "tidy" : "translate";
const matches = (op: Operation, target: unknown): target is TextTarget => op === "tidy" ? target === "tidy" : isOutputLang(target);
const countOf = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

function createSession(api: Pick<PageApi, "connect">, video: VideoKey, kind: Operation) {
  const progress = signal<Progress>(blank());
  const lines = signal<Lines>({});
  const quote = signal<Quote | null>(null);
  let port: PagePort<"translate"> | undefined;
  let revision = 0;
  // 仅在本张卡片、本版字幕的内存里保留未能写盘的批次。换语言时各用各的副本。
  const unsaved = new Map<TextTarget, Lines>();

  function restore(target: TextTarget, stored: Lines) {
    const kept = { ...unsaved.get(target) };
    for (const id of Object.keys(stored)) delete kept[id];
    const retained = Object.keys(kept);
    if (retained.length) unsaved.set(target, kept);
    else unsaved.delete(target);
    lines.value = { ...kept, ...stored };
    return retained;
  }

  function keep(target: TextTarget, part: Lines) {
    unsaved.set(target, { ...unsaved.get(target), ...part });
  }

  function disconnect() {
    revision++;
    port?.close();
    port = undefined;
    quote.value = null;
  }

  function fail(code: ErrorCode) {
    disconnect();
    progress.value = { ...progress.peek(), phase: "failed", error: code };
  }

  function open(fingerprint: string, confirmed?: Quote, at?: number) {
    if (port || !fingerprint || working(progress.peek())) return;
    const ticket = ++revision;
    const received = new Set<string>();
    let stored: Lines = {};
    const fresh: Record<string, string> = {};
    let started = false;
    // 本机批次先暂存，等到确认目标语言后再一起显示，不能拼接两个语言的缓存。
    quote.value = null;
    const saveFailed = progress.peek().saveFailed;
    progress.value = confirmed
      ? { ...blank(), phase: "starting", total: confirmed.pending, target: confirmed.target, saveFailed }
      : { ...blank(), phase: "checking", saveFailed };
    const consume = (event: TranslateOut | { readonly type: "port.error"; readonly code: ErrorCode }) => {
      if (ticket !== revision) return;
      const state = progress.peek();
      switch (event.type) {
        case "port.error": return fail(event.code);
        case "translate.refused": return fail(event.failure.code);
        case "translate.segments": {
          if (event.fingerprint !== fingerprint) return fail("VIDEO_CHANGED");
          if (event.stored && !started) {
            stored = { ...stored, ...event.translated };
            return;
          }
          if (!started) return fail("BACKGROUND_FAILED");
          lines.value = { ...lines.peek(), ...event.translated };
          if (!event.stored) {
            for (const id of Object.keys(event.translated)) received.add(id);
            Object.assign(fresh, event.translated);
            if (event.saveFailed && state.target) keep(state.target, event.translated);
          }
          progress.value = { ...state, done: Math.min(received.size, state.total), saveFailed: state.saveFailed || !!event.saveFailed };
          return;
        }
        case "translate.started": {
          if (event.transcript.video !== video || event.transcript.fingerprint !== fingerprint) return fail("VIDEO_CHANGED");
          if (started || !matches(kind, event.target) || !countOf(event.pending) || (!confirmed && !event.joined)) return fail("BACKGROUND_FAILED");
          if (confirmed && (event.target !== confirmed.target || (!event.joined && event.pending > confirmed.pending))) return fail("SETTINGS_STALE");
          const observing = !(event.canStop ?? !event.joined);
          started = true;
          const retained = restore(event.target, stored);
          progress.value = {
            ...blank(), target: event.target, total: event.pending, observing, saveFailed: retained.length > 0,
            phase: state.phase === "stopping" && !observing ? "stopping" : "running",
          };
          return;
        }
        case "translate.done": {
          if (event.fingerprint !== undefined && event.fingerprint !== fingerprint) return fail("VIDEO_CHANGED");
          const { target, pending } = event;
          disconnect();
          if (event.state === "completed" && !confirmed && !started) {
            if (event.fingerprint !== fingerprint || !matches(kind, target) || !countOf(pending)) return fail("BACKGROUND_FAILED");
            const retained = restore(target, stored);
            const missing = Math.max(0, pending - retained.length);
            progress.value = { ...blank(), target, saveFailed: retained.length > 0, total: missing, phase: missing ? "ready" : "finished" };
            if (missing) quote.value = { target, fingerprint, pending: missing, ...(retained.length ? { retained } : {}) };
            return;
          }
          if (!started && event.state === "completed" && confirmed) restore(confirmed.target, stored);
          // 接上的任务可能只在收尾时报告存储失败，先保护整轮新结果，重读后移除已落盘的部分。
          if (event.saveFailed && state.target) keep(state.target, fresh);
          const failed = event.state === "failed" || event.failedBatches > 0 || !!event.failure;
          progress.value = {
            ...state, saveFailed: !!event.saveFailed || (state.target ? unsaved.has(state.target) : state.saveFailed),
            phase: event.state === "canceled" ? "stopped" : failed ? "failed" : "finished",
            ...(event.failure ? { error: event.failure.code } : {}),
          };
          return;
        }
      }
    };
    port = api.connect("translate", {
      onEvent: consume,
      onClose: (code) => { if (ticket === revision) fail(code); },
    });
    const sent = port.post({
      type: "translate.start", video, fingerprint, ...(kind === "tidy" ? { purpose: "tidy" } : {}),
      ...(confirmed
        ? { ...confirmed, ...(at !== undefined && at > 0 ? { fromSec: Math.floor(at) } : {}) }
        : { storedOnly: true }),
    });
    if (!sent && ticket === revision) fail("BACKGROUND_UNREACHABLE");
  }

  return {
    kind, progress, lines, quote, open,
    stop() {
      const s = progress.peek();
      if (!working(s) || s.observing || s.phase === "stopping" || !port) return;
      progress.value = { ...s, phase: "stopping" };
      if (!port.post({ type: "translate.stop" })) fail("BACKGROUND_DROPPED");
    },
    reset() {
      disconnect();
      progress.value = blank();
      unsaved.clear();
      lines.value = {};
    },
  };
}

export function createCardLanguages(api: Pick<PageApi, "connect">, video: VideoKey) {
  const mode = signal<SubtitleDisplay>("original");
  const translate = createSession(api, video, "translate");
  const tidy = createSession(api, video, "tidy");
  const armed = signal<Quote | null>(null);
  let fingerprint: string | null = null;
  let until = 0;
  let notBefore = 0;
  const active = () => {
    const kind = purposeOf(mode.value);
    return kind === "translate" ? translate : kind === "tidy" ? tidy : null;
  };
  const running = () => working(translate.progress.value) ? translate : working(tidy.progress.value) ? tidy : null;
  const disarm = () => { armed.value = null; };
  function check() {
    disarm();
    if (fingerprint) active()?.open(fingerprint);
  }
  return {
    mode, translate, tidy, armed, active, running, check, disarm,
    bind(next: string | null) {
      if (fingerprint === next && next !== null) return;
      fingerprint = next;
      disarm();
      translate.reset();
      tidy.reset();
      mode.value = "original";
    },
    choose(next: SubtitleDisplay) {
      if (!fingerprint || mode.peek() === next) return;
      const same = purposeOf(mode.peek()) === purposeOf(next);
      disarm();
      mode.value = next;
      if (!same) check();
    },
    arm(trusted: boolean, now = Date.now()) {
      const offer = active()?.quote.peek();
      if (!trusted || running() || !offer || offer.fingerprint !== fingerprint || !offer.pending) return;
      notBefore = now + 350;
      until = now + 30_000;
      armed.value = offer;
    },
    confirm(trusted: boolean, at?: number, now = Date.now()) {
      const offer = armed.peek();
      const session = active();
      if (!trusted || !offer || !session || now < notBefore) return;
      disarm();
      if (now >= until || running() || offer !== session.quote.peek() || offer.fingerprint !== fingerprint) return;
      session.open(offer.fingerprint, offer, at);
    },
  };
}

export type CardLanguages = ReturnType<typeof createCardLanguages>;

// 卡片端口每次只处理一个视频、一个用途的一轮。读取和主动补齐缺段分别建立连接。
import type { ClearGuard } from "../../core/clear-guard.ts";
import { fail, ok, type ErrorCode, type Result } from "../../core/errors.ts";
import type { TextTarget } from "../../core/notes/records.ts";
import { isOutputLang } from "../../core/output-lang.ts";
import { MAX_ENTRIES } from "../../core/transcript/import-file.ts";
import type { TaskView } from "../../core/tasks.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { TranslateIn, TranslateOut } from "../../shared/messages/translate.ts";
import type { AiWiring } from "../ai.ts";
import type { CardLimits } from "../limits.ts";
import type { PortHandle, PortSession } from "../router.ts";
import type { TranscriptService, TranscriptSnapshot } from "../services/transcript/index.ts";
import type { TranslateService } from "../services/translate.ts";
import type { CardTranslation } from "../services/translate-input.ts";
import { targetOf } from "../services/translate-parts.ts";
import { hasOnly, isBoundedSeconds, isId, isPlainObject, isVideoKey, refOf } from "./validate.ts";

export interface CardTranslateDeps {
  readonly ai: Pick<AiWiring, "configCheck">;
  readonly transcript: Pick<TranscriptService, "get" | "generation">;
  readonly clearGuard: ClearGuard;
  readonly cardLimits: Pick<CardLimits, "admitGenerate">;
}

type Start = Extract<TranslateIn, { type: "translate.start" }>;
type Handle = PortHandle<TranslateOut>;
type Source = TranscriptSnapshot & { readonly target: TextTarget };

export function isCardTranslation(message: unknown): message is TranslateIn {
  if (!isPlainObject(message)) return false;
  if (message.type === "translate.stop") return hasOnly(message, ["type"]);
  if (message.type !== "translate.start" || !isVideoKey(message.video) || !isId(message.fingerprint)) return false;
  const keys = ["type", "video", "fingerprint"];
  if (Object.hasOwn(message, "purpose")) {
    if (message.purpose !== "tidy") return false;
    keys.push("purpose");
  }
  if (message.storedOnly === true) return hasOnly(message, [...keys, "storedOnly"]);
  if (Object.hasOwn(message, "retained")) {
    const ids = message.retained;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ENTRIES || !ids.every(isId) || new Set(ids).size !== ids.length) return false;
    keys.push("retained");
  }
  if (Object.hasOwn(message, "fromSec")) {
    if (!isBoundedSeconds(message.fromSec)) return false;
    keys.push("fromSec");
  }
  return hasOnly(message, [...keys, "target", "pending"]) &&
    (message.purpose === "tidy" ? message.target === "tidy" : isOutputLang(message.target)) &&
    Number.isSafeInteger(message.pending) && Number(message.pending) > 0;
}

function bindCard(deps: CardTranslateDeps, port: Handle, tabId: number, message: Start): CardTranslation {
  const { video, fingerprint } = message;
  const ref = refOf(video);
  const generation = deps.transcript.generation(ref);
  let target = message.target;
  let invalid: ErrorCode | null = null;
  // 同一轮常有多批同时发起。只合并仍在核对的同类请求，不缓存已经通过的结论。
  const inFlight = new Map<boolean, Promise<Result<Source>>>();
  let revision = 0;

  function changed(): ErrorCode | null {
    if (deps.clearGuard.clearedSince(port.since, "cache")) return "LOCAL_DATA_CLEARED";
    if (deps.transcript.generation(ref) !== generation) return "VIDEO_CHANGED";
    return invalid;
  }

  async function source(paid: boolean): Promise<Result<Source>> {
    try {
      const denied = changed();
      if (denied) return fail(denied);
      const before = await port.checkCard!(video);
      if (!before.ok) return before;
      const reply = await deps.transcript.get(ref, { mode: "local" });
      if (!reply.ok) return fail(reply.code === "NOT_CACHED" ? "NO_TRANSCRIPT" : reply.code);
      const view = reply.value;
      if (view.video !== video || view.transcript.ref.video !== video || view.transcript.ref.fingerprint !== fingerprint) return fail("VIDEO_CHANGED");
      // 支持手动重新读取和切换字幕轨。这两种切换未必会改变导入代数，因此也要核对本机当前正文的指纹。
      const expected = message.purpose === "tidy" ? "tidy" : targetOf(view.transcript.ref.lang, before.value);
      if (target && target !== expected) return fail("SETTINGS_STALE");
      target = expected;
      if (paid) {
        const config = await deps.ai.configCheck();
        if (config.needsConsent) return fail("NO_DATA_CONSENT");
        if (!config.ready || config.missing === "locked") return fail("NO_AI_CONFIG");
      }
      const after = await port.checkCard!(video);
      if (!after.ok) return after;
      if (target !== "tidy" && targetOf(view.transcript.ref.lang, after.value) !== target) return fail("SETTINGS_STALE");
      const stale = changed();
      return stale ? fail(stale) : ok({ view, generation, target });
    } catch {
      return fail("BACKGROUND_FAILED");
    }
  }

  return {
    tabId,
    pending: message.pending ?? 0,
    ...(message.retained ? { retained: new Set(message.retained) } : {}),
    snapshot: () => source(false),
    admit: deps.cardLimits.admitGenerate,
    current: () => !changed(),
    invalidate: (code) => { invalid ??= code; },
    async check(paid, mode) {
      if (mode === "refresh") {
        revision++;
        inFlight.clear();
      }
      for (;;) {
        const since = revision;
        const request = inFlight.get(paid) ?? source(paid);
        inFlight.set(paid, request);
        const result = await request;
        // 收到设置或权限变更后，不能再用之前读到的授权放行。
        if (since !== revision) continue;
        if (inFlight.get(paid) === request) inFlight.delete(paid);
        if (!result.ok) invalid ??= result.code;
        return changed();
      }
    },
  };
}

// 只取进度字段，避免将来扩充内部视图时顺带把配置或外部文本交给卡片。
function progress({ id, origin, video, state, done, total, createdAt, updatedAt }: TaskView): TaskView {
  return { id, kind: "translate", origin, video, state, done, total, createdAt, updatedAt, phase: "", message: "" };
}

const refused = (code: ErrorCode): TranslateOut => ({ type: "translate.refused", failure: { code } });

export function cardEvent(event: TranslateOut, video: VideoKey, fingerprint: string): TranslateOut {
  switch (event.type) {
    case "translate.started": {
      const { transcript, task, joined, target, pending, canStop } = event;
      if (transcript.video !== video || task.video !== video || transcript.fingerprint !== fingerprint) return refused("VIDEO_CHANGED");
      return {
        type: event.type, task: progress(task), joined, target, pending, canStop: canStop === true,
        transcript: { video, fingerprint, lang: transcript.lang, kind: transcript.kind },
      };
    }
    case "translate.segments": {
      if (event.fingerprint !== fingerprint) return refused("VIDEO_CHANGED");
      const { type, taskId, translated, stored, saveFailed } = event;
      return { type, taskId, fingerprint, translated, stored, saveFailed };
    }
    case "translate.done": {
      const { type, taskId, state, totalBatches, failedBatches, saveFailed, target, pending, failure } = event;
      return { type, taskId, state, totalBatches, failedBatches, saveFailed, target, pending, fingerprint, ...(failure ? { failure: { code: failure.code } } : {}) };
    }
    case "translate.refused": return refused(event.failure.code);
  }
}

export function openCardTranslation(
  port: Handle, tabId: number | undefined, service: Pick<TranslateService, "start" | "stop" | "leave">, deps?: CardTranslateDeps,
): PortSession<TranslateIn> {
  let used = false;
  let stopped = false;
  let ended = false;
  let sequence = Promise.resolve();
  const leave = () => {
    if (ended) return;
    ended = true;
    service.leave(port.id);
  };
  const send = (event: TranslateOut) => {
    if (ended) return;
    port.post(event);
    // 重连接手后，交回进度前也可能被拒绝。不能让一个已结束的端口继续占着停止权。
    if (event.type === "translate.done" || event.type === "translate.refused") leave();
  };
  return {
    onMessage(message) {
      if (ended) return;
      if (message.type === "translate.stop") {
        stopped = true;
        service.stop(port.id);
        return;
      }
      // 单轮端口连点时只处理第一次。不能把第二次的错误冒充第一轮的结束。
      if (used) return;
      if (stopped) return send(refused("INVALID_REQUEST"));
      used = true;
      if (!deps || !port.checkCard || tabId === undefined || !message.fingerprint) return send(refused("FORBIDDEN"));
      const { video, fingerprint } = message;
      const card = bindCard(deps, port, tabId, message);
      // 处理开始消息时先把这次操作放进翻译服务的准备队列。此后每次等待期间都能响应停止和换片。
      const post = (event: TranslateOut) => {
        sequence = sequence.then(async () => {
          if (ended) return;
          if (stopped) return send({ type: "translate.done", state: "canceled", totalBatches: 0, failedBatches: 0 });
          if (event.type === "translate.refused") return send(refused(event.failure.code));
          const denied = await card.check(false);
          if (denied) return send(refused(denied));
          if (stopped) return send({ type: "translate.done", state: "canceled", totalBatches: 0, failedBatches: 0 });
          send(cardEvent(event, video, fingerprint));
        }).catch(() => send(refused("BACKGROUND_FAILED")));
      };
      return service.start(video, {
        origin: "card", tabId, fromSec: message.fromSec, purpose: message.purpose, storedOnly: !!message.storedOnly,
        listener: { id: port.id, post, card },
      });
    },
    onDisconnect: leave,
  };
}

// 卡片只读本视频的画面解释。首次展开和错过进度广播时都只重读，不重试发送或停止。
import { signal, type ReadonlySignal } from "@preact/signals";
import type { ErrorCode } from "../../core/errors.ts";
import { parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import type { CardFrameEntry } from "../../shared/messages/frame.ts";
import type { PageApi } from "../shared/api.ts";
import { CONFIRM_ARM_MS } from "./model.ts";
import { realTimers, type CardTimers } from "./timers.ts";

interface FrameHistoryState {
  readonly open: boolean;
  readonly armed: boolean;
  readonly loading: boolean;
  readonly sending: boolean;
  /** 只把用户在本次展开中发起的最新结果带进视野。 */
  readonly sentId: string | null;
  readonly stopping: string | null;
  readonly entries: readonly CardFrameEntry[];
  readonly readError: ErrorCode | null;
  readonly actionError: ErrorCode | null;
}

const CLOSED: FrameHistoryState = {
  open: false, armed: false, loading: false, sending: false, sentId: null, stopping: null, entries: [], readError: null, actionError: null,
};

interface FrameHistoryDeps {
  readonly api: Pick<PageApi, "send" | "on">;
  readonly video: VideoKey;
  readonly visible: () => boolean;
  readonly now?: () => number;
  readonly after?: CardTimers["after"];
}

export function canSendFrame(state: FrameHistoryState, ready: boolean | null): boolean {
  return ready === true && state.open && state.armed && !state.loading && !state.sending && !state.stopping && !state.readError &&
    !state.entries.some((row) => row.state === "running");
}

export function createCardFrameHistory({ api, video, visible, now = Date.now, after = realTimers.after }: FrameHistoryDeps) {
  const state = signal(CLOSED);
  const patch = (next: Partial<FrameHistoryState>): void => { state.value = { ...state.peek(), ...next }; };
  const unlisten: (() => void)[] = [];
  let cancelArm: (() => void) | undefined;
  let cancelExpiry: (() => void) | undefined;
  let cancelCheck: (() => void) | undefined;
  let generation = 0;
  let latest = 0;
  let submitting = false;
  let missingReply = false;

  function close(): void {
    ++generation;
    ++latest;
    for (const off of unlisten.splice(0)) off();
    cancelArm?.();
    cancelExpiry?.();
    cancelCheck?.();
    missingReply = false;
    state.value = CLOSED;
  }

  // 防止连点展开、发送时多发一次。等待结束不主动触发任何请求。
  function arm(): void {
    cancelArm?.();
    patch({ armed: false });
    cancelArm = after(CONFIRM_ARM_MS, () => patch({ armed: true }));
  }

  function display(rows: readonly CardFrameEntry[]): void {
    cancelExpiry?.();
    cancelCheck?.();
    const time = now();
    const entries = rows.filter((entry) => entry.state === "running" || entry.expiresAt > time);
    const waiting = entries.some((row) => row.state === "running");
    // 任务结束后「发送」重新出现在「停止」附近，防止用户连点时又发一次。
    if (!waiting && state.peek().entries.some((row) => row.state === "running")) arm();
    const active = missingReply && entries.find((entry) => entry.canStop && entry.state === "running");
    if (active) {
      missingReply = false;
      patch({ actionError: null, sentId: active.id });
    }
    patch({ entries });
    const expiry = Math.min(...entries.filter((entry) => entry.state !== "running").map((entry) => entry.expiresAt));
    if (Number.isFinite(expiry)) cancelExpiry = after(expiry - time, () => display(state.peek().entries));
    // 只有还在等的记录才需要补查。读到终态、收起或者读失败就停。
    if (waiting) cancelCheck = after(8_000, () => void reload());
  }

  async function reload(): Promise<void> {
    if (!state.peek().open) return;
    const read = ++latest;
    const reply = await api.send("frame.cardRecent", { video });
    if (read !== latest) return;
    if (!reply.ok || reply.value?.video !== video || !Array.isArray(reply.value.entries)) {
      display([]);
      patch({ loading: false, readError: !reply.ok ? reply.code : reply.value?.video !== video ? "VIDEO_CHANGED" : "BACKGROUND_FAILED" });
      return;
    }
    // 重试读历史成功后，发送按钮会出现在刚才点过的位置。
    if (state.peek().readError) arm();
    display(reply.value.entries);
    patch({ loading: false, readError: null });
  }

  function watch(): void {
    if (!visible() || state.peek().open) return;
    patch({ open: true, loading: true, sending: submitting });
    unlisten.push(
      api.on("frame.changed", () => void reload()),
      api.on("data.cleared", close),
      api.on("activation.changed", ({ confirmed }) => { if (!confirmed) close(); }),
      api.on("site.changed", ({ platform, enabled }) => { if (!enabled && platform === parseVideoKey(video)?.platform) close(); }),
    );
    void reload();
  }

  // 单纯打开问答只读历史。只有从标题栏或播放器进入确认时才开始防连点计时。
  function prepare(): void {
    watch();
    if (state.peek().open) {
      patch({ sentId: null, actionError: null });
      arm();
    }
  }

  async function send(trusted: boolean, ready: boolean | null): Promise<void> {
    if (!trusted || !visible() || !canSendFrame(state.peek(), ready)) return;
    const mine = generation;
    submitting = true;
    missingReply = false;
    patch({ sending: true, sentId: null, actionError: null });
    const reply = await api.send("frame.cardExplain", { video });
    submitting = false;
    if (mine !== generation) {
      // 发送期间收起又重新展开，不接受上一次的回复，只解除重复发送限制并取当前记录。
      if (state.peek().open) {
        arm();
        patch({ sending: false });
        void reload();
      }
      return;
    }
    arm();
    patch({ sending: false });
    if (!reply.ok || reply.value?.video !== video || !reply.value.entry) {
      missingReply = !reply.ok && reply.code === "BACKGROUND_DROPPED";
      patch({ actionError: !reply.ok ? reply.code : reply.value?.video !== video ? "VIDEO_CHANGED" : "BACKGROUND_FAILED" });
    } else {
      // 进度广播可能先于确认回复到达。已经有这次的结果就不倒退回「正在准备」。
      const entries = state.peek().entries;
      const { entry } = reply.value;
      patch({ sentId: entry.id });
      if (!entries.some((row) => row.id === entry.id)) display([entry, ...entries]);
    }
    // 接收确认时断线也只查一次状态。后端可能已经在处理。
    void reload();
  }

  async function cancel(trusted: boolean, id: string): Promise<void> {
    const current = state.peek();
    if (!trusted || !visible() || current.stopping || !current.entries.some((row) => row.id === id && row.state === "running" && row.canStop)) return;
    const mine = generation;
    patch({ stopping: id, actionError: null });
    const reply = await api.send("frame.cardCancel", { video, id });
    if (mine !== generation) return;
    if (!reply.ok && reply.code !== "TASK_NOT_FOUND") patch({ actionError: reply.code });
    await reload();
    if (mine === generation) patch({ stopping: null });
  }

  return { state: state as ReadonlySignal<FrameHistoryState>, watch, prepare, close, reload, send, cancel };
}

// 侧边栏的各块数据拼在一起：启用、配置、跟随的标签页、播放器、模式，速读、精读、问答和笔记的数据。
// 启用以后才跟着当前视频读取；换了视频，各块一起换，没启用或没有视频时全部清空。
// 问答抽屉和笔记层的开关和模式是两层：切模式不动抽屉，开抽屉也不切模式。
// 打开就出结论停下或恢复时重问一次配置，顶上那一行跟着变。
import { computed, effect, signal, type ReadonlySignal, type Signal } from "@preact/signals";
import { describe } from "../../core/errors.ts";
import { parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import type { NoticeAction } from "../shared/ui/notice.ts";
import type { Mode } from "../../core/mode/types.ts";
import type { PageApi } from "../shared/api.ts";
import { createActivation, type Activation } from "../shared/activation.ts";
import { createConfigWatch, type ConfigWatch } from "../shared/config.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { panelText, panelTextOf, type PanelText } from "./text.ts";
import { createWindowBatch, type WindowBatchStore } from "./batch.ts";
import { createFollow, type Follow } from "./follow.ts";
import { createFrameStore, type FrameStore } from "./frame.ts";
import { createModeStore, type ModeStore } from "./mode.ts";
import { createUndoLine, type UndoLine } from "./undo-line.ts";
import { createToastClock } from "./toast.ts";
import { createNotesStore, type NotesStore } from "./notes.ts";
import { createOverviewStore, type OverviewStore } from "./overview.ts";
import { createPlayer, playerFailureText, type Player } from "./player.ts";
import { createQaStore, type QaStore } from "./qa.ts";
import { createTranscriptStore, readsOnClick, type TranscriptStore } from "./transcript.ts";
import { refillAfterGenerate } from "./generate-read.ts";
import { createTidy, createTranslation, type Tidy, type Translation } from "./translate.ts";
import type { OptionsSection } from "../../shared/messages/core.ts";

export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly clock: ReturnType<typeof createToastClock>;
  /** 跟在这句话后面的一个按钮，比如记住了频道以后的「清除偏好」。 */
  readonly action?: NoticeAction;
}

export interface Panel {
  readonly unlockBusy: Signal<boolean>;
  intent(): number;
  readonly api: PageApi;
  readonly activation: Activation;
  readonly config: ConfigWatch;
  readonly follow: Follow;
  readonly player: Player;
  readonly mode: ModeStore;
  /** 「已切到精读」那一行。 */
  readonly undoLine: UndoLine;
  /** 侧边栏这会儿在前台、看得见。 */
  readonly pageVisible: Signal<boolean>;
  readonly transcript: TranscriptStore;
  readonly translation: Translation;
  /** 整理字幕：补标点、改同音错字。 */
  readonly tidy: Tidy;
  readonly overview: OverviewStore;
  readonly notes: NotesStore;
  readonly qa: QaStore;
  /** 本窗口全部生成。 */
  readonly batch: WindowBatchStore;
  /** 解释当前画面，只在构建开关打开时有。 */
  readonly frame: FrameStore | null;
  /** 问答抽屉开着。 */
  readonly qaOpen: Signal<boolean>;
  /** 笔记层开着。 */
  readonly notesOpen: Signal<boolean>;
  /** 还没发出去的问题：底部的提问框和问答抽屉里的输入框共用这一份，问不了时打开抽屉也带着。 */
  readonly draft: Signal<string>;
  readonly toast: ReadonlySignal<Toast | null>;
  /** 字幕不再跟着播放滚动的次数：别处要把视野留给别的内容（比如新出的画面解释）时加一，字幕列表看到变了就停下跟随。 */
  readonly followHold: ReadonlySignal<number>;
  holdFollow(): void;
  /** 主动切换模式：记住这个频道，记住了就说一声，旁边给「清除偏好」。 */
  chooseMode(mode: Mode): Promise<void>;
  /** 简短的结果自动收起，长提示由用户关闭。 */
  say(text: string, action?: NoticeAction): void;
  /** 跳到当前视频的这一秒；跳不了时提示原因。 */
  seek(atSec: number): Promise<void>;
  openOptions(): void;
  /** 打开设置页并滚到这一节，比如因为 AI 服务没设置好才去设置页。 */
  openSettingsAt(section: OptionsSection): void;
  /** 打开就出结论停着时用户点了「恢复」：后台恢复以后广播 auto.changed，顶上那一行跟着消失。 */
  resumeAuto(): Promise<void>;
  stop(): void;
}

export function createPanel(api: PageApi, storageChanged?: Parameters<typeof createConfigWatch>[0]["storageChanged"]): Panel {
  const activation = createActivation({ api });
  const config = createConfigWatch({ api, enabled: activation.enabled, ...(storageChanged ? { storageChanged } : {}) });
  const player = createPlayer();
  const follow = createFollow({ api, enabled: activation.enabled, onPageLoaded: player.pageLoaded });
  const mode = createModeStore({ api });
  const undoLine = createUndoLine({ mode: mode.view });
  const pageVisible = signal(typeof document === "undefined" || document.visibilityState === "visible");
  const onVisibility = (): void => void (pageVisible.value = document.visibilityState === "visible");
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  // 各块回给用户的话按写出来那一刻的界面语言写。
  const lang = () => uiLang.peek();
  const transcript = createTranscriptStore({ api, lang });
  const translation = createTranslation({ api, lang });
  const tidy = createTidy({ api, lang });
  const overview = createOverviewStore({ api, lang });
  const notes = createNotesStore({ api, lang });
  const qa = createQaStore({ api, lang });
  const batch = createWindowBatch({ api, lang });
  const frame = FEATURE_FRAME_EXPLAIN ? createFrameStore({ api, target: follow.target, enabled: activation.enabled, lang }) : null;
  const qaOpen = signal(false);
  const notesOpen = signal(false);
  const draft = signal("");
  const unlockBusy = signal(false);
  let intent = 0;
  let away: { target: string; question: string; open: boolean; tabId: number } | null = null;
  function keepDraft() {
    const { tabId, video } = follow.target.peek();
    if (tabId !== null && video && draft.peek()) away = { target: current.peek(), question: draft.peek(), open: qaOpen.peek(), tabId };
  }
  function forgetRemoved(id: number) {
    if (away?.tabId === id) away = null;
  }
  if (typeof chrome !== "undefined") chrome.tabs?.onRemoved?.addListener(forgetRemoved);
  const message = signal<(() => Toast) | null>(null);
  const toast = computed(() => message.value?.() ?? null);
  const followHold = signal(0);
  let toastId = 0;

  const clearToast = (): void => {
    toast.peek()?.clock.stop();
    message.value = null;
  };

  // 文案和按钮随界面语言一起更新。切换语言不重置提示时限，也不重新记一次频道。
  const announce = (render: (t: PanelText) => Omit<Toast, "id" | "clock">): void => {
    toast.peek()?.clock.stop();
    const id = ++toastId;
    const first = render(panelTextOf(lang()));
    const clock = createToastClock(first.text, Boolean(first.action), () => {
      if (toast.peek()?.id === id) clearToast();
    });
    message.value = () => ({ id, clock, ...render(panelText()) });
  };

  const say = (text: string, action?: NoticeAction): void => {
    if (text) announce(() => ({ text, ...(action ? { action } : {}) }));
  };

  // 刚记住的频道反悔了：只忘掉这一个，眼下的模式不变。标签页和视频按说那句话时的算，不按点按钮时的：提示留着的几秒里可能换了视频。
  const forgetChannel = async (tabId: number, video: VideoKey): Promise<void> => {
    const reply = await api.send("channels.forget", { tabId, video });
    const target = follow.target.peek();
    if (!activation.enabled.peek() || target.video !== video || target.tabId !== tabId) return;
    // 后台删不掉时回的是「没忘掉」，不是报错：照实说没成，按钮留着可以再点。
    if (!reply.ok) return say(describe(reply.code, reply.detail, lang()));
    if (reply.value.forgotten) return announce((t) => ({ text: t.forgotten(parseVideoKey(video)?.platform === "bilibili") }));
    announce((t) => ({ text: t.forgetFailed, action: { label: t.forget, run: () => void forgetChannel(tabId, video) } }));
  };

  // 当前视频：没启用时一律当没有视频，不读取。只改了标题不算换视频。
  const current = computed(() => {
    const { tabId, video } = follow.target.value;
    return activation.enabled.value ? `${tabId ?? ""}\n${video ?? ""}` : "";
  });

  const disposers = [
    effect(() => {
      void current.value;
      void qaOpen.value;
      void draft.value;
      intent++;
    }),
    effect(() => {
      const enabled = current.value !== "";
      const { tabId, video } = follow.target.peek();
      const active = enabled ? video : null;
      player.watch(enabled ? tabId : null, active);
      mode.bind(enabled ? tabId : null, active);
      undoLine.bind(enabled && active && tabId !== null ? `${tabId}\n${active}` : null);
      // 同一个视频换了标签页：概览和问答不重新开始，只重读本机。别的窗口问过的、没发通知写进来的这时才看得到。
      const sameVideo = active !== null && overview.state.peek().video === active;
      overview.bind(active);
      notes.bind(active);
      qa.bind(active);
      // 无视频时笔记层会被卸载，不能等旧对话框的 close 事件才恢复顶部提示。
      if (active === null) notesOpen.value = false;
      // 切换目标时不把旧视频的提示或操作带到新标签页。
      clearToast();
      if (sameVideo) {
        overview.refresh();
        qa.refresh();
      } else {
        // 换了视频：给上一个视频打的问题不带过来。
        const restore = active && away?.target === current.peek() ? away : null;
        draft.value = restore?.question ?? "";
        qaOpen.value = restore?.open ?? false;
        if (restore?.question && typeof document !== "undefined") {
          requestAnimationFrame(() => document.querySelector<HTMLInputElement>(restore.open ? ".qa-form input" : ".ask-entry input")?.focus());
        }
        if (active || !enabled) away = null;
      }
      if (active) void transcript.load(active, tabId, readsOnClick(active) ? { localOnly: true } : {});
      else transcript.clear();
    }),
    // YouTube 一步生成：概览任务结束以后把生成路上读到的字幕从本机摆出来（generate-read.ts）。关掉代开开关的构建里整块裁掉。
    ...(FEATURE_YOUTUBE_OPEN_PANEL ? [refillAfterGenerate(overview, transcript, follow)] : []),
    // 字幕换了版本，译文和整理结果跟着作废；整理过的这一版打开就用上。
    effect(() => {
      const now = transcript.state.value;
      if (now.state === "ready") {
        const { tabId } = follow.target.peek();
        translation.bind(now.video, now.view.transcript.ref.fingerprint, tabId);
        tidy.bind(now.video, now.view.transcript.ref.fingerprint, tabId);
      } else if (now.state !== "loading") {
        translation.bind(null, null);
        tidy.bind(null, null);
      }
    }),
    // 启用以后才连上批次端口，接上本窗口已有的一批。
    effect(() => batch.setEnabled(activation.enabled.value)),
    api.on("auto.changed", () => void config.check()),
    // 适配层读到的时长和频道报给观看会话，后台按频道偏好和时长定模式。
    effect(() => {
      const now = transcript.state.value;
      const current = (now.state === "ready" || now.state === "failed") && now.video === follow.target.value.video;
      const info = !current ? undefined : now.state === "ready" ? now.view.info : now.state === "failed" ? now.failure.info : undefined;
      mode.describe(info?.durationSec, info?.channel?.channelId);
    }),
    // 要跟着播放时才每秒问一次播放位置：精读（当前章节和「存笔记」没有字幕也要用），或者速读里还没有概览、下面接着字幕。
    effect(() => {
      const ready = transcript.state.value.state === "ready";
      const skimShowsTranscript = ready && mode.view.value.mode === "skim" && !overview.state.value.task && !overview.state.value.saved?.analysis?.chapters?.length;
      player.setPolling(activation.enabled.value && (mode.view.value.mode === "study" || skimShowsTranscript));
    }),
  ];

  void activation.load();

  return {
    api,
    unlockBusy,
    intent: () => intent,
    activation,
    config,
    follow,
    player,
    mode,
    undoLine,
    pageVisible,
    transcript,
    translation,
    tidy,
    overview,
    notes,
    qa,
    batch,
    frame,
    qaOpen,
    notesOpen,
    draft,
    toast,
    followHold,
    holdFollow() {
      followHold.value += 1;
    },
    say,
    async chooseMode(next) {
      const now = transcript.state.peek();
      const info = now.state === "ready" ? now.view.info : now.state === "failed" ? now.failure.info : undefined;
      const { tabId, video } = follow.target.peek();
      const remembered = await mode.choose(next, info?.channel?.channelId);
      if (remembered && tabId !== null && video && mode.view.peek().mode === next) {
        announce((t) => ({
          text: t.remembered(info?.author ?? "", next === "study"),
          action: { label: t.forget, run: () => void forgetChannel(tabId, video) },
        }));
      }
    },
    async seek(atSec) {
      const { tabId, video } = follow.target.peek();
      if (tabId === null || video === null) return;
      const reply = await player.send(tabId, "player.seek", { video, atSec: Math.max(0, atSec) });
      if (!reply.ok) say(playerFailureText(reply.code, lang()));
    },
    openOptions() {
      keepDraft();
      void api.send("options.open", {}).then((reply) => {
        if (!reply.ok) say(panelTextOf(lang()).optionsFailed);
      });
    },
    openSettingsAt(section) {
      keepDraft();
      void api.send("options.open", { section }).then((reply) => {
        if (!reply.ok) say(panelTextOf(lang()).optionsFailed);
      });
    },
    async resumeAuto() {
      const reply = await api.send("auto.resume", {});
      if (!reply.ok) say(describe(reply.code, reply.detail, lang()));
      void config.check();
    },
    stop() {
      intent++;
      away = null;
      if (typeof chrome !== "undefined") chrome.tabs?.onRemoved?.removeListener(forgetRemoved);
      clearToast();
      for (const dispose of disposers) dispose();
      frame?.stop();
      activation.stop();
      config.stop();
      follow.stop();
      player.stop();
      mode.stop();
      undoLine.stop();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
      translation.stop();
      tidy.stop();
      overview.stop();
      notes.stop();
      qa.stop();
      batch.stop();
      api.stop();
    },
  };
}

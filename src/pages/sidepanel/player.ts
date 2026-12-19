/// <reference types="chrome" />
// 侧边栏发给视频页内容脚本的播放器指令：跳转、读播放位置。每条都带视频身份，内容脚本核对正在放的视频。
// 送不到内容脚本（安装、更新之前就开着的页面）算没连上，提示用户刷新视频页。
import { isRecord } from "../../shared/guards.ts";
import { signal, type ReadonlySignal } from "@preact/signals";
import type { VideoKey } from "../../core/video-ref.ts";
import type { ContentCommandName, ContentCommands, ContentReply } from "../../shared/messages/content.ts";
import type { UiLang } from "../shared/ui-lang.ts";
import { panelTextOf } from "./text.ts";

/** 侧边栏自己发的指令：读状态、跳转。截帧由后台向内容脚本要，见 background/services/frame-explain.ts。 */
export type PanelCommandName = Exclude<ContentCommandName, "player.captureFrame">;

export type PlayerReply<K extends ContentCommandName> = ContentReply<K> | { readonly ok: false; readonly code: "UNREACHABLE" };

export type PlayerFailure = ContentCommands[PanelCommandName]["refusal"] | "UNREACHABLE";

export const playerFailureText = (code: PlayerFailure, lang: UiLang): string => panelTextOf(lang).player[code];

export interface PlayerTabs {
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
}

/** 播放位置；正在播广告时没有位置，停在原处。 */
export interface PlayPosition {
  readonly video: VideoKey;
  readonly atSec: number;
  readonly status: "playing" | "paused";
}

export interface Player {
  send<K extends PanelCommandName>(tabId: number, type: K, req: ContentCommands[K]["req"]): Promise<PlayerReply<K>>;
  /** 视频页连没连上：null 是还不知道。 */
  readonly connected: ReadonlySignal<boolean | null>;
  /** 首次自动探测可能早于页面加载，重连一次仍失败才建议刷新。 */
  readonly suggestReload: ReadonlySignal<boolean>;
  readonly position: ReadonlySignal<PlayPosition | null>;
  /** 换视频或换标签页：清空连接状态和位置，马上问一次。 */
  watch(tabId: number | null, video: VideoKey | null): void;
  pageLoaded(tabId: number, video: VideoKey): void;
  /** 读播放位置的轮询，只在需要跟着播放滚动时开。 */
  setPolling(on: boolean): void;
  /** 点击存笔记时向原视频重新取一次位置，不用上一轮字幕跟随的时间。 */
  positionForNote(tabId: number, video: VideoKey): Promise<number | null>;
  stop(): void;
}

/** 每秒问一次播放位置：字幕跟随只要到句子这一级。 */
export const POLL_MS = 1000;
/** 换了视频后第一次问没连上：页面可能还在加载，隔这么久再问，问完这几次就等用户刷新。 */
export const RECONNECT_MS: readonly number[] = [1000, 2000, 4000, 8000];

export function createPlayer({
  tabs = chrome.tabs as PlayerTabs,
  later = (run, ms) => setTimeout(run, ms),
}: { readonly tabs?: PlayerTabs; readonly later?: (run: () => void, ms: number) => unknown } = {}): Player {
  const connected = signal<boolean | null>(null);
  const suggestReload = signal(false);
  const position = signal<PlayPosition | null>(null);
  let current: { readonly tabId: number; readonly video: VideoKey } | null = null;
  let generation = 0;
  let polling = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function send<K extends PanelCommandName>(tabId: number, type: K, req: ContentCommands[K]["req"], firstProbe = false): Promise<PlayerReply<K>> {
    const target = current;
    let raw: unknown;
    try {
      raw = await tabs.sendMessage(tabId, { type, req });
    } catch {
      raw = undefined;
    }
    const reply: PlayerReply<K> =
      isRecord(raw) && (raw.ok === true || (raw.ok === false && typeof raw.code === "string")) ? (raw as ContentReply<K>) : { ok: false, code: "UNREACHABLE" };
    if (target === current && target?.tabId === tabId && target.video === req.video) {
      const reachable = reply.ok || reply.code !== "UNREACHABLE";
      connected.value = reachable;
      if (reachable || !firstProbe) suggestReload.value = !reachable;
    }
    return reply;
  }

  // 换了视频后的第一次总要问，看连没连上；没连上时隔一会儿再问几次（页面可能还在加载）。之后页面不可见时不问。
  async function poll(first = false, retry = 0): Promise<void> {
    timer = null;
    const asked = generation;
    const at = current;
    if (!at) return;
    if (first || typeof document === "undefined" || document.visibilityState === "visible") {
      const reply = await send(at.tabId, "player.getState", { video: at.video }, first && retry === 0);
      if (asked !== generation) return;
      if (reply.ok && reply.value.status !== "ad") {
        // 暂停时仍要问播放位置，但相同的回复不必让整份字幕重新渲染。
        const { atSec, status } = reply.value;
        const previous = position.peek();
        if (previous?.video !== at.video || previous.atSec !== atSec || previous.status !== status) {
          position.value = { video: at.video, atSec, status };
        }
      }
      const wait = first && !reply.ok && reply.code === "UNREACHABLE" ? RECONNECT_MS[retry] : undefined;
      if (wait !== undefined) {
        later(() => {
          if (asked === generation) void poll(true, retry + 1);
        }, wait);
        return;
      }
    }
    if (polling && asked === generation) timer = setTimeout(() => void poll(), POLL_MS);
  }

  const restart = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    generation += 1;
    if (current) void poll(true);
  };

  return {
    send,
    connected,
    suggestReload,
    position,
    watch(tabId, video) {
      const next = tabId !== null && video !== null ? { tabId, video } : null;
      if (next?.tabId === current?.tabId && next?.video === current?.video) return;
      current = next;
      connected.value = null;
      suggestReload.value = false;
      position.value = null;
      restart();
    },
    pageLoaded(tabId, video) {
      if (current?.tabId !== tabId || current.video !== video || connected.peek() === true) return;
      // 旧页面的迟到回复不能覆盖本次连接结果。
      current = { tabId, video };
      restart();
    },
    async positionForNote(tabId, video) {
      const target = current;
      if (!target || target.tabId !== tabId || target.video !== video) return null;
      const reply = await send(tabId, "player.getState", { video });
      if (current !== target || !reply.ok || reply.value.status === "ad") return null;
      const { atSec, durationSec } = reply.value;
      if (!Number.isFinite(atSec) || atSec < 0 || !Number.isFinite(durationSec) || durationSec <= 0 || atSec > durationSec) return null;
      return atSec;
    },
    setPolling(on) {
      if (polling === on) return;
      polling = on;
      if (on) restart();
    },
    stop() {
      polling = false;
      current = null;
      generation += 1;
      if (timer !== null) clearTimeout(timer);
    },
  };
}

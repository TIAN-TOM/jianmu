// 只给侧边栏临时反馈计时。设置、额度不足等常驻提示和自动切到精读后的撤销各有自己的显示条件。
import { signal } from "@preact/signals";

/** 按阅读量估一个时长。短反馈保持原来的 4 秒或 6 秒，超过 10 秒就交给用户关。 */
export function toastDuration(text: string, withAction: boolean): number | null {
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const characters = text.match(cjk)?.length ?? 0;
  const tokens = text.replace(cjk, " ").match(/[\p{Letter}\p{Number}]+(?:['’][\p{Letter}\p{Number}]+)*/gu) ?? [];
  // 无空格的文件名或频道名不能只算一个词。按平均每六个字母一个词给时长设下限。
  const words = Math.max(tokens.length, Math.ceil(tokens.join("").length / 6));
  const ms = Math.max(4000, 1000 + characters * 200 + words * 300) + (withAction ? 2000 : 0);
  return ms > 10_000 ? null : ms;
}

interface ClockDeps {
  readonly now?: () => number;
  readonly after?: (ms: number, run: () => void) => () => void;
}

const schedule = (ms: number, run: () => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/** 一条反馈只建一次。换语言、挪进问答或笔记层时继续用原来的时钟。 */
export function createToastClock(text: string, withAction: boolean, close: () => void, { now = () => performance.now(), after = schedule }: ClockDeps = {}) {
  const duration = toastDuration(text, withAction);
  const pinned = signal(duration === null);
  let remaining = duration ?? 0;
  let started = 0;
  let cancel: (() => void) | null = null;
  let stopped = false;

  const pause = () => {
    if (!cancel) return;
    cancel();
    cancel = null;
    remaining = Math.max(2000, remaining - Math.max(0, now() - started));
  };
  const stop = () => {
    stopped = true;
    pause();
  };
  const dismiss = () => {
    if (stopped) return;
    stop();
    close();
  };

  return {
    pinned,
    setCounting(counting: boolean) {
      if (!counting) return pause();
      if (cancel || stopped || pinned.peek()) return;
      started = now();
      const abort = after(remaining, () => {
        // 计时器已换过或已撤下，排进事件队列的旧回调也不能再关提示。
        if (cancel === abort) dismiss();
      });
      cancel = abort;
    },
    keep() {
      if (stopped) return;
      pause();
      pinned.value = true;
    },
    dismiss,
    stop,
  };
}

// 一次只跟着一个视频。切换、撤权和清空时使在途读取失效，广播只让相关页面重读自己的结果。
import { signal } from "@preact/signals";
import type { VerdictStars } from "../../core/ai/verdict.ts";
import type { RatingView } from "../../core/ratings.ts";
import type { RatingRequest } from "../../shared/messages/ratings.ts";
import type { PageApi } from "./api.ts";

export function createRatingState(api: Pick<PageApi, "send" | "on">, target: RatingRequest) {
  const view = signal<RatingView | null>(null);
  const busy = signal(false);
  const failure = signal<"read" | "write" | null>(null);
  let ticket = 0;
  let stopped = false;
  let refreshAfterWrite = false;

  async function refresh(): Promise<void> {
    if (stopped) return;
    if (busy.peek()) {
      refreshAfterWrite = true;
      return;
    }
    const serial = ++ticket;
    const reply = await api.send("ratings.get", target);
    if (stopped || serial !== ticket) return;
    view.value = reply.ok ? reply.value : null;
    failure.value = reply.ok ? null : "read";
  }

  async function rate(stars: VerdictStars | null): Promise<void> {
    if (stopped || busy.peek() || !view.peek() || view.peek()?.stars === stars) return;
    const serial = ++ticket;
    busy.value = true;
    failure.value = null;
    const reply = await api.send("ratings.set", { ...target, stars });
    if (stopped || serial !== ticket) return;
    busy.value = false;
    if (reply.ok) view.value = reply.value;
    else failure.value = "write";
    if (refreshAfterWrite) {
      refreshAfterWrite = false;
      void refresh();
    }
  }

  function start(): () => void {
    stopped = false;
    const off = [
      api.on("ratings.changed", () => void refresh()),
      api.on("session.changed", ({ session, tabId }) => {
        if (session.video === target.video && (target.tabId === undefined || target.tabId === tabId) && !view.peek()) void refresh();
      }),
      api.on("data.cleared", ({ scope }) => {
        if (scope !== "all") return;
        ++ticket;
        busy.value = false;
        view.value = null;
        failure.value = null;
        refreshAfterWrite = false;
      }),
    ];
    void refresh();
    return () => {
      stopped = true;
      ++ticket;
      for (const cancel of off) cancel();
    };
  }

  return { view, busy, failure, start, rate, refresh };
}

// 粗筛的推荐顺序只在这一页打开时有效。原分仍用于筛选，导出只读原列表。
import { signal } from "@preact/signals";
import { recommendation } from "../../core/ratings.ts";
import { groupKeyOf, type VerdictMap } from "../../core/triage/groups.ts";
import type { TriageItem, TriageList } from "../../core/triage/state.ts";
import type { TriageAdjustments } from "../../shared/messages/ratings.ts";
import type { PageApi } from "../shared/api.ts";

type Adjustments = TriageAdjustments["adjustments"];
type OrderView =
  | { readonly phase: "off" | "loading" | "stale" | "failed" }
  | { readonly phase: "ready"; readonly adjustments: Adjustments };

export function canOrder(items: readonly TriageItem[], verdicts: VerdictMap): boolean {
  return items.length > 1 && items.some((item) => item.available !== false && typeof groupKeyOf(verdicts[item.videoKey]) === "number");
}

/** 同分保持原顺序。没有数字原分或视频不可用时不补分，排在有分数的后面。 */
export function orderedByRecommendation(items: readonly TriageItem[], verdicts: VerdictMap, adjustments: Adjustments) {
  return items.map((item) => {
    const raw = groupKeyOf(verdicts[item.videoKey]);
    const adjustment = adjustments[item.videoKey] ?? 0;
    const score = item.available === false ? null : recommendation(raw, { adjustment });
    return { item, score, changed: score !== null && score !== raw };
  }).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

export function createTriageOrder(api: Pick<PageApi, "send">, currentList: () => TriageList | null) {
  const view = signal<OrderView>({ phase: "off" });
  let version = 0;

  function reset(): void {
    ++version;
    view.value = { phase: "off" };
  }

  async function read(): Promise<void> {
    const list = currentList();
    if (!list) return reset();
    const ticket = ++version;
    view.value = { phase: "loading" };
    const response = await api.send("ratings.triage", {});
    if (ticket !== version) return;
    if (!response.ok) {
      if (response.code === "LOCAL_DATA_CLEARED" || response.code === "NOT_ENABLED") return reset();
      view.value = { phase: response.code === "TRIAGE_LIST_CLEARED" ? "stale" : "failed" };
      return;
    }
    if (response.value.fetchedAt !== list.fetchedAt || currentList()?.fetchedAt !== list.fetchedAt) {
      view.value = { phase: "stale" };
      return;
    }
    view.value = { phase: "ready", adjustments: response.value.adjustments };
  }

  return {
    view,
    reset,
    async toggle() {
      const { phase } = view.peek();
      if (phase === "loading" || phase === "ready") return reset();
      await read();
    },
    async refresh() {
      const { phase } = view.peek();
      if (phase === "loading" || phase === "ready") await read();
    },
  };
}

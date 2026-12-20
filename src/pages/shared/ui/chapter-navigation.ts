// 速读长目录。只在切换阅读范围、连读或搜索时记住屏幕里的章节，不在滚轮事件里定位。
import { useLayoutEffect, useRef } from "preact/hooks";

type Place = { index?: string; top: number };

export function readingPlace(head: HTMLElement | null): Place | null {
  if (!head || getComputedStyle(head).position !== "sticky") return null;
  const root = head.parentElement;
  const bar = head.getBoundingClientRect();
  if (!root) return null;
  const top = root.getBoundingClientRect().top;
  if (top >= bar.top - 1) return { top };
  // 按顺序取第一条还在工具栏下方的章节，记录的是完整目录的下标。
  const rows = root.querySelectorAll<HTMLElement>(".chapter");
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid]!.getBoundingClientRect().bottom <= bar.bottom) lo = mid + 1;
    else hi = mid;
  }
  const row = rows[lo];
  return row?.dataset.index ? { index: row.dataset.index, top: row.getBoundingClientRect().top } : null;
}

export function useChapterNavigation() {
  const head = useRef<HTMLDivElement>(null);
  const beforeSearch = useRef<Place | null>(null);
  const next = useRef<Place | "first" | null>(null);

  useLayoutEffect(() => {
    const place = next.current;
    next.current = null;
    const bar = head.current;
    const root = bar?.parentElement;
    if (!place || !root || !bar) return;
    if (place === "first") {
      // 工具栏还在原位时不动页面，已吸顶时只往回滚到结果开头。
      const limit = parseFloat(getComputedStyle(bar).top);
      const shift = root.getBoundingClientRect().top - limit;
      if (shift < -1) window.scrollBy({ top: shift, behavior: "instant" });
      return;
    }
    const row = place.index ? root.querySelector<HTMLElement>(`.chapter[data-index="${place.index}"]`) : root;
    if (row) window.scrollBy({ top: row.getBoundingClientRect().top - place.top, behavior: "instant" });
  });

  return {
    head,
    beginSearch() { beforeSearch.current = readingPlace(head.current); },
    closeSearch() { next.current = beforeSearch.current; beforeSearch.current = null; },
    keepChapter() {
      const place = readingPlace(head.current);
      // 长摘要收起后只剩标题。让标题本身留在可见区。
      if (place?.index && head.current) place.top = Math.max(place.top, head.current.getBoundingClientRect().bottom);
      next.current = place;
    },
    firstResult() { next.current = "first"; },
  };
}

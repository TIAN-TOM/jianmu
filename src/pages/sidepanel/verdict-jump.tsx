// 速读里临时回看结论。来回是同一个按钮，键盘焦点留在原处。换视频、切模式时随组件卸载。
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { trimmedOrEmpty } from "../../shared/guards.ts";
import { readingPlace } from "../shared/ui/chapter-navigation.ts";
import { Icon } from "../shared/ui/icon.tsx";
import type { Panel } from "./panel.ts";
import { panelText } from "./text.ts";

function jump(distance: number) {
  const smooth = Math.abs(distance) < innerHeight * 1.5 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollBy({ top: distance, behavior: smooth ? "smooth" : "instant" });
}

// 和关闭章节搜索一样，用章节原下标和屏幕位置还原。没有吸顶目录时，记住相对结论末尾的距离。
function remember(verdict: HTMLElement) {
  const head = document.querySelector<HTMLElement>(".skim .ai-overview .chapters-head");
  const place = readingPlace(head);
  const bottom = verdict.getBoundingClientRect().bottom;
  return () => {
    const row = place?.index ? head?.parentElement?.querySelector(`.chapter[data-index="${place.index}"]`) : null;
    return row && place ? row.getBoundingClientRect().top - place.top : verdict.getBoundingClientRect().bottom - bottom;
  };
}

export function VerdictJump({ panel }: { readonly panel: Panel }) {
  const { saved, verdictTask } = panel.overview.state.value;
  const summary = verdictTask ? "" : trimmedOrEmpty(saved?.analysis.verdict?.summary);
  const [past, setPast] = useState(false);
  const [reading, setReading] = useState<{ distance: () => number; destination: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const bar = button.current?.closest(".panel-top");
    const verdict = document.querySelector<HTMLElement>(".skim .verdict");
    setReading(null);
    setPast(false);
    if (!summary || !bar || !verdict) return;
    // 提示行可能折行或消失。只观察结论是否滚过吸顶栏，不在滚动途中遍历目录。
    // 连续往返时，上一帧的观察通知可能晚到。以此刻的位置为准，以免误藏仍有焦点的按钮。
    const update = () => setPast(verdict.getBoundingClientRect().bottom <= bar.getBoundingClientRect().height);
    let observer: IntersectionObserver;
    const resize = new ResizeObserver(() => {
      observer?.disconnect();
      const height = bar.getBoundingClientRect().height;
      observer = new IntersectionObserver(update, { rootMargin: `-${height}px 0px 0px` });
      observer.observe(verdict);
    });
    resize.observe(bar);
    // 平滑跳转途中保留回程。自行滚到别处后，下一次回看从新位置出发。
    const settled = () => {
      setReading(place => place && Math.abs(scrollY - place.destination) <= 1 ? place : null);
      update();
    };
    document.addEventListener("scrollend", settled);
    return () => {
      resize.disconnect();
      observer?.disconnect();
      document.removeEventListener("scrollend", settled);
    };
  }, [summary, saved?.analysis]);

  const toggle = () => {
    const verdict = document.querySelector<HTMLElement>(".skim .verdict");
    const bar = button.current?.closest(".panel-top");
    if (!bar || !verdict) return;
    if (reading) {
      const distance = reading.distance();
      setReading(null);
      setPast(true);
      jump(distance);
    } else {
      const distance = verdict.getBoundingClientRect().top - bar.getBoundingClientRect().height - 8;
      setReading({ distance: remember(verdict), destination: Math.max(0, scrollY + distance) });
      jump(distance);
    }
  };

  const t = panelText().skim;
  const label = reading ? t.backToReading : t.reviewVerdict;
  return (
    <span class="verdict-slot">
      <button ref={button} type="button" class="verdict-jump" hidden={!reading && !past} onClick={toggle} title={label} aria-label={label}>
        <Icon name={reading ? "enter" : "chevron"} /><span>{label}</span>
      </button>
    </span>
  );
}

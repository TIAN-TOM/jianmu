// 概览和章节共用卡片正文的滚动区，章序留在目录下沿。切换章节时只滚卡片内部。
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { ChapterList, type ChapterItem } from "../shared/ui/chapter-list.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { cardRows } from "./rows.ts";
import { readerText } from "./reader-text.ts";
import { cardText } from "./text.ts";

// scrollIntoView 会连同外面的播放页一起移动，手动算出要滚动的距离。
function revealChapter(box: HTMLElement, row: HTMLElement, footer: number): void {
  const area = box.getBoundingClientRect();
  const item = row.getBoundingClientRect();
  if (area.height <= 0 || item.height <= 0) return;
  if (item.top >= area.top && item.bottom <= area.bottom - footer) return;
  // 回拖到片头时，第一章和摘要都放得下就一起露出来。
  if (row.dataset.index === "0" && item.bottom + box.scrollTop <= area.bottom - footer + 1) {
    box.scrollTop = 0;
    return;
  }
  // 当前章不在可见区时把它移到中间，给后面几章留出位置。过高的标题先露出开头。
  box.scrollTop += item.top - area.top - Math.max(0, (area.height - footer - item.height) / 2);
}

// 点击章序只找回目录中的当前章。自动跟随时保留用户用键盘选中的位置。
function showCurrent(list: HTMLElement, manual: boolean): void {
  const row = list.querySelector<HTMLElement>('.chapter[aria-current="true"]');
  const body = list.closest<HTMLElement>(".card-body");
  if (!row || !body) return;
  const focus = document.activeElement;
  const jump = body.querySelector<HTMLElement>(".card-to-current");
  if (!manual && focus && focus !== jump && body.contains(focus) && !row.contains(focus) && focus.matches(":focus-visible")) return;
  revealChapter(body, row, jump?.offsetHeight ?? 0);
}

// 高亮行离开可见区后，原地用章名代替进度条。只更新这一行，翻目录时不用逐帧重绘所有章节。
function ChapterProgress({ box, index, title, total }: {
  readonly box: RefObject<HTMLDivElement>;
  readonly index: number;
  readonly title: string;
  readonly total: number;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [outside, setOutside] = useState<number | null>(null);
  useLayoutEffect(() => {
    const row = box.current?.querySelector<HTMLElement>('.chapter[aria-current="true"]');
    const body = row?.closest<HTMLElement>(".card-body");
    if (!row || !body || !button.current) return;
    // 以正文为根，底部留出按钮的位置。容许像素取整带来的微小误差。
    const threshold = 0.97;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setOutside(entry.intersectionRatio < threshold ? index : null);
    }, { root: body, rootMargin: `0px 0px -${button.current.offsetHeight}px`, threshold });
    observer.observe(row);
    return () => observer.disconnect();
  }, [index, total]);
  const position = `${index + 1}/${total}`;
  const label = cardText().toChapter(position, title);
  return (
    <button ref={button} type="button" class="card-to-current" title={label} aria-label={label} aria-controls="card-chapters" onClick={() => box.current && showCurrent(box.current, true)}>
      {outside === index && title ? (
        <span class="card-current-title" aria-hidden="true"><Icon name="play" />{title}</span>
      ) : (
        <span class="card-chapter-track" aria-hidden="true" style={`--chapters:${total};--position:${index + 1}`} />
      )}
      <Icon name="target" />
      {position}
    </button>
  );
}

export function CardChapters({ chapters, current, keyStarts, partial, onSeek, onSource }: {
  readonly chapters: readonly ChapterItem[];
  readonly current: number | null;
  readonly keyStarts: readonly number[];
  readonly partial: boolean;
  readonly onSeek: (atSec: number) => void;
  readonly onSource: (at: number) => void;
}) {
  const [expanded, setExpanded] = useState<number[]>([]);
  const longList = cardRows(chapters, false).length < chapters.length;
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = box.current;
    const row = list?.querySelector<HTMLElement>('.chapter[aria-current="true"]');
    const body = list?.closest<HTMLElement>(".card-body");
    if (!list || !row || !body) return;
    // 换章后定位一次。用户翻到别处，章序已经改成返回入口时，调整宽度不把人拉回去。
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first || !body.querySelector(".card-current-title")) showCurrent(list, false);
      first = false;
    });
    observer.observe(list);
    observer.observe(row);
    observer.observe(body);
    return () => observer.disconnect();
  }, [current, longList, chapters.length]);
  const hasSummaries = chapters.some((chapter) => chapter.summary);
  const list = (
    <ChapterList chapters={chapters} currentIndex={current} keyStarts={keyStarts} partial={partial} heading={hasSummaries || longList} onSeek={onSeek}
      expanded={expanded}
      onToggle={(index) => setExpanded((open) => open.includes(index) ? open.filter((id) => id !== index) : [...open, index])}
      renderDetail={(chapter) => (
        <button type="button" class="reader-button reader-view-source" onClick={() => onSource(chapter.startSec)}>
          <Icon name="transcript" />{readerText().seeSource}
        </button>
      )}
    />
  );
  if (!longList) return <div ref={box}>{list}</div>;
  const playing = current !== null ? chapters[current] : undefined;
  return (
    <div>
      <div class="card-chapters" id="card-chapters" ref={box}>{list}</div>
      <div class="card-chapter-count">
        {playing && current !== null ? (
          <ChapterProgress box={box} index={current} title={playing.title} total={chapters.length} />
        ) : cardText().chapterCount(chapters.length)}
      </div>
    </div>
  );
}

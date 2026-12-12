// 卡片上的章节列表（PRD 第 6.5 节）：章节多时整份都在，列表固定露出前几章那么高、下一章露出大半并淡出，其余在列表里滚动，
// 底下写共几章；章节少时全露。看后面的章节时卡片不变高，播放页右栏不重排。滚到底以后滚轮接着往外滚，不拦着：右栏是常用滚轮翻推荐的地方。
// 高度按前几章实际排出来的高度量，标题换行、字号、卡片宽窄变了重新量。
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { ChapterList, type ChapterItem } from "../shared/ui/chapter-list.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { CARD_ROWS, cardRows } from "./rows.ts";
import { cardText } from "./text.ts";

/** 下一章露出它自己多高的几成：淡出的下沿落在它身上，看得出下面还有。 */
const PEEK = 0.7;

// 只移动卡片内部的两层滚动区。scrollIntoView 还会移动外面的播放页，把视频滚出视口。
function revealChapter(box: HTMLElement, row: HTMLElement, fade: number): void {
  const area = box.getBoundingClientRect();
  const item = row.getBoundingClientRect();
  if (area.height <= 0 || item.height <= 0) return;
  if (item.top >= area.top && item.bottom <= area.bottom - fade) return;
  // 下一章落在淡出区时把它移到中间，给后面几章留出位置。过高的标题先露出开头。
  box.scrollTop += item.top - area.top - Math.max(0, (area.height - fade - item.height) / 2);
}

// 点击章序只找回目录中的当前章。自动跟随时保留用户用键盘选中的位置。
function showCurrent(list: HTMLElement, manual: boolean): void {
  const row = list.querySelector<HTMLElement>('.chapter[aria-current="true"]');
  const body = list.closest<HTMLElement>(".card-body");
  if (!row || !body) return;
  const focus = document.activeElement;
  const jump = body.querySelector<HTMLElement>(".card-to-current");
  if (!manual && focus && focus !== jump && body.contains(focus) && !row.contains(focus) && focus.matches(":focus-visible")) return;
  if (list.scrollHeight > list.clientHeight) {
    const fade = 2 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    revealChapter(list, row, fade);
  }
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
    // 以正文为根，同时计入内层目录的裁切，底部留出按钮的位置。容许像素取整带来的微小误差。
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

export function CardChapters({ chapters, current, keyStarts, partial, onSeek }: {
  readonly chapters: readonly ChapterItem[];
  readonly current: number | null;
  readonly keyStarts: readonly number[];
  readonly partial: boolean;
  readonly onSeek: (atSec: number) => void;
}) {
  const scrolls = cardRows(chapters, false).length < chapters.length;
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [atEnd, setAtEnd] = useState(false);
  useLayoutEffect(() => {
    const node = box.current;
    if (!scrolls || !node) return;
    const measure = (): void => {
      const next = node.querySelectorAll<HTMLElement>(".chapter")[CARD_ROWS];
      if (!next) return;
      const top = next.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop;
      setHeight(Math.round(top + next.offsetHeight * PEEK));
      setAtEnd(node.scrollTop + node.clientHeight >= node.scrollHeight - 1);
    };
    measure();
    const content = node.firstElementChild;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, [scrolls, chapters.length]);
  useLayoutEffect(() => {
    const list = box.current;
    const row = list?.querySelector<HTMLElement>('.chapter[aria-current="true"]');
    const body = list?.closest<HTMLElement>(".card-body");
    if (!list || !row || !body) return;
    // 首次观察也会回调，和之后的尺寸变化共用一次定位，避免紧接着把用户刚翻到的位置拉回。
    const observer = new ResizeObserver(() => showCurrent(list, false));
    observer.observe(list);
    observer.observe(row);
    observer.observe(body);
    return () => observer.disconnect();
  }, [current, scrolls, height, chapters.length]);
  const list = <ChapterList chapters={chapters} currentIndex={current} keyStarts={keyStarts} partial={partial} heading={false} onSeek={onSeek} />;
  if (!scrolls) return <div ref={box}>{list}</div>;
  const playing = current !== null ? chapters[current] : undefined;
  return (
    <div>
      <div
        class="card-chapter-scroll"
        id="card-chapters"
        ref={box}
        data-end={atEnd ? "" : undefined}
        style={height === null ? undefined : { maxHeight: `${height}px` }}
        onScroll={(event) => {
          const node = event.currentTarget;
          setAtEnd(node.scrollTop + node.clientHeight >= node.scrollHeight - 1);
        }}
      >
        {list}
      </div>
      <div class="card-chapter-count">
        {playing && current !== null ? (
          <ChapterProgress box={box} index={current} title={playing.title} total={chapters.length} />
        ) : cardText().chapterCount(chapters.length)}
      </div>
    </div>
  );
}

// 章节列表：时间是单独的按钮（跳到这一章），章节名展开要点和字幕。重点章节读屏在章节名前读一次「重点」。
// 重点画出来的样子由主题样式表定：同一份标记里带着各套主题要用的钩子（时间前的小播放键、章节名后的「重点」标签、
// 章节名下面按时长画的时长条），样式表决定这一套显示哪个，都不进读屏。
// 展开的内容由页面给；不给就只是一行时间加章节名。展开收起有高度过渡，收着的章节不算内容。
import type { ComponentChildren } from "preact";
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { MatchSegment } from "../../../core/highlight.ts";
import { formatDuration } from "../../../core/transcript/seconds.ts";
import { sharedText } from "../text.ts";
import { uiLang } from "../ui-lang.ts";
import { chapterHeading, chapterLengths, chapterMatches, keyDuration, keyFlags, knownLength, lengthShares, totalLengthText } from "./chapters.ts";
import { Button } from "./button.tsx";
import { useChapterNavigation } from "./chapter-navigation.ts";
import { Collapse } from "./collapse.tsx";
import { Icon } from "./icon.tsx";

const highlighted = (parts: readonly MatchSegment[]) => parts.map((part, index) => part.hit ? <mark key={index}>{part.text}</mark> : part.text);

export interface ChapterItem {
  readonly startSec: number;
  readonly title: string;
  /** 速读连读只显示已有的章节摘要，原文和金句仍按章展开。 */
  readonly summary?: string;
  readonly notice?: string;
  /** 这一章在哪结束。不给就到下一章开始，最后一章到视频结束。 */
  readonly endSec?: number;
}

interface ReadingSelection {
  readonly target: number;
  readonly indices: readonly number[];
  readonly section: (index: number) => string | undefined;
  readonly mode: string;
  readonly caption: string;
  readonly excerpt: (index: number) => ComponentChildren;
}

export interface ChapterListProps {
  /** 速读按时间选出的原始下标。搜索时暂时显示全部范围。 */
  readonly reading?: ReadingSelection | undefined;
  readonly chapters: readonly ChapterItem[];
  readonly keyStarts?: readonly number[] | undefined;
  /** 每一章旁边多写的一句小字（比如评论区的标记），和章节一一对应；没有的是 null。 */
  readonly notes?: readonly (string | null)[] | undefined;
  /** 视频总时长（秒）。知道的话小标题旁边写全长，最后一章的时长也按它算。 */
  readonly totalSec?: number | null | undefined;
  /** 目录不完整时保留原片总时长和时间点，不从相邻的起点推算每章时长。 */
  readonly partial?: boolean;
  /** 展开着的章节序号。 */
  readonly expanded?: readonly number[];
  readonly onToggle?: (index: number) => void;
  readonly onSeek?: (startSec: number) => void;
  /** 悬停或当前章节的序号。 */
  readonly focusIndex?: number | null;
  /** 实际播放到的章节。鼠标悬停不改变它。 */
  readonly currentIndex?: number | null;
  readonly onHover?: (index: number | null) => void;
  readonly renderDetail?: (chapter: ChapterItem, index: number) => ComponentChildren;
  /** 显示章节小标题和阅读范围。 */
  readonly heading?: boolean;
}

export function ChapterList({ reading, chapters, keyStarts, notes, totalSec, partial = false, expanded = [], onToggle, onSeek, focusIndex = null, currentIndex, onHover, renderDetail, heading = true }: ChapterListProps) {
  const id = useId();
  const t = sharedText();
  const [onlyKeys, setOnlyKeys] = useState(false);
  const [allDigest, setAllDigest] = useState(false);
  const [keyDigest, setKeyDigest] = useState(true);
  const [query, setQuery] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const navigation = useChapterNavigation();
  const keys = keyFlags(chapters, keyStarts);
  const keyCount = keys.filter(Boolean).length;
  // 卡片始终保留完整的播放顺序。速读只在有部分重点时提供筛选；两种阅读范围各自保留摘要开关。
  const hasSummaries = heading && chapters.some((chapter) => chapter.summary);
  const canFilter = hasSummaries && keyCount > 0 && keyCount < chapters.length;
  // 搜索覆盖全部章节，关闭后回到原来选中的范围，卡片不受影响。
  const canSearch = heading && chapters.length > 6;
  // 用户改换阅读时长时退出搜索，保留不限时的重点筛选和展开状态。
  useLayoutEffect(() => { setQuery(null); }, [reading?.target]);
  const searching = canSearch && query !== null;
  const matches = searching ? chapterMatches(chapters, query) : null;
  const found = matches?.filter(Boolean).length ?? chapters.length;
  const timed = searching ? undefined : reading;
  const filtered = !reading && canFilter && onlyKeys && !searching;
  useLayoutEffect(() => {
    if (searching) input.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) button.current?.focus({ preventScroll: true });
    restoreFocus.current = false;
    if (!canSearch) setQuery(null);
  }, [searching, canSearch]);
  const closeSearch = () => {
    navigation.closeSearch();
    restoreFocus.current = true;
    setQuery(null);
  };
  const canRead = filtered ? chapters.some((chapter, index) => keys[index] && chapter.summary) : hasSummaries;
  const digest = Boolean(timed) || (canRead && (matches !== null || (filtered ? keyDigest : allDigest)));
  const setDigest = filtered ? setKeyDigest : setAllDigest;
  const chooseRange = (keysOnly: boolean) => {
    if (filtered === keysOnly) return;
    navigation.firstResult();
    setOnlyKeys(keysOnly);
  };
  const duration = canFilter && !partial ? keyDuration(chapters, keys, totalSec) : null;
  const time = duration !== null && duration >= 1 ? formatDuration(duration) : null;
  const shares = partial ? [] : lengthShares(chapterLengths(chapters, totalSec));
  // 时间这一列按最长的时间定宽，章节名才对得齐。
  const timeChars = Math.max(4, ...chapters.map((chapter) => formatDuration(chapter.startSec).length));
  return (
    <section class="chapters" aria-labelledby={heading ? `${id}-heading` : undefined} aria-label={heading ? undefined : t.chapters.label}>
      {heading ? (
        <div ref={navigation.head} class="chapters-head" data-timed={timed ? "" : undefined} data-long={canSearch ? "" : undefined}>
          <h2 class={timed || canFilter || searching ? "sr-only" : "section-title"} id={`${id}-heading`}>
            {chapterHeading(chapters.length, keyCount, uiLang.value)}
          </h2>
          {searching ? (
            <div class="search-row chapter-search" role="search" aria-label={t.chapters.search}>
              <input
                ref={input} class="search-input" type="search" value={query} autocomplete="off" spellcheck={false}
                placeholder={t.chapters.searchHint} aria-label={t.chapters.search} aria-controls={`${id}-list`}
                onInput={(event) => {
                  if (event.currentTarget.value === query) return;
                  navigation.firstResult();
                  setQuery(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Escape" || event.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  closeSearch();
                }}
              />
              <span role="status" class="search-count" aria-label={t.chapters.found(found, chapters.length)}>{found}/{chapters.length}</span>
              <Button variant="text" onClick={closeSearch}>{t.close}</Button>
            </div>
          ) : timed ? (
            <span class="reading-estimate" role="status"><span class="reading-mode">{timed.mode} · </span>{timed.caption}</span>
          ) : canFilter ? (
            <div class="chapter-range" role="group" aria-label={t.chapters.label}>
              <button type="button" class="chapter-all-filter" aria-pressed={!filtered} aria-controls={`${id}-list`} onClick={() => chooseRange(false)}>
                {t.chapters.all(chapters.length)}
              </button>
              <button
                type="button"
                class="chapter-key-filter"
                aria-pressed={filtered}
                aria-controls={`${id}-list`}
                aria-label={time ? `${t.chapters.highlights(keyCount)} · ${t.chapters.footage(time)}` : undefined}
                title={time ? t.chapters.footage(time) : undefined}
                onClick={() => chooseRange(true)}
              >
                {t.chapters.highlights(keyCount)}
                {time ? <span aria-hidden="true">{` · ${t.chapters.original} ${time}`}</span> : null}
              </button>
            </div>
          ) : null}
          {!searching && !timed && knownLength(totalSec) ? <span class="chapters-total">{totalLengthText(formatDuration(totalSec), uiLang.value)}</span> : null}
          {!searching && ((!timed && canRead) || canSearch) ? (
            <div class="chapter-tools">
              {!timed && canRead ? (
                <button type="button" class="chapter-digest-toggle" aria-expanded={digest} aria-controls={`${id}-list`} onClick={() => { navigation.keepChapter(); setDigest(!digest); }}>
                  {digest ? t.chapters.titles : t.chapters.digest}
                </button>
              ) : null}
              {canSearch ? (
                <button type="button" ref={button} class="icon-button chapter-search-toggle" title={t.chapters.search} aria-label={t.chapters.search} onClick={() => { navigation.beginSearch(); setQuery(""); }}>
                  <Icon name="search" />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {matches && !found ? <p class="empty-line chapter-search-empty">{t.chapters.empty}</p> : null}
      <ol id={`${id}-list`} data-reading={timed?.target} class="chapter-list" data-searching={searching ? "" : undefined} style={`--time-ch:${timeChars}`} onMouseLeave={onHover ? () => onHover(null) : undefined}>
        {(timed?.indices ?? chapters.map((_, i) => i)).map((index) => {
          // 分组和搜索保留原始下标，评论、金句和原文边界仍按完整目录索引。
          const chapter = chapters[index]!;
          const section = timed?.section(index);
          const match = matches?.[index];
          if ((filtered && !keys[index]) || (matches && !match)) return null;
          const open = expanded.includes(index);
          const detailId = `${id}-detail-${index}`;
          const time = formatDuration(chapter.startSec);
          const key = keys[index] === true;
          const notice = chapter.notice ? <p class="coverage-note">{chapter.notice}</p> : null;
          const name = (
            <>
              <span class="chapter-label">
                {key ? <span class="sr-only">{`${t.chapters.key} `}</span> : null}
                <span class="chapter-name">{match ? highlighted(match.title) : chapter.title}</span>
                {key ? (
                  <span class="key-tag" aria-hidden="true">
                    {t.chapters.key}
                  </span>
                ) : null}
                {notes?.[index] ? <span class="chapter-note">{notes[index]}</span> : null}
              </span>
              <span class="chapter-span" aria-hidden="true" style={`--share:${(shares[index] ?? 0).toFixed(4)}`} />
            </>
          );
          return (
            <li
              key={index}
              class="chapter"
              data-index={index}
              aria-current={currentIndex === index ? "true" : undefined}
              data-key={key ? "true" : undefined}
              data-focus={focusIndex === index ? "true" : undefined}
              onMouseEnter={onHover ? () => onHover(index) : undefined}
            >
              {section ? <h3 class="reading-section">{section}</h3> : null}
              <div class="chapter-row">
                <span class="key-play" aria-hidden="true">
                  {key ? <Icon name="play" /> : null}
                </span>
                <button type="button" class="chapter-time" aria-label={t.jumpTo(time)} onClick={onSeek ? () => onSeek(chapter.startSec) : undefined}>
                  {time}
                </button>
                {renderDetail ? (
                  <button type="button" class="chapter-toggle" aria-expanded={open} aria-controls={open ? detailId : undefined} onClick={onToggle ? () => onToggle(index) : undefined}>
                    {name}
                  </button>
                ) : (
                  <span class="chapter-title">{name}</span>
                )}
              </div>
              {digest && chapter.summary ? <div class="chapter-detail chapter-digest">{notice}<p class="chapter-summary">{match ? highlighted(match.summary) : chapter.summary}</p></div> : null}
              {timed && !open ? timed.excerpt(index) : null}
              {renderDetail ? (
                <Collapse open={open}>
                  {() => (
                    <div class="chapter-detail" id={detailId}>
                      {!digest && notice}
                      {!digest && chapter.summary ? <p class="chapter-summary">{chapter.summary}</p> : null}
                      {renderDetail(chapter, index)}
                    </div>
                  )}
                </Collapse>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

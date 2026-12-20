// 官方总结完整保留原文。卡片初次只显示三行，实际被裁切才提供展开操作。
import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { LearningAnalysis } from "../../core/notes/records.ts";
import type { OutlineSection } from "../../core/transcript/outline.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import type { OfficialSummaryView } from "../../shared/messages/transcript.ts";
import { sharedText } from "../shared/text.ts";
import { cardRows } from "./rows.ts";
import { cardText } from "./text.ts";

const validTime = (atSec: number | null): atSec is number => atSec !== null && Number.isFinite(atSec) && atSec >= 0;

/** 时间这一列按最长的那个时间定宽，后面的标题才对得齐。 */
const timeColumn = (times: readonly (number | null)[]): string => `--time-ch:${Math.max(4, ...times.map((at) => (validTime(at) ? formatDuration(at).length : 0)))}`;

function TimeCell({ atSec, onSeek }: { readonly atSec: number | null; readonly onSeek: (atSec: number) => void }) {
  return (
    <>
      {validTime(atSec) ? (
        <button type="button" class="chapter-time" aria-label={sharedText().jumpTo(formatDuration(atSec))} onClick={() => onSeek(atSec)}>
          {formatDuration(atSec)}
        </button>
      ) : (
        <span class="chapter-time" aria-hidden="true">{"\u00a0"}</span>
      )}
    </>
  );
}

function OutlineItem({ part, index, onSeek }: { readonly part: OutlineSection; readonly index: number; readonly onSeek: (atSec: number) => void }) {
  const title = part.title.trim() || cardText().section(index + 1);
  const points = part.points.filter((point) => point.content.trim());
  return (
    <li class="outline-item chapter-row">
      <TimeCell atSec={part.timestamp} onSeek={onSeek} />
      {points.length ? (
        <details class="outline-details">
          <summary class="outline-title">{title}</summary>
          <ul class="points chapter-list">
            {points.map((point, at) => (
              <li key={at} class="point chapter-row">
                <TimeCell atSec={point.timestamp} onSeek={onSeek} />
                <span>{point.content.trim()}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <span class="outline-title">{title}</span>
      )}
    </li>
  );
}

function More({ open, label, onToggle, id }: { readonly open: boolean; readonly label: string; readonly onToggle: () => void; readonly id?: string }) {
  return (
    <button type="button" class="card-more" id={id} aria-expanded={open} onClick={onToggle}>
      {open ? cardText().less : label}
    </button>
  );
}

/**
 * 只露三行的正文底下是不是真的藏着字。量出来的，不按字数猜：同样的字数，字号大、卡片窄时三行就放不下。
 * 字号或宽度变了重新量。watch 变了（换了正文、展开收起）也重新量。
 */
function useClipped(watch: string): [RefObject<HTMLParagraphElement>, boolean] {
  const ref = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return setClipped(false);
    const measure = (): void => setClipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [watch]);
  return [ref, clipped];
}

/**
 * 官方总结的正文和提纲。limited 时正文只露三行、提纲只露前几段；给了 onToggleAll，有藏起来的（或者已经展开）时下面摆「展开全部」。
 */
export function OfficialBody({ official, chapters, limited, onSeek, onToggleAll }: { readonly official: OfficialSummaryView; readonly chapters?: LearningAnalysis["chapters"]; readonly limited: boolean; readonly onSeek: (atSec: number) => void; readonly onToggleAll?: () => void }) {
  const summary = official.summary.trim();
  const outline = cardRows(official.outline, !limited);
  const times = chapters?.length
    ? chapters.map((chapter) => chapter.timestampSeconds)
    : official.outline.flatMap((part) => [part.timestamp, ...part.points.map((point) => point.timestamp)]);
  const outlineCut = cardRows(official.outline, false).length < official.outline.length;
  const [reading, clipped] = useClipped(`${limited}:${summary}`);
  return (
    <>
      {summary ? (
        <p class="card-reading" ref={reading} data-clamp={limited ? "true" : undefined}>
          {summary}
        </p>
      ) : null}
      {outline.length ? (
        <ol class="outline chapter-list" style={timeColumn(times)}>
          {outline.map((part, index) => (
            <OutlineItem key={index} part={part} index={index} onSeek={onSeek} />
          ))}
        </ol>
      ) : null}
      {onToggleAll && (!limited || outlineCut || clipped) ? <More open={!limited} label={outlineCut ? cardText().showAllSections(official.outline.length) : cardText().showAll} onToggle={onToggleAll} /> : null}
    </>
  );
}

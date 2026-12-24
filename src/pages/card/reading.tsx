// 限时只改变本次观看的显示。摘录始终标明来自概览还是能在同版字幕里找到的原句。
import { useMemo } from "preact/hooks";
import { groupQuotesIntoChapters, type QuotePart } from "../../core/ai/chunking.ts";
import { keyChapterStarts } from "../../core/ai/verdict.ts";
import type { LearningAnalysis } from "../../core/notes/records.ts";
import { chapterTranscript } from "../../core/transcript/lines.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";
import { trimmedOrEmpty } from "../../shared/guards.ts";
import { readingText } from "../shared/reading-text.ts";
import { selectReading } from "../shared/ui/reading-plan.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { chapterChecks } from "../sidepanel/reading-checks.ts";
import type { ReadingTime } from "../sidepanel/reading-time.ts";
import { CardChapters } from "./chapters.tsx";
import type { Reader } from "./reader.ts";
import { readerText } from "./reader-text.ts";
import { chaptersInOrder } from "./rows.ts";

export interface ReadingContext {
  readonly time: ReadingTime;
  readonly title: string;
  readonly reader: Reader | null;
  readonly basis: string | null;
  readonly showAll: () => void;
}

interface Props {
  analysis: LearningAnalysis;
  context: ReadingContext;
  partial: boolean;
  current: number | null;
  onSeek: (at: number) => void;
  onSource: (at: number) => void;
}

const EMPTY: readonly TranscriptSegment[] = [];

function Passage({ line, verified, reader, onSource }: {
  line: QuotePart;
  verified: boolean;
  reader: Reader | null;
  onSource: (at: number) => void;
}) {
  const t = readingText();
  const words = readerText();
  const at = formatDuration(line.timestampSeconds);
  return (
    <div class="reading-source card-excerpt">
      <span class="reading-source-label">{verified ? t.sourceText : t.savedQuote}</span>
      <p>{line.quote}</p>
      {reader ? (
        <div class="reader-row">
          <button type="button" class="reader-button" aria-label={words.excerptAt(at)}
            onClick={() => onSource(line.timestampSeconds)}><Icon name="transcript" />{at}</button>
          <button type="button" class="reader-button" onClick={() => {
            reader.takeNote(Math.floor(line.timestampSeconds), line.quote);
            document.getElementById("tab-notes")?.focus({ preventScroll: true });
          }}><Icon name="note" />{words.save}</button>
        </div>
      ) : null}
    </div>
  );
}

export function CardReading({ analysis, context, partial, current, onSeek, onSource }: Props) {
  const { time, reader, basis, title, showAll } = context;
  const t = readingText();
  const source = reader?.transcript.value;
  const matched = !!source && !source.subtitleMismatch && !partial && !!basis && source.transcript.ref.fingerprint === basis;
  const segments = useMemo(() => {
    if (!matched) return EMPTY;
    const { segments, cues } = source.transcript;
    return chapterTranscript(segments, cues, analysis.chapters);
  }, [matched, source, analysis]);
  const starts = useMemo(() => keyChapterStarts(analysis), [analysis]);
  const { entries, groups, orphans } = useMemo(() => {
    const topics = chaptersInOrder(analysis).map((row) => ({
      ...row, title: row.title || formatDuration(row.startSec), summary: row.summary ?? "",
    }));
    const checks = chapterChecks(topics, segments, matched);
    const entries = topics.map((topic, i) => {
      const check = checks[i];
      if (!check) return topic;
      return { ...topic, notice: check === "timings" ? t.checkTimings : t.checkFigure(check.claim, check.source) };
    });
    const quotes = (analysis.keyQuotes ?? []).filter((q) => trimmedOrEmpty(q.quote) && Number.isFinite(q.timestampSeconds) && q.timestampSeconds >= 0);
    const { grouped, orphans } = groupQuotesIntoChapters(topics.map((row) => ({ timestampSeconds: row.startSec })), quotes);
    return { entries, groups: grouped.map((group) => group.quotes), orphans };
  }, [analysis, segments, matched, t]);

  // 选读计划不随播放进度重算。只有十分钟档需要从已经核对过的字幕取摘录。
  const reading = useMemo(() => selectReading({
    time, analysis, videoTitle: title, chapters: entries, groups, segments, matching: matched, starts, t,
    render: (line) => <Passage line={line} verified={line.source === "transcript"} reader={reader} onSource={onSource} />,
  }), [time, analysis, title, entries, groups, segments, matched, starts, t, reader, onSource]);
  const excerpts = (items: readonly QuotePart[] | undefined) => items?.map((line, index) =>
    <Passage key={index} line={line} verified={false} reader={reader} onSource={onSource} />);
  return (
    <>
      {entries.length ? (
        <CardChapters chapters={entries} current={current} keyStarts={starts} partial={partial} onSeek={onSeek} onSource={onSource}
          reading={reading} showAll={showAll} excerpts={(index) => excerpts(groups[index])} />
      ) : null}
      {!time && orphans.length > 0 ? (
        <details class="reader-history card-quotes">
          <summary>{readerText().otherExcerpts(orphans.length)}</summary>
          {excerpts(orphans)}
        </details>
      ) : null}
    </>
  );
}

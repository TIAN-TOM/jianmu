import {unlockPanel} from "./unlock.ts";
import {keyText} from "../shared/key-text.ts";
// 速读：一句话结论在最上面，然后是模型生成的章节，每章展开看要点、金句和这一段的字幕，再是 B 站的官方总结和 UP 主分段。
// 还没有概览时先摆官方总结和 UP 主分段，下面是「生成概览」和字幕。长视频边生成边显示，能停止、补上缺的部分、重新生成；
// 没有结论时可以只用官方总结写一句。换过字幕时，依据旧字幕写的结论和章节标「基于旧字幕」，不删不改。
// AI 服务没设置好时，「生成概览」的位置是一个去设置页的主按钮，按缺什么写；本窗口全部生成这时不摆。
// 「导出学习稿」有东西可导才摆。YouTube 上还没读到字幕时「生成概览」照样能点：先经视频页读字幕（和卡片同一条路），读完接着生成，
// 生成完把读到的字幕摆出来；只想看字幕的照旧点下面的「读取字幕」（开发者本人 2026-11-25 定）。
import { groupQuotesIntoChapters, type ChapterPart, type QuotePart } from "../../core/ai/chunking.ts";
import { keyChapterStarts } from "../../core/ai/verdict.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import { overviewWasShortened, type LearningAnalysis } from "../../core/notes/records.ts";
import { partialChapters } from "../shared/ui/chapters.ts";
import { breaksToShow, lineBreaks, splitRuns } from "../../core/transcript/lines.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";
import { trimmedOrEmpty } from "../../shared/guards.ts";
import type { CueView } from "../../shared/messages/transcript.ts";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Button } from "../shared/ui/button.tsx";
import { chapterChecks, contrastingChapter, missingPercent } from "./reading-checks.ts";
import { readingExcerpts } from "./reading-excerpts.ts";
import { readingLead, readingPlan, type ReadingTime } from "./reading-time.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { ChapterList } from "../shared/ui/chapter-list.tsx";
import { CommentBlock, commentNotes, commentViewOfVerdict } from "../shared/ui/comment-block.tsx";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import { CoverageLine, StaleTranscriptLine, VerdictBlock } from "../shared/ui/verdict-block.tsx";
import { staleOverviewMarks, type BasisSource } from "../shared/ui/verdict.ts";
import { BatchBar, BatchStart } from "./batch-bar.tsx";
import { downloadFile } from "../shared/download.ts";
import { learningExport } from "./files.ts";
import { CreatorChapters, OfficialSummary } from "./guides.tsx";
import type { Panel } from "./panel.ts";
import { segmentsBetween } from "./reading.ts";
import { readsFirst } from "./generate-read.ts";
import { readsOnClick } from "./transcript.ts";
import { SettingsExit } from "./settings-exit.tsx";
import { TranscriptTab } from "./transcript-tab.tsx";
import { needsSetup, setupAction, setupReason } from "../shared/config.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { sharedText } from "../shared/text.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { noteStored, panelText } from "./text.ts";

const BASIS: readonly BasisSource[] = ["transcript", "official-summary", "title-description", "legacy-unknown"];

const NO_SEGMENTS: readonly TranscriptSegment[] = [];
const NO_CUES: readonly CueView[] = [];

function Quote({ panel, quote }: { readonly panel: Panel; readonly quote: QuotePart }) {
  const [saved, setSaved] = useState(false);
  const t = panelText().skim;
  return (
    <li class="quote">
      <button type="button" class="stamp" aria-label={sharedText().jumpTo(formatDuration(quote.timestampSeconds))} onClick={() => void panel.seek(quote.timestampSeconds)}>
        {formatDuration(quote.timestampSeconds)}
      </button>
      <span class="quote-text">{quote.quote}</span>
      <Button
        variant="text"
        disabled={saved}
        onClick={() =>
          void panel.notes.save(quote.timestampSeconds, quote.quote).then((result) => {
            setSaved(noteStored(result));
            panel.say(result);
          })
        }
      >
        {saved ? t.savedNote : t.saveAsNote}
      </Button>
    </li>
  );
}

function ChapterTranscript({ panel, segments, breaks }: { readonly panel: Panel; readonly segments: readonly TranscriptSegment[]; readonly breaks: ReadonlyMap<string, readonly number[]> }) {
  if (segments.length === 0) return null;
  return (
    <ol class="chapter-cues" aria-label={panelText().skim.chapterCues}>
      {segments.map((segment) => (
        <li key={segment.id} class="chapter-cue">
          <button type="button" class="stamp" aria-label={sharedText().jumpTo(formatDuration(segment.start))} onClick={() => void panel.seek(segment.start)}>
            {formatDuration(segment.start)}
          </button>
          <span class="chapter-cue-text">
            {splitRuns([{ text: segment.text }], breaksToShow(segment, breaks)).map((line, index) => (
              <span key={index} class="cue-line">
                {line.map((run) => run.text).join("")}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}

// 评论区那一块（PRD F23）：关掉开关的构建里连同组件和文案一起裁掉。
const Comments = FEATURE_COMMENTS ? CommentBlock : null;
const notesOf = FEATURE_COMMENTS ? commentNotes : null;
const commentsOf = FEATURE_COMMENTS ? commentViewOfVerdict : null;

function loadedPage(video: VideoKey | null, tabId: number | null) {
  return video && tabId !== null && readsOnClick(video) ? { commentTabId: tabId } : undefined;
}

const pageForComments = FEATURE_COMMENTS ? loadedPage : null;

function ReadingPicker({ time, choose }: { readonly time: ReadingTime; readonly choose: (seconds: ReadingTime) => void }) {
  const t = panelText().skim;
  const options = [[30, t.shortRead], [180, t.mediumRead], [600, t.deepRead], [0, t.fullRead]] as const;
  return (
    <div class="reading-time" role="group" aria-label={t.readingTime} title={t.timingHint}>
      <span class="reading-label"><Icon name="task" />{t.readingTime}</span>
      <div class="reading-options">
        {options.map(([seconds, label]) => (
          <button type="button" key={seconds} aria-pressed={seconds === time} onClick={() => choose(seconds)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Chapters({
  panel,
  time,
  analysis,
  partial,
  matching,
  videoTitle,
  segments,
  cues,
  totalSec,
}: {
  readonly panel: Panel;
  readonly analysis: LearningAnalysis;
  readonly time: ReadingTime;
  readonly partial: boolean;
  readonly matching: boolean;
  readonly videoTitle: string;
  readonly segments: readonly TranscriptSegment[];
  readonly cues: readonly CueView[];
  readonly totalSec: number | undefined;
}) {
  const breaks = useMemo(() => lineBreaks(segments, cues), [segments, cues]);
  const [expanded, setExpanded] = useState<readonly number[]>([]);
  const [opened, setOpened] = useState<{ time: ReadingTime; items: readonly number[] }>({ time: 0, items: [] });
  const visible = time ? (time === opened.time ? opened.items : []) : expanded;
  const toggle = (index: number) => {
    const items = visible.includes(index) ? visible.filter((item) => item !== index) : [...visible, index];
    if (time) setOpened({ time, items });
    else setExpanded(items);
  };
  const chapters = (analysis.chapters ?? []).filter((chapter): chapter is ChapterPart => Number.isFinite(chapter.timestampSeconds));
  const quotes = (analysis.keyQuotes ?? []).filter((quote) => trimmedOrEmpty(quote.quote));
  const { grouped, orphans: loose } = groupQuotesIntoChapters(chapters, quotes);
  const groups = grouped.map((group) => group.quotes);
  const starts = keyChapterStarts(analysis);
  const topics = chapters.map((chapter) => ({
    startSec: chapter.timestampSeconds,
    title: trimmedOrEmpty(chapter.title) || formatDuration(chapter.timestampSeconds),
    summary: trimmedOrEmpty(chapter.summary),
  }));
  const t = panelText().skim;
  const checks = useMemo(() => chapterChecks(topics, segments, matching && !partial), [analysis, segments, matching, partial]);
  const entries = topics.map((topic, i) => {
    const check = checks[i];
    if (!check) return topic;
    return { ...topic, notice: check === "timings" ? t.checkTimings : t.checkFigure(check.claim, check.source) };
  });
  const plan = useMemo(() => {
    if (!time) return null;
    const summary = trimmedOrEmpty(analysis.verdict?.summary);
    const detail = trimmedOrEmpty(analysis.verdict?.value);
    const lead = readingLead(summary, detail);
    const excerpts = time === 600 ? readingExcerpts(entries, groups, segments, matching && !partial) : [];
    const selection = readingPlan(entries.map((entry, i) => ({
      ...entry,
      key: starts.includes(entry.startSec),
      quote: excerpts[i]?.quote ?? "",
    })), lead, time, videoTitle);
    return { ...selection, excerpts };
  }, [analysis, time, videoTitle, matching, partial, segments, t]);
  const profile = plan?.profile ? t.profiles[plan.profile] : null;
  const comments = commentsOf?.(analysis.verdict) ?? null;
  const notes = notesOf && comments ? notesOf(comments, chapters.map((chapter) => chapter.timestampSeconds)) : undefined;
  return (
    <>
      {chapters.length > 0 ? (
        <ChapterList
          reading={plan ? {
            target: time,
            indices: plan.indices,
            section: (index) => {
              const section = plan.sections.get(index);
              if (section === "first" || section === "second" || section === "third") return profile?.[section];
              return section && t.sections[section];
            },
            mode: time === 30 ? t.brief : time === 180 ? profile?.label ?? t.overviewRead : t.chronology,
            caption: t.estimate(plan.seconds) + " · " + t.selection(plan.selected.size, entries.length),
            excerpt: (index) => {
              const quote = plan.excerpts[index];
              return quote && plan.quotes.has(index) ? (
                <div class="reading-source">
                  <span class="reading-source-label">{quote.source === "transcript" ? t.sourceText : t.savedQuote}</span>
                  <ul class="quotes reading-quote"><Quote panel={panel} quote={quote} /></ul>
                </div>
              ) : null;
            },
          } : undefined}
          keyStarts={starts}
          partial={partial}
          notes={notes}
          totalSec={totalSec}
          chapters={entries}
          expanded={visible}
          onToggle={toggle}
          onSeek={(at) => void panel.seek(at)}
          renderDetail={(_, index) => (
            <>
              {groups[index]?.length ? (
                <ul class="quotes">
                  {groups[index]?.map((quote) => <Quote key={quote.quote} panel={panel} quote={quote} />)}
                </ul>
              ) : null}
              <ChapterTranscript panel={panel} breaks={breaks} segments={segmentsBetween(segments, chapters[index]?.timestampSeconds ?? 0, chapters[index + 1]?.timestampSeconds ?? null)} />
            </>
          )}
        />
      ) : null}
      {!time && Comments && comments ? <Comments view={comments} /> : null}
      {!time && loose.length > 0 ? (
        <section class="guide" aria-label={panelText().skim.quotes}>
          <h2 class="section-title">{panelText().skim.quotes}</h2>
          <ul class="quotes">
            {loose.map((quote) => (
              <Quote key={quote.quote} panel={panel} quote={quote} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Verdict({
  panel,
  analysis,
  canOffer,
  failures,
  stale,
}: {
  readonly panel: Panel;
  readonly analysis: LearningAnalysis | null;
  readonly canOffer: boolean;
  readonly failures: number;
  readonly stale: boolean;
}) {
  const { verdictTask, task } = panel.overview.state.value;
  const p = panelText();
  const verdict = analysis?.verdict;
  const summary = trimmedOrEmpty(verdict?.summary);
  const source = trimmedOrEmpty(verdict?.source);
  // 这一屏上等过它（在写结论，或者还没有结论时在生成概览）：写好了进来时有「有结果了」那一下。
  const waited = useRef(false);
  if (verdictTask || (task && !summary)) waited.current = true;
  if (verdictTask) {
    return (
      <div class="progress-row" role="status">
        <span>{cardPanelText().overview.writingVerdict}</span>
        <Button variant="text" onClick={() => void panel.overview.cancel(verdictTask.id)}>
          {p.stop}
        </Button>
      </div>
    );
  }
  if (summary) {
    return (
      <VerdictBlock
        label={verdict?.verdict}
        text={summary}
        takeaway={trimmedOrEmpty(verdict?.value)}
        reason={trimmedOrEmpty(verdict?.reason)}
        criteria={verdict?.truncated === true ? undefined : verdict?.criteria}
        basis={BASIS.find((item) => item === source) ?? null}
        staleTranscript={stale}
        incomplete={failures > 0 || (verdict?.incomplete === true && !overviewWasShortened(analysis))}
        fresh={waited.current}
      />
    );
  }
  if (!canOffer) return null;
  return (
    <div class="verdict-offer">
      <Button onClick={() => void panel.overview.verdictFromOfficial()} note={p.skim.verdictFromOfficialNote}>
        {p.skim.verdictFromOfficial}
      </Button>
    </div>
  );
}

export function SkimView({ panel }: { readonly panel: Panel }) {
  const state = panel.overview.state.value;
  const transcript = panel.transcript.state.value;
  const config = panel.config.state.value;
  const ready = config.state === "checked" && config.view.ready;
  const view = transcript.state === "ready" ? transcript.view : null;
  const official = view?.official ?? (transcript.state === "failed" ? transcript.failure.official : undefined);
  const chapters = view?.chapters ?? (transcript.state === "failed" ? transcript.failure.chapters : undefined);
  const info = view?.info ?? (transcript.state === "failed" ? transcript.failure.info : undefined);
  const running = state.task;
  const analysis = running && state.preview ? state.preview.analysis : (state.saved?.analysis ?? null);
  const [readingTime, setReadingTime] = useState<ReadingTime>(0);
  const canChooseTime = !running && !state.verdictTask && Boolean(analysis?.chapters?.some((item) => Number.isFinite(item.timestampSeconds) && trimmedOrEmpty(item.summary)));
  const time = canChooseTime ? readingTime : 0;
  const failures = state.saved?.analysisFailures.length ?? 0;
  const hasChapters = Boolean(analysis?.chapters?.length);
  const hasOverview = Boolean(analysis && (hasChapters || analysis.keyQuotes?.length));
  const notReady = ready ? undefined : setupReason(config, uiLang.value);
  const setup = needsSetup(config);
  const locked = config.state==="checked" && config.view.missing==="locked";
  // YouTube 上本机还没有字幕：能代开文字稿面板的构建里，点「生成概览」先经视频页读字幕。
  const { tabId, video } = panel.follow.target.value;
  const readFirst = FEATURE_YOUTUBE_OPEN_PANEL ? readsFirst(transcript, tabId) : false;
  // 生成完以后从本机补字幕的那一步挂在侧边栏的状态上（generate-read.ts）：切到精读、这个视图卸掉了也照样补。
  const generate = (fresh: boolean): void => {
    if (!fresh && readFirst && tabId !== null) void panel.overview.generate(false, { tabId });
    else void panel.overview.generate(fresh, video === state.video ? pageForComments?.(video, tabId) : undefined);
  };
  const canGenerate = transcript.state === "ready" || (readFirst && panel.player.connected.value === true);
  const t = panelText().skim;
  const verdictShown = !state.verdictTask && trimmedOrEmpty(state.saved?.analysis.verdict?.summary) !== "";
  const stale = staleOverviewMarks(state.saved?.transcriptBasis, view?.transcript.ref.fingerprint, verdictShown);
  const fingerprint = view?.transcript.ref.fingerprint;
  const basis = state.saved?.transcriptBasis;
  const matching = Boolean(fingerprint && basis?.chapters === fingerprint);
  const partial = analysis ? partialChapters(analysis, failures, Boolean(running && state.preview)) : false;
  const checkLead = Boolean(matching && basis?.verdict === fingerprint && !partial && !running && !state.verdictTask);
  const percent = useMemo(() => analysis && view && checkLead ? missingPercent(analysis, view.transcript.segments, true) : "",
    [analysis, view?.transcript.segments, checkLead]);
  const contrast = useMemo(() => analysis && checkLead ? contrastingChapter(analysis) : undefined, [analysis, checkLead]);
  const seek = (at: number): void => void panel.seek(at);
  const guides = (
    <>
      <OfficialSummary official={official} onSeek={seek} loginExplained={transcript.state === "failed" && transcript.failure.code === "NEED_LOGIN"} />
      <CreatorChapters chapters={chapters} onSeek={seek} />
    </>
  );

  const material = {
    title: info?.title ?? "",
    author: info?.author ?? "",
    ...(state.video ? { videoKey: state.video } : {}),
    analysis: state.saved?.analysis ?? null,
    analysisFailures: state.saved?.analysisFailures ?? [],
    officialSummary: official?.status === "ok" ? official : null,
    creatorChapters: chapters ?? [],
  };
  const hasMaterial = useMemo(() => learningExport(material, "zh") !== null, [state.saved, official, chapters]);
  const notes = panel.notes.state.value;
  const open = panel.notesOpen.value;
  const videoRevision = panel.notes.videoRevision.value;
  const filtered = notes.scope !== "video" || !!notes.query;
  const [hasFilteredOutNotes, setHasFilteredOutNotes] = useState(false);
  const hasNotes = filtered ? hasFilteredOutNotes : notes.notes.length > 0;
  const [exporting, setExporting] = useState(false);
  // 没有导读或概览、抽屉又只列出筛选结果时，先看本视频的第一页，点导出才读全。
  useEffect(() => {
    if (!video || hasMaterial || !filtered || open) return;
    let stale = false;
    void panel.api.send("notes.list", { video }).then((reply) => {
      if (!stale) setHasFilteredOutNotes(reply.ok && reply.value.notes.length > 0);
    });
    return () => { stale = true; };
  }, [video, hasMaterial, videoRevision, filtered, open]);
  const exportLearning = async (): Promise<void> => {
    if (!video || state.video !== video || exporting) return;
    setExporting(true);
    const all = await panel.notes.complete(video);
    setExporting(false);
    if (panel.follow.target.peek().video !== video) return;
    if (!all) return panel.say(panelText().notes.exportFailed);
    const file = learningExport({ ...material, exportedAt: Date.now(), notes: all }, uiLang.peek());
    if (!file) return panel.say(t.nothingToExport);
    downloadFile(file.fileName, [file.markdown], "text/markdown;charset=utf-8");
  };

  return (
    <div class="overview skim">
      <BatchBar panel={panel} ready={ready} />
      {canChooseTime ? <ReadingPicker time={time} choose={setReadingTime} /> : null}
      <Verdict panel={panel} analysis={state.saved?.analysis ?? null} canOffer={ready && official?.status === "ok" && !running} failures={failures} stale={stale.verdict} />
      {contrast ? (
        <p class="coverage-note">
          {contrast.kind === "contrast" ? t.checkConclusion : t.checkCondition}{" "}
          <button type="button" class="stamp" aria-label={sharedText().jumpTo(formatDuration(contrast.at))} onClick={() => seek(contrast.at)}>
            {formatDuration(contrast.at)}
          </button>{" "}{contrast.title}
        </p>
      ) : null}
      {percent ? <p class="coverage-note">{t.checkPercent(percent)}</p> : null}
      {!running && analysis ? <CoverageLine analysis={analysis} /> : null}
      {running ? (
        <div class="progress-row" role="status">
          <span>{running.total > 0 ? t.generating(running.done, running.total) : running.message || t.generatingPlain}</span>
          <Button variant="text" onClick={() => void panel.overview.cancel(running.id)}>
            {t.stopGenerating}
          </Button>
        </div>
      ) : null}
      {state.error ? (
        <p class="error-line" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.error ? <ServiceSaid said={state.errorSaid} /> : null}
      {state.error ? <SettingsExit panel={panel} code={state.errorCode} /> : null}
      {state.result?.failedChunks ? <p class="note-line">{cardPanelText().overview.failedParts}</p> : null}
      {state.result?.saveFailed ? <p class="note-line">{t.saveFailed}</p> : null}
      {state.result?.canceled ? <p class="note-line">{t.canceled}</p> : null}
      {hasOverview ? null : guides}
      <section class="ai-overview" aria-label={t.overviewLabel}>
        {stale.chapters && hasOverview && !running ? <StaleTranscriptLine /> : null}
        {analysis && hasOverview ? (
          <Chapters
            panel={panel}
            time={time}
            videoTitle={info?.title ?? ""}
            analysis={analysis}
            matching={matching}
            partial={partial}
            segments={view?.transcript.segments ?? NO_SEGMENTS}
            cues={view?.transcript.cues ?? NO_CUES}
            totalSec={info?.durationSec}
          />
        ) : null}
        {/* 这个视频正在生成时，这排只留「本窗口全部生成」：别的视频照样能一起清点。 */}
        {state.loaded && (!running || (!setup && panel.batch.state.value.phase === "idle")) ? (
          <div class="state-actions overview-actions">
            {running ? null : locked && canGenerate && !hasOverview && !config.view.needsConsent ? (
              <Button variant="primary" disabled={panel.unlockBusy.value} onClick={()=>void unlockPanel(panel,()=>generate(false))}>{keyText(uiLang.value).generate}</Button>
            ) : setup && (locked || (transcript.state==="failed" && transcript.failure.code!=="NOT_CACHED")) ? null : setup ? (
              <Button variant={hasOverview ? "secondary" : "primary"} onClick={() => panel.openSettingsAt("ai-service")}>
                <Icon name="settings" />
                {setupAction(config, uiLang.value)}
              </Button>
            ) : hasChapters ? (
              <>
                {failures > 0 ? (
                  <Button onClick={() => void panel.overview.retryFailed()} disabled={!ready} {...(notReady ? { disabledReason: notReady } : {})}>
                    {cardPanelText().overview.retryFailed}
                  </Button>
                ) : null}
                <Button variant="text" onClick={() => generate(true)} disabled={!ready} {...(notReady ? { disabledReason: notReady } : {})}>
                  <Icon name="refresh" />
                  {cardPanelText().overview.regenerate}
                </Button>
              </>
            ) : (
              <Button variant="primary" onClick={() => generate(false)} disabled={!ready || !canGenerate} {...(notReady ? { disabledReason: notReady } : !canGenerate ? { disabledReason: t.needTranscript } : {})}>
                <Icon name="chapters" />
                {cardPanelText().overview.generate}
              </Button>
            )}
            {setup ? null : <BatchStart panel={panel} ready={ready} />}
            {!running && (hasMaterial || hasNotes) ? (
              <Button variant="text" note={t.exportScope} disabled={exporting} onClick={() => void exportLearning()}>
                <Icon name="download" />
                {t.exportStudy}
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>
      {hasOverview && !time ? guides : null}
      {!hasOverview && !running ? (
        <section class="skim-transcript" aria-label={t.transcriptLabel}>
          {/* 速读里的字幕不跟着播放滚动：不然整个侧边栏会被拉过结论和导读。 */}
          <TranscriptTab panel={panel} guides={false} follow={false} />
        </section>
      ) : null}
    </div>
  );
}

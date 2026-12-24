// 播放页卡片。头部的更多操作和生成进度在滚动正文上方，展开收起沿用框架的高度上报。
import { Writing } from "../shared/ui/writing.tsx";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { overviewWasShortened, type LearningAnalysis } from "../../core/notes/records.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import { trimmedOrEmpty } from "../../shared/guards.ts";
import type { OfficialSummaryView } from "../../shared/messages/transcript.ts";
import type { VerdictRating } from "../../core/ai/verdict.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { OfficialBody } from "./official-body.tsx";
import { Collapse } from "../shared/ui/collapse.tsx";
import { CommentFold, commentViewOfVerdict } from "../shared/ui/comment-block.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import { CoverageLine, StaleTranscriptLine, VerdictBlock, VerdictLabel } from "../shared/ui/verdict-block.tsx";
import { bandOf, staleOverviewMarks, type BasisSource } from "../shared/ui/verdict.ts";
import { ScrollBody } from "./scroll-body.tsx";
import { CardReading, type ReadingContext } from "./reading.tsx";
import { ReadingPicker } from "../shared/ui/reading-picker.tsx";
import type { ReadingTime } from "../sidepanel/reading-time.ts";
import { partialChapters } from "../shared/ui/chapters.ts";
import { chaptersInOrder, hasOverview, type CardView, type TaskProgress } from "./model.ts";
import { canWriteFromOfficial } from "./official-verdict.ts";
import { ASK_IDLE, type AskState } from "./ask.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { createReader, type ReaderSource } from "./reader.ts";
import { readerText } from "./reader-text.ts";
import { createFramePanel, FrameHeader, CardFrames } from "./card-frames.tsx";
import { ReaderPanes } from "./reader-panes.tsx";
import { conclusionOf } from "./glance.ts";
import { cardText } from "./text.ts";

// 评论区那一行（PRD F23），有要点时点开才露：关掉开关的构建里连同组件和文案一起裁掉。
const CardComments = FEATURE_COMMENTS ? CommentFold : null;
const commentsOf = FEATURE_COMMENTS ? commentViewOfVerdict : null;

type ClickEvent = { readonly isTrusted: boolean };

// 卡片地方小，依据字幕是常态不标；只有没读字幕、靠官方总结写的结论才提醒一句。
function basisOf(analysis: LearningAnalysis): BasisSource | null {
  const source = trimmedOrEmpty(analysis.verdict?.source);
  return source === "official" || source === "official-summary" ? "official-summary" : null;
}

function Overview({
  analysis,
  context,
  rating,
  chapterNow,
  partial,
  stale,
  pending,
  commentsOpen,
  onToggleComments,
  onSource,
  onSeek,
}: {
  readonly analysis: LearningAnalysis;
  readonly context: ReadingContext;
  readonly rating?: ComponentChildren;
  readonly chapterNow: number | null;
  readonly partial: boolean;
  /** 换过字幕：结论块里标结论的，章节的单独一行。 */
  readonly stale: { readonly verdict: boolean; readonly chapters: boolean };
  readonly pending: boolean;
  readonly commentsOpen: boolean;
  readonly onToggleComments: () => void;
  readonly onSource: (at: number) => void;
  readonly onSeek: (atSec: number) => void;
}) {
  const verdict = analysis.verdict;
  const summary = trimmedOrEmpty(verdict?.summary);
  const comments = commentsOf?.(verdict) ?? null;
  // 卡片上等过它（先是「正在写结论」）：写好了进来时淡一下，标记有「有结果了」那一下。
  const waited = useRef(false);
  if (pending) waited.current = true;
  const t = cardText();
  return (
    <section class="card-block" id="card-overview" aria-label={t.overview}>
      {!pending && summary ? (
        <VerdictBlock card label={verdict?.verdict} text={summary} takeaway={trimmedOrEmpty(verdict?.value)} reason={trimmedOrEmpty(verdict?.reason)} criteria={verdict?.truncated === true ? undefined : verdict?.criteria} basis={basisOf(analysis)} staleTranscript={stale.verdict} incomplete={verdict?.incomplete === true && !overviewWasShortened(analysis)} fresh={waited.current} personal={rating} />
      ) : rating ? <div class="rating-row">{rating}</div> : null}
      {CardComments && comments && summary && !pending ? <CardComments view={comments} open={commentsOpen} onToggle={onToggleComments} /> : null}
      {!pending ? <CoverageLine analysis={analysis} /> : null}
      {stale.chapters && analysis.chapters?.length ? <StaleTranscriptLine /> : null}
      <CardReading analysis={analysis} context={context} partial={partial} current={chapterNow} onSeek={onSeek} onSource={onSource} />
    </section>
  );
}

function progressText(task: TaskProgress, pending: CardView["verdictPending"]): string {
  const t = cardText();
  const shared = cardPanelText();
  if (task.canceling) return t.stopping;
  if (task.verdict) return shared.overview.writingVerdict;
  const fallback = task.total > 0 ? t.chunksDone(task.done, task.total) : typeof pending === "string" ? pending : "";
  const text = pending === true ? shared.overview.writingVerdict : task.message || fallback;
  if (task.auto) return text ? t.auto(text) : t.autoStarting;
  return text || t.preparing;
}

/**
 * 收起时保留星级，优先显示当前章。位置不明时显示摘要。
 */
export function glanceOf(view: CardView): { readonly label: VerdictRating | ""; readonly text: string; readonly position?: string } {
  const conclusion = conclusionOf(view);
  const label = conclusion?.label ?? "";
  if (!view.collapsed) return { label, text: "" };
  if (view.headNote) return { label, text: view.headNote };
  const chapters = chaptersInOrder(view.analysis);
  const now = view.chapterNow === null ? undefined : chapters[view.chapterNow];
  if (now && view.chapterNow !== null) return { label, position: `${view.chapterNow + 1}/${chapters.length}`, text: now.title || formatDuration(now.startSec) };
  return conclusion ?? { label, text: "" };
}

export interface CardActions {
  readonly toggle: () => void;
  readonly toggleMore: () => void;
  readonly generate: (event: ClickEvent) => void;
  readonly fromOfficial: (event: ClickEvent) => void;
  readonly retryFailed: (event: ClickEvent) => void;
  /** 点「重新生成」或确认那一行的「取消」：摆出或收起确认。 */
  readonly askRegenerate: () => void;
  readonly regenerate: (event: ClickEvent) => void;
  readonly ask: (question: string, event: ClickEvent) => void;
  readonly cancelAsk: () => void;
  readonly cancel: () => void;
  readonly retry: () => void;
  readonly openPanel: (event: ClickEvent) => void;
  readonly openSettings: (event: ClickEvent) => void;
  readonly seek: (atSec: number) => void;
  readonly toggleShowAll: () => void;
  readonly toggleOfficial: () => void;
  readonly toggleComments: () => void;
}

/** 确认时焦点先落在取消上；模型另有防连点的延时。 */
function RegenerateConfirm({ onConfirm, onCancel }: { readonly onConfirm: (event: ClickEvent) => void; readonly onCancel: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => cancel.current?.focus(), []);
  const t = cardText();
  const shared = cardPanelText();
  return (
    <div class="card-confirm" id="card-regenerate-confirm" role="group" aria-label={shared.overview.regenerate}>
      <p class="card-confirm-note">{t.regenerateCost}</p>
      <div class="card-confirm-buttons">
        <button type="button" class="button" data-variant="text" ref={cancel} onClick={onCancel}>
          {t.cancel}
        </button>
        <button type="button" class="button" data-variant="primary" onClick={onConfirm}>
          {t.regenerateConfirm}
        </button>
      </div>
    </div>
  );
}

/** 点了展开而内容还在读：最多等这么久再打开，读到了就直接从标题栏长到内容那么高，不先露一行「正在读取」。 */
export const OPEN_HOLD_MS = 500;

/**
 * 标题栏下面那一整块，展开收起用共用的 Collapse：高度有过渡，收起时内容留到过渡走完才拿掉。
 * 点了展开而内容还在读时先等一会儿。已经开着时换内容不关，高度照旧直接变：不是用户点出来的高度变化不逐帧报给播放页。
 */
function Fold({ collapsed, waiting, children }: { readonly collapsed: boolean; readonly waiting: boolean; readonly children: ComponentChildren }) {
  const [open, setOpen] = useState(!collapsed && !waiting);
  useLayoutEffect(() => {
    if (collapsed) return setOpen(false);
    if (!waiting) return setOpen(true);
    const timer = setTimeout(() => setOpen(true), OPEN_HOLD_MS);
    return () => clearTimeout(timer);
  }, [collapsed, waiting]);
  return (
    <Collapse id="card-sheet" open={open} outerClass="card-sheet" innerClass="card-sheet-in">
      {children}
    </Collapse>
  );
}

/** setupHint 说明 AI 服务还缺哪项设置。 */
/** ask 是这一次提问的状态（ask.ts），不给时当没问过。 */
export function Card({
  view,
  rating,
  aiReady,
  setupHint,
  actions,
  ask = ASK_IDLE,
  source,
}: {
  readonly view: CardView;
  readonly rating?: ComponentChildren;
  readonly aiReady: boolean | null;
  readonly setupHint: string;
  readonly actions: CardActions;
  readonly ask?: AskState;
  readonly source: ReaderSource | null;
}) {
  const reader = useMemo(() => source ? createReader(source, () => uiLang.peek()) : null, [source]);
  const panel = useMemo(() => FEATURE_FRAME_EXPLAIN && source ? createFramePanel(source) : null, [source]);
  const frameProps = panel && reader && source ? { panel, source, reader, collapsed: view.collapsed, fold: actions.toggle } : null;
  useLayoutEffect(() => reader?.listen(), [reader]);
  const [readingTime, setReadingTime] = useState<ReadingTime>(0);
  useLayoutEffect(() => {
    const body = document.getElementById("card-body");
    if (body) body.scrollTop = 0;
  }, [readingTime]);
  const moreButton = useRef<HTMLButtonElement>(null);
  const seeSource = useMemo(() => (at: number) => {
    reader?.showSource(at);
    document.getElementById("tab-transcript")?.focus({ preventScroll: true });
  }, [reader]);
  const regenerateButton = useRef<HTMLButtonElement>(null);
  const officialClose = useRef<HTMLButtonElement>(null);
  const revealOfficial = useRef(false);
  const previousMore = useRef(view.more);
  const moreOpen = view.more !== "closed";

  useLayoutEffect(() => {
    if (previousMore.current === "confirm") {
      if (view.more === "actions") regenerateButton.current?.focus();
      if (view.more === "closed") moreButton.current?.focus();
    }
    previousMore.current = view.more;
  }, [view.more]);

  useLayoutEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      actions.toggleMore();
      moreButton.current?.focus();
    };
    const outside = (event: Event): void => {
      if (event.target instanceof Element && !event.target.closest("#card-tools, #card-more-actions, #card-progress")) actions.toggleMore();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [moreOpen, actions.toggleMore]);

  useLayoutEffect(() => {
    if (!revealOfficial.current) return;
    revealOfficial.current = false;
    // 只把卡片正文滚到官方总结，保持播放页的位置。
    const close = officialClose.current;
    const section = close?.closest("section");
    const body = section?.closest(".card-body");
    if (section && body) body.scrollTop += section.getBoundingClientRect().top - body.getBoundingClientRect().top;
    close?.focus({ preventScroll: true });
  }, [view.officialOpen]);

  if (!view.visible) return null;
  const task = view.task;
  const withOverview = hasOverview(view.analysis);
  const canGenerate = view.phase === "loaded" && !view.noCaptions && !view.needLogin && !view.notRead && !withOverview && !task;
  const needsSetup = aiReady === false && (canGenerate || canWriteFromOfficial(view, true) || view.canAsk);
  const analysis = view.analysis && (view.analysis.verdict || withOverview || view.verdictPending) ? view.analysis : null;
  const official = view.official?.status === "ok" ? view.official : null;
  const t = cardText();
  const shared = cardPanelText();
  const officialNotes: Readonly<Partial<Record<OfficialSummaryView["status"], string>>> = t.officialNotes;
  // 没登录时上面已经说了要登录，官方总结那块不再重复。
  const officialNote = view.official && view.phase === "loaded" && !(view.needLogin && view.official.status === "need-login") ? (officialNotes[view.official.status] ?? "") : "";
  const percent = task && task.total > 0 ? Math.max(0, Math.min(100, Math.round((task.done / task.total) * 100))) : 0;
  const glance = glanceOf(view);
  const showGenerate = !view.holdActions && canGenerate && !needsSetup;
  const showSettings = !view.holdActions && (needsSetup || (canGenerate && view.settingsError));
  const showStart = showGenerate || showSettings;
  const showRetry = !view.holdActions && !task && (view.phase === "failed" || view.needLogin || (view.notRead && !withOverview));
  const officialLink = canWriteFromOfficial(view, aiReady) ? (
    <button type="button" class="card-link" id="card-official-verdict" onClick={actions.fromOfficial}>{t.verdictFromOfficial}</button>
  ) : null;
  const retryHint = view.needLogin ? t.needLogin : view.notRead ? t.notRead : "";
  const offerHint = view.noCaptions && !withOverview && officialLink ? t.noCaptions : "";
  const statusText = view.notice?.text ?? (showRetry ? retryHint : offerHint);
  const canRedo = view.phase === "loaded" && aiReady === true && !task && withOverview && !view.noCaptions && !view.needLogin && !view.notRead;
  const toggleOfficial = (): void => {
    reader?.show("overview");
    revealOfficial.current = !view.officialOpen;
    if (view.officialOpen) moreButton.current?.focus();
    actions.toggleOfficial();
  };
  const canChooseTime = !task && !view.verdictPending && !!analysis?.chapters?.some((item) => Number.isFinite(item.timestampSeconds) && trimmedOrEmpty(item.summary));
  const chooseTime = (time: ReadingTime) => {
    reader?.show("overview");
    if (time === 600 && view.transcriptBasis?.chapters) reader?.prepareExcerpts();
    setReadingTime(time);
    if (moreOpen) actions.toggleMore();
    moreButton.current?.focus({ preventScroll: true });
  };
  const overview = (
    <>
      {showStart ? (
        <div class="card-offer" id="card-start">
          {needsSetup ? <span class="card-note" id="card-setup">{setupHint}</span> : null}
          {showGenerate ? <button type="button" class="button" data-variant="primary" id="card-generate" onClick={actions.generate}>{shared.overview.generate}</button> : null}
          {showSettings ? <button type="button" class="button" data-variant={needsSetup ? "primary" : "secondary"} id="card-settings" onClick={actions.openSettings}>{shared.openSettings}</button> : null}
          {officialLink}
        </div>
      ) : null}
      {statusText || showRetry || (!showStart && officialLink) ? (
        <p class="card-note">
          {statusText ? <span class="card-status" id="card-status" role="status" data-tone={view.notice?.tone || undefined}>{statusText}</span> : null}{" "}
          {showRetry ? <button type="button" class="card-link" id="card-retry" onClick={actions.retry}>{t.retry}</button> : null}
          {!showStart && officialLink}
          {reader && (view.notRead || view.noCaptions || view.needLogin) ? (
            <button type="button" class="card-link" onClick={() => {
              reader.show("transcript");
              document.getElementById("tab-transcript")?.focus({ preventScroll: true });
            }}>{readerText().seeSource}</button>
          ) : null}
        </p>
      ) : null}
      <ServiceSaid said={view.notice?.said} />
      {!analysis && rating ? <div class="rating-row">{rating}</div> : null}
      {analysis ? (
        <Overview
          analysis={analysis}
          context={{ reader, title: view.title, time: canChooseTime ? readingTime : 0, basis: view.transcriptBasis?.chapters ?? null, showAll: () => chooseTime(0) }}
          rating={rating}
          chapterNow={view.chapterNow}
          partial={partialChapters(analysis, view.failedParts, Boolean(task))}
          stale={staleOverviewMarks(view.transcriptBasis ?? undefined, view.transcriptFingerprint, !view.verdictPending && trimmedOrEmpty(analysis.verdict?.summary) !== "")}
          pending={Boolean(view.verdictPending || task)}
          commentsOpen={view.commentsOpen}
          onToggleComments={actions.toggleComments}
          onSource={seeSource}
          onSeek={actions.seek}
        />
      ) : null}
      {official && (!withOverview || view.officialOpen) ? (
        <section class="card-block" id="card-official" aria-label={t.official}>
          <div class="card-official-head">
            <h2 class="section-title">{t.official}</h2>
            {withOverview ? <button type="button" class="card-link" ref={officialClose} onClick={toggleOfficial}>{t.less}</button> : null}
          </div>
          <OfficialBody official={official} limited={!withOverview && !view.showAll} onSeek={actions.seek} {...(withOverview ? { chapters: analysis?.chapters } : { onToggleAll: actions.toggleShowAll })} />
        </section>
      ) : officialNote ? (
        <p class="card-note">{officialNote}</p>
      ) : null}
      {canRedo && view.failedParts > 0 ? (
        <p class="card-note" id="card-failed-parts">
          {shared.overview.failedParts}{" "}<button type="button" class="card-link" onClick={actions.retryFailed}>{shared.overview.retryFailed}</button>
        </p>
      ) : null}
    </>
  );
  return (
    <div class="card" id="card" data-collapsed={view.collapsed ? "true" : "false"} data-band={bandOf(glance.label)}>
      <div class="card-head-row">
        <button type="button" class="card-head" id="card-toggle" aria-expanded={!view.collapsed} aria-controls="card-sheet" title={view.collapsed ? t.expand : t.collapse} onClick={actions.toggle}>
          <img class="card-logo" src="../icons/icon-32.png" width="16" height="16" alt="" aria-hidden="true" />
          <span class={glance.text ? "card-name sr-only" : "card-name"}>{t.name}</span>
          {glance.text ? (
            <span class="card-glance" id="card-glance" role={view.headNote ? "status" : undefined} title={glance.text}>
              {glance.position ? <span class="card-position">{glance.position} </span> : null}
              <span class="card-glance-text">{glance.text}</span>
            </span>
          ) : null}
          {view.collapsed && glance.label ? <VerdictLabel class="card-score" rating={glance.label} compact /> : null}
          <span class="card-collapse" aria-hidden="true">
            <Icon name="chevron" />
          </span>
        </button>
        {FEATURE_FRAME_EXPLAIN && frameProps ? <FrameHeader {...frameProps} /> : null}
        {!view.collapsed ? (
          <button
            type="button" class="card-head-more" id="card-more-actions" ref={moreButton}
            aria-label={t.moreActions} title={t.moreActions} aria-expanded={moreOpen}
            aria-controls={moreOpen ? "card-tools" : undefined} onClick={actions.toggleMore}
          >
            <Icon name="more" />
          </button>
        ) : null}
      </div>
      <div class="card-main" data-busy={task ? "" : undefined}>
        <Collapse open={moreOpen} outerClass="card-tools-sheet">
          <div class="card-tools" id="card-tools" role="group" aria-label={t.moreActions}>
            {view.more === "confirm" && canRedo ? (
              <RegenerateConfirm onConfirm={actions.regenerate} onCancel={actions.askRegenerate} />
            ) : (
              <>
                {canChooseTime ? <ReadingPicker time={readingTime} choose={chooseTime} /> : null}
                {canRedo && !view.holdActions ? (
                  <button type="button" id="card-regenerate" ref={regenerateButton} onClick={actions.askRegenerate}>
                    <Icon name="refresh" />
                    {shared.overview.regenerate}<small>{t.regenerateNote}</small>
                  </button>
                ) : null}
                {withOverview && official ? (
                  <button type="button" aria-expanded={view.officialOpen} aria-controls={view.officialOpen ? "card-official" : undefined} id="card-toggle-official" onClick={toggleOfficial}>
                    <Icon name="chapters" />
                    {t.official}
                  </button>
                ) : null}
                {reader && !task && (withOverview || official) ? (
                  <button type="button" id="card-study-export" disabled={reader.exporting.value}
                    onClick={(event) => { if (event.isTrusted) void reader.exportStudy(view); }}>
                    <Icon name="download" />{readerText().export}
                  </button>
                ) : null}
                {reader?.exportFailed.value ? <p class="card-note" role="alert">{readerText().exportFailed}</p> : null}
                {!view.panelOpen ? (
                  <button type="button" id="card-panel" onClick={actions.openPanel}>
                    <Icon name="panel" />{t.openPanel}
                  </button>
                ) : null}
                <button type="button" onClick={actions.openSettings}><Icon name="settings" />{t.settings}</button>
              </>
            )}
          </div>
        </Collapse>
        <Fold collapsed={view.collapsed} waiting={view.phase === "loading"}>
          {task ? (
            <div class="card-progress" id="card-progress">
              <span class="card-progress-text" role="status">
                <Writing text={progressText(task, view.verdictPending)} active={!task.canceling} />
              </span>
              {task.total > 0 ? (
                <div class="card-track" aria-hidden="true">
                  <div class="card-bar" style={{ transform: `scaleX(${percent / 100})` }} />
                </div>
              ) : null}
              <button type="button" class="button" data-variant="text" disabled={task.canceling} onClick={actions.cancel}>
                {t.stop}
              </button>
            </div>
          ) : null}
          {reader && source ? (
            <ReaderPanes reader={reader} source={source} actions={actions} view={view} ready={aiReady} setup={setupHint} ask={ask}
              frames={FEATURE_FRAME_EXPLAIN && frameProps ? <CardFrames {...frameProps} ready={aiReady} onSeek={actions.seek} /> : null}>
              {overview}
            </ReaderPanes>
          ) : <ScrollBody>{overview}</ScrollBody>}
        </Fold>
      </div>
    </div>
  );
}

import {unlockPanel} from "./unlock.ts";
import {keyText} from "../shared/key-text.ts";
// 侧边栏外壳：没确认启用时只有启用说明；没有视频时说明怎么用；有视频时是头部（含模式切换）、一行提示、
// 当前模式的内容（速读或精读）和底部工具条（提问框在最左）。问答抽屉和笔记层挂在最外面，切模式时不卸载，草稿和在途回答都留着。
// 视频页没连上扩展、还没设置 AI 服务、字幕和视频对不上、打开就出结论停着，都放在头部下面的一行提示里；这一行和模式切换一起吸顶。
import { describe, errorCopy } from "../../core/errors.ts";
import { translatedTitleOf } from "../../core/ai/verdict.ts";
import { noticeLines, noticeStatus, ACTIVATION_TABLE } from "../../core/consent.ts";
import { ActivationNotice } from "../shared/ui/activation-notice.tsx";
import { carriedList, carriedNotice } from "./carried.tsx";
import { ACTIVATION_ICON, activationSections } from "../shared/ui/activation.ts";
import { Button, IconButton } from "../shared/ui/button.tsx";
import { useComposition } from "../shared/ui/composition.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { Dock } from "../shared/ui/dock.tsx";
import { Menu, type MenuItem } from "../shared/ui/menu.tsx";
import { ModeSwitch } from "../shared/ui/mode-switch.tsx";
import { PersonalRating } from "../shared/ui/personal-rating.tsx";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import { SettingsExit } from "./settings-exit.tsx";
import { LayerToast, PanelNotice } from "./toast-view.tsx";
import { pickNotice, type NoticeEntry } from "../shared/ui/notice.ts";
import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import { StateBlock } from "../shared/ui/state-block.tsx";
import { stateCopy } from "../shared/ui/state.ts";
import { Layer, Sheet } from "../shared/ui/overlay.tsx";
import { NotesTab } from "./notes-tab.tsx";
import type { Panel } from "./panel.ts";
import { askReason, canSend, QaTab } from "./qa-tab.tsx";
import { activeIndex } from "./reading.ts";
import { VerdictJump } from "./verdict-jump.tsx";
import { SkimView } from "./skim.tsx";
import { useStickyHeight } from "./sticky.ts";
import { StudyView } from "./study.tsx";
import { trackLabel } from "./files.ts";
import { FrameButton, FrameResults } from "./frame-view.tsx";
import { YoutubeNoVideo } from "./youtube-gate.tsx";
import { needsSetup, setupAction, setupNotice } from "../shared/config.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { sharedText } from "../shared/text.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { panelText } from "./text.ts";

/** 说明更新时可以展开看的完整说明。 */
function fullSections() {
  const status = noticeStatus(ACTIVATION_TABLE, {});
  return activationSections(status.state === "needed" ? noticeLines(status.items, uiLang.value) : [], uiLang.value);
}

function Activation({ panel }: { readonly panel: Panel }) {
  const view = panel.activation.view.value;
  const t = panelText();
  if (view.state === "loading") return <p class="panel-loading">{t.loading}</p>;
  if (view.state === "failed") {
    return <StateBlock {...stateCopy(view.failure.code, view.failure.detail, uiLang.value)} primary={{ label: t.retry, onClick: () => void panel.activation.load() }} />;
  }
  if (view.state !== "needed") return null;
  const failure = panel.activation.confirmFailure.value;
  return (
    <ActivationNotice
      updated={view.updated}
      sections={activationSections(noticeLines(view.items, uiLang.value), uiLang.value)}
      fullSections={fullSections()}
      phase={panel.activation.phase.value}
      {...(failure ? { error: describe(failure.code, failure.detail, uiLang.value) } : {})}
      onConfirm={() => void panel.activation.confirm()}
    />
  );
}

function Header({ panel }: { readonly panel: Panel }) {
  const now = panel.transcript.state.value;
  const view = now.state === "ready" ? now.view : null;
  const failure = now.state === "failed" ? now.failure : null;
  const info = view?.info ?? failure?.info;
  const t = panelText();
  const { tabId, video } = panel.follow.target.value;
  const original = info?.title || failure?.tabTitle || panel.follow.target.value.title || "";
  // 当前这份概览的结论带着标题译名时显示译名，悬停看原标题；没有译名就是原标题。
  const overview = panel.overview.state.value;
  const translated = overview.video === video ? translatedTitleOf(overview.saved?.analysis.verdict?.translatedTitle, original) : "";
  const title = translated || original || t.head.loadingVideo;
  const tracks = view?.tracks ?? [];
  const current = view?.transcript;
  const items: MenuItem[] = tracks.map((track) => ({
    label: trackLabel(current?.ref.video ?? video, track, uiLang.value),
    ...(track.trackId === current?.trackId ? { hint: t.inUse } : {}),
    onSelect: () => {
      if (video && track.trackId !== current?.trackId) void panel.transcript.load(video, tabId, { lang: track.lang });
    },
  }));
  return (
    <header class="panel-head">
      <div class="panel-head-row">
        <h1 class="video-title" title={translated ? original : title}>
          {title}
        </h1>
        <IconButton icon="settings" label={cardPanelText().openSettings} onClick={panel.openOptions} />
      </div>
      <div class="video-meta">
        {info?.author ? <span class="video-author">{info.author}</span> : null}
        {current ? (
          tracks.length > 1 ? (
            <Menu label={t.head.switchTrack} icon="chevron" text={current.fileName ? t.head.imported(current.fileName) : trackLabel(current.ref.video, current, uiLang.value)} items={items} />
          ) : (
            <span class="meta-chip">{current.fileName ? t.head.imported(current.fileName) : trackLabel(current.ref.video, current, uiLang.value)}</span>
          )
        ) : null}
        {video && tabId !== null && (now.state === "ready" || now.state === "failed") && now.video === video ? (
          <PersonalRating key={video} api={panel.api} video={video} tabId={tabId} channel={info?.channel?.channelId} title={original} original={overview.video === video ? overview.saved?.analysis.verdict?.verdict : null} />
        ) : null}
      </div>
    </header>
  );
}

/** 模式切换和笔记按钮：放在头部外面，和下面那一行提示一起吸在顶上。 */
function ModeRow({ panel }: { readonly panel: Panel }) {
  return (
    <div class="mode-row">
      <ModeSwitch value={panel.mode.view.value.mode} onChange={(mode) => void panel.chooseMode(mode)} />
      {panel.mode.view.value.mode === "skim" ? <VerdictJump key={panel.follow.target.value.video} panel={panel} /> : null}
      <IconButton icon="note" label={panelText().head.notes} onClick={() => (panel.notesOpen.value = true)} />
    </div>
  );
}

/** 吸顶的一层：模式切换和一行提示。字幕滚到哪，存好了、复制了、跳不过去的原因都看得见；精读的章节条排在它下面。 */
function PanelTop({ panel, lines }: { readonly panel: Panel; readonly lines: readonly (NoticeEntry | null)[] }) {
  const ref = useStickyHeight<HTMLDivElement>("--panel-top-h");
  return (
    <div class="panel-top" ref={ref}>
      <ModeRow panel={panel} />
      <PanelNotice panel={panel} lines={lines} />
    </div>
  );
}

/**
 * 底部的提问框：回车发出问题、清空，打开问答抽屉看回答。不能问时不发，字留着，照样打开抽屉：抽屉里的输入框和这里共用一份草稿，
 * 刚打的字带进去，原因在抽屉里的按钮旁边。空着回车或点旁边的按钮只打开抽屉看历史。用表单提交，输入法选字时的回车不算。
 */
function AskBox({ panel }: { readonly panel: Panel }) {
  const composition = useComposition();
  const question = panel.draft.value;
  const input = useRef<HTMLInputElement>(null);
  const ask = cardPanelText().ask;
  const t = panelText();
  const hintId = useId();
  const reason = askReason(panel);
  const ready = canSend(reason, question);
  const label = ready ? ask.send : t.dock.open;
  const open = (): void => {
    panel.qaOpen.value = true;
  };
  const submit = (event: Event): void => {
    event.preventDefault();
    if (composition.active.current) return;
    // 发送按钮随草稿清空而消失。先把焦点交给输入框，抽屉关闭后还能回到这里。
    input.current?.focus({ preventScroll: true });
    if (canSend(askReason(panel), question)) {
      void panel.qa.ask(question);
      panel.draft.value = "";
    }
    open();
  };
  return (
    <>
      <form class="ask-entry" onSubmit={submit}>
        <input {...composition.input} ref={input} class="search-input" type="text" aria-label={ask.label} aria-describedby={reason ? undefined : hintId} placeholder={ask.placeholder} value={question} onInput={(event) => (panel.draft.value = event.currentTarget.value)} />
        {question.trim() ? (
          <button class="ask-send" data-ready={ready ? "true" : undefined} type="submit" aria-label={label} aria-keyshortcuts="Enter" title={label}>
            <Icon name={ready ? "enter" : "message"} />
          </button>
        ) : null}
      </form>
      <IconButton icon="task" label={t.dock.history} onClick={open} />
      {!reason && <p class="dock-ask-cost" id={hintId}>{ask.cost}</p>}
    </>
  );
}

/** 底部工具条：提问框两种模式都在同一个位置；精读多一个「存笔记」，记下播放到的这一句。 */
function Toolbar({ panel }: { readonly panel: Panel }) {
  const dock = useStickyHeight<HTMLDivElement>("--dock-height");
  const study = panel.mode.view.value.mode === "study";
  const t = panelText().dock;
  const saveNote = async (): Promise<void> => {
    const { tabId, video } = panel.follow.target.peek();
    if (tabId === null || !video) return panel.say(t.noPosition);
    const at = await panel.player.positionForNote(tabId, video);
    const target = panel.follow.target.peek();
    if (target.video !== video || target.tabId !== tabId || panel.notes.state.peek().video !== video) return;
    if (at === null) return panel.say(t.noPosition);
    const now = panel.transcript.state.peek();
    const segments = now.state === "ready" && now.video === video ? now.view.transcript.segments : [];
    const line = segments[activeIndex(segments, at)]?.text ?? "";
    panel.say(await panel.notes.save(at, line));
  };
  return (
    <Dock dockRef={dock}>
      <AskBox panel={panel} />
      {study ? (
        <div class="study-actions">
          <Button variant="text" onClick={() => void saveNote()}>
            <Icon name="note" />
            {t.saveNote}
          </Button>
          {FEATURE_FRAME_EXPLAIN && panel.frame ? <FrameButton panel={panel} frame={panel.frame} /> : null}
        </div>
      ) : null}
    </Dock>
  );
}

const AUTO_SWITCHED = "auto-switched";

function notices(panel: Panel): (NoticeEntry | null)[] {
  const { tabId } = panel.follow.target.value;
  const unreachable = panel.player.suggestReload.value || (panel.player.connected.value !== true && tabId !== null && panel.activation.unreachableTabs.value.includes(tabId));
  const config = panel.config.state.value;
  const now = panel.transcript.state.value;
  const p = panelText();
  const t = p.notices;
  return [
    unreachable && tabId !== null
      ? {
          id: "connect",
          priority: 1,
          text: t.connect,
          tone: "warn",
          action: { label: t.reloadPage, run: () => void chrome.tabs.reload(tabId).catch(() => undefined) },
        }
      : null,
    panel.undoLine.shown.value
      ? { id: AUTO_SWITCHED, priority: 1.5, text: t.switchedToStudy, tone: "accent", action: { label: t.backToSkim, run: () => void panel.mode.undo() } }
      : null,
    now.state === "ready" && now.view.subtitleMismatch ? { id: "mismatch", priority: 2, text: errorCopy("SUBTITLE_MISMATCH", undefined, uiLang.value).cause, tone: "warn" } : null,
    // 速读已有概览时没有字幕区，才需要在上方另说一次登录方法。
    now.state === "failed" && now.failure.code === "NEED_LOGIN"
      ? panel.mode.view.value.mode === "skim" && panel.overview.state.value.saved
        ? { id: "login", priority: 3, text: sharedText().setup.login, tone: "plain" }
        : null
      : config.state==="checked" && config.view.missing==="locked"
      ? {id:"locked",priority:3,text:keyText(uiLang.value).notice,tone:"plain",action:{label:keyText(uiLang.value).unlock,run:()=>void unlockPanel(panel)}}
      : config.state === "checked" && !config.view.ready && (now.state!=="failed" || now.failure.code==="NOT_CACHED")
      ? { id: "config", priority: 3, text: setupNotice(config, uiLang.value), tone: "plain", action: { label: cardPanelText().openSettings, run: () => panel.openSettingsAt("ai-service") } }
      : null,
    FEATURE_KEEP_CONSENT ? carriedNotice(panel) : null,
    config.state === "checked" && config.view.autoPaused
      ? {
          id: "auto-paused",
          priority: 4,
          text: sharedText().autoPaused.reasons[config.view.autoPaused],
          tone: "warn",
          // 额度用完、本机服务拒绝：用户自己决定什么时候接着花额度，点「恢复」就接着做。密钥被拒时先去设置页修改，再由用户恢复。
          action:
            config.view.autoPaused === "key"
              ? { label: cardPanelText().openSettings, run: () => panel.openSettingsAt("ai-service") }
              : { label: sharedText().autoPaused.resume, run: () => void panel.resumeAuto() },
        }
      : null,
  ];
}

/** 「已切到精读」只在看得见、点得到时计时：显示的正是这一行，侧边栏在前台，没被抽屉、层或划词解释盖住。 */
function UndoClock({ panel, shown }: { readonly panel: Panel; readonly shown: boolean }) {
  const counting = shown && !panel.toast.value && panel.pageVisible.value && !panel.qaOpen.value && !panel.notesOpen.value && panel.qa.explain.value.phase === "idle";
  useEffect(() => panel.undoLine.setCounting(counting), [counting]);
  useEffect(() => () => panel.undoLine.setCounting(false), []);
  return null;
}

/** 概览到来时速读会卸载字幕列表。解释跟着视频走，让用户继续读完。 */
function ExplainSheet({ panel }: { readonly panel: Panel }) {
  const explain = panel.qa.explain.value;
  const open = explain.phase !== "idle";
  const t = panelText().transcript;
  return (
    <Sheet
      open={open}
      title={explain.selection ? t.explainTitle(explain.selection) : t.explain}
      onClose={() => panel.qa.closeExplain()}
      feedback={<LayerToast panel={panel} shown={open && !panel.qaOpen.value && !panel.notesOpen.value} />}
    >
      <p class="explain-body" data-phase={explain.phase} aria-live="polite">
        {explain.phase === "running" ? t.explaining : explain.text}
      </p>
      {explain.phase === "failed" ? <ServiceSaid said={explain.said} /> : null}
      <SettingsExit panel={panel} code={explain.code} />
    </Sheet>
  );
}

function BilibiliNoVideo({ children }: { readonly panel: Panel; readonly children: ComponentChildren }) {
  const t = panelText().noVideo;
  return <><StateBlock title={t.title} impact={t.impact} />{children}</>;
}

// 关掉 YouTube 开关的构建里 YouTube 那一份连同授权按钮一起裁掉。
const NoVideo = FEATURE_YOUTUBE ? YoutubeNoVideo : BilibiliNoVideo;

function StartHere({ panel }: { readonly panel: Panel }) {
  // 用户可能在长说明的底部按下启用。新页面从标题和设置入口开始。
  useLayoutEffect(() => window.scrollTo({ top: 0, behavior: "instant" }), []);
  const t = panelText();
  const config = panel.config.state.value;
  const modes = sharedText().modes;
  const configured = config.state === "checked" && config.view.ready;
  return (
    <div class="start">
      <header class="start-brand">
        <img src={ACTIVATION_ICON} alt="" width={24} height={24} />
        <h1>{t.title}</h1>
        <IconButton icon="settings" label={cardPanelText().openSettings} onClick={panel.openOptions} />
      </header>
      <NoVideo panel={panel}>
        <section class="start-mode">
          <Icon name="transcript" size={20} />
          <h2>{modes.study}</h2>
          <p>{configured ? t.noVideo.shortStudy : t.noVideo.study}</p>
        </section>
        <section class="start-mode">
          <Icon name="chapters" size={20} />
          <h2>{modes.skim}</h2>
          <p>{configured ? t.noVideo.shortSkim : t.noVideo.skim}</p>
          {needsSetup(config) ? (
            <Button onClick={() => panel.openSettingsAt("ai-service")}>
              {config.state === "checked" && config.view.missing === "locked" ? cardPanelText().openSettings : setupAction(config, uiLang.value)}
            </Button>
          ) : null}
        </section>
      </NoVideo>
    </div>
  );
}

export function App({ panel }: { readonly panel: Panel }) {
  // 三种样子各带自己的 key：换样子时整页是新挂上的，淡进来，不是在旧节点上换孩子。
  if (!panel.activation.enabled.value) {
    return (
      <main key="activation" class="panel panel-gate">
        <Activation panel={panel} />
      </main>
    );
  }
  const { video } = panel.follow.target.value;
  if (!video) {
    return (
      <main key="no-video" class="panel panel-gate">
        <PanelNotice panel={panel} lines={[FEATURE_KEEP_CONSENT ? carriedNotice(panel) : null]} />
        {FEATURE_KEEP_CONSENT ? carriedList(panel) : null}
        <StartHere panel={panel} />
      </main>
    );
  }
  const mode = panel.mode.view.value.mode;
  const lines = notices(panel);
  return (
    <main key="video" class="panel" data-mode={mode}>
      <UndoClock panel={panel} shown={pickNotice(lines)?.id === AUTO_SWITCHED} />
      <Header panel={panel} />
      <PanelTop panel={panel} lines={lines} />
      {FEATURE_KEEP_CONSENT ? carriedList(panel) : null}
      {FEATURE_FRAME_EXPLAIN && panel.frame ? <FrameResults panel={panel} frame={panel.frame} /> : null}
      {/* 换模式、换视频时内容是新挂上的，淡进来；章节展开这些只属于一个视频的状态也跟着清掉。 */}
      <section key={`${mode}:${video}`} class="mode-view" aria-label={sharedText().modes[mode]}>
        {mode === "study" ? <StudyView panel={panel} /> : <SkimView panel={panel} />}
      </section>
      <Toolbar panel={panel} />
      <ExplainSheet key={video} panel={panel} />
      <Sheet
        open={panel.qaOpen.value}
        title={panelText().qa.title}
        onClose={() => (panel.qaOpen.value = false)}
        feedback={<LayerToast panel={panel} shown={panel.qaOpen.value && !panel.notesOpen.value} />}
      >
        <QaTab panel={panel} />
      </Sheet>
      <Layer
        open={panel.notesOpen.value}
        title={panelText().head.notes}
        onClose={() => (panel.notesOpen.value = false)}
        actions={panel.notesOpen.value ? <LayerToast panel={panel} shown /> : null}
      >
        {panel.notesOpen.value ? <NotesTab panel={panel} /> : null}
      </Layer>
    </main>
  );
}

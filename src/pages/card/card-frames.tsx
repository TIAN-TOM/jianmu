// 在扩展自己的卡片里解释画面。只有展开后第二次真实点击才发送，不经宿主页面传递数据。
import { signal } from "@preact/signals";
import type { Reader, ReaderSource, Section } from "./reader.ts";
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { RefObject } from "preact";
import { describe } from "../../core/errors.ts";
import { fixedInSettings } from "../../core/errors/settings-codes.ts";
import type { CardFrameEntry } from "../../shared/messages/frame.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { Stamp } from "../shared/ui/time-links.tsx";
import { Writing } from "../shared/ui/writing.tsx";
import { canSendFrame, createCardFrameHistory } from "./frame-history.ts";
import { cardFrameText } from "./frame-text.ts";
import { cardText } from "./text.ts";

type Seek = (atSec: number) => void;
type FrameHistory = ReturnType<typeof createCardFrameHistory>;
type Toggle = RefObject<HTMLButtonElement>;

export function createFramePanel(source: ReaderSource) {
  const history = createCardFrameHistory({ ...source, visible: () => document.visibilityState === "visible" });
  const pending = signal<{ section: Section; collapsed: boolean } | null>(null);
  const toggle: Toggle = { current: null };
  return { history, pending, toggle };
}

type FramePanel = ReturnType<typeof createFramePanel>;

interface FrameProps {
  readonly panel: FramePanel;
  readonly reader: Reader;
  readonly source: ReaderSource;
  readonly collapsed: boolean;
  readonly fold: () => void;
}

function dismiss({ panel, reader, fold, collapsed }: FrameProps) {
  const previous = panel.pending.peek();
  if (!previous) return;
  panel.pending.value = null;
  reader.show(previous.section);
  if (previous.collapsed && !collapsed) fold();
  panel.toggle.current?.focus({ preventScroll: true });
}

export function FrameHeader(props: FrameProps) {
  const { panel, source, reader, collapsed, fold } = props;
  const { pending, toggle, history } = panel;
  const active = !collapsed && reader.section.value === "questions";
  const t = cardFrameText();
  const request = () => {
    if (document.visibilityState !== "visible") return;
    if (!pending.peek()) {
      pending.value = { section: reader.section.peek(), collapsed };
      if (collapsed) fold();
      reader.show("questions");
    }
    source.pauseForFrame?.();
    history.prepare();
    toggle.current?.focus({ preventScroll: true });
    const body = document.getElementById("body-questions");
    if (body) body.scrollTop = 0;
  };
  useLayoutEffect(() => {
    if (!active) {
      pending.value = null;
      history.close();
    } else history.watch();
  }, [active, panel]);
  useLayoutEffect(() => () => history.close(), [history]);
  useLayoutEffect(() => {
    if (source.tabId === undefined) return;
    return source.api.on("frame.requested", ({ video }) => {
      if (video === source.video) request();
    }, { tabId: source.tabId });
  }, [panel, collapsed]);
  useLayoutEffect(() => {
    if (!pending.value) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      dismiss(props);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [pending.value, collapsed]);
  return (
    <>
      <link rel="stylesheet" href="./card-frames.css" />
      <button type="button" class="card-frame-toggle" ref={toggle} aria-label={t.button} title={t.button}
        aria-expanded={!!pending.value} aria-controls={active ? "body-questions" : undefined}
        onKeyDown={(event) => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }}
        onClick={(event) => {
          if (!event.isTrusted) return;
          if (pending.peek()) dismiss(props);
          else request();
        }}>
        <svg class="icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 5V3a1 1 0 0 1 1-1h2m6 0h2a1 1 0 0 1 1 1v2m0 6v2a1 1 0 0 1-1 1h-2m-6 0H3a1 1 0 0 1-1-1v-2" />
          <circle cx="8" cy="8" r="1.75" />
        </svg>
        {collapsed ? null : t.button}
      </button>
    </>
  );
}

function Explanation({ entry, onSeek }: { readonly entry: CardFrameEntry; readonly onSeek: Seek }) {
  const stopped = entry.error === "TASK_CANCELED";
  const login = entry.error === "NEED_LOGIN";
  return (
    <article class="card-frame-result">
      <Stamp at={entry.atSec} onSeek={onSeek} />
      {entry.error ? (
        <p class="card-status" data-tone={stopped ? undefined : "error"}>
          {stopped ? cardFrameText().stopped : login ? cardFrameText().login : describe(entry.error, undefined, uiLang.value)}
        </p>
      ) : (
        <p class="card-frame-explanation" dir="auto">{entry.explanation}</p>
      )}
    </article>
  );
}

function Results({ entries, onSeek }: { readonly entries: readonly CardFrameEntry[]; readonly onSeek: Seek }) {
  const [all, setAll] = useState(false);
  const [latest, ...earlier] = entries;
  const id = useId();
  const t = cardFrameText();
  return (
    <section class={latest ? "card-frame-results" : "sr-only"} aria-label={latest ? t.recent : undefined}>
      <div aria-live="polite">{latest ? <Explanation entry={latest} onSeek={onSeek} /> : null}</div>
      {earlier.length ? (
        <>
          <button type="button" class="card-frame-older" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
            {all ? t.less : t.more}
            <Icon name="chevron" size={14} />
          </button>
          <div id={id} hidden={!all}>
            {all ? earlier.map((entry) => <Explanation key={entry.id} entry={entry} onSeek={onSeek} />) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

function Progress({ history, entry, toggle }: { readonly history: FrameHistory; readonly entry: CardFrameEntry; readonly toggle: Toggle }) {
  const t = cardFrameText();
  const card = cardText();
  const stopping = history.state.value.stopping === entry.id;
  const label = entry.phase === "thinking" ? t.thinking : entry.phase === "capturing" ? t.capturing : card.preparing;
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const stop = button.current;
    return () => {
      if (stop && document.activeElement === stop) toggle.current?.focus({ preventScroll: true });
    };
  }, [toggle]);
  return (
    <div class="card-frame-actions" role="status">
      <Writing text={stopping ? card.stopping : label} active={!stopping} />
      {entry.canStop ? (
        <button type="button" class="button card-frame-stop" ref={button} data-variant="text" disabled={stopping}
          onClick={(event) => {
            if (event.isTrusted && event.detail === 0) toggle.current?.focus({ preventScroll: true });
            void history.cancel(event.isTrusted, entry.id);
          }}>
          {card.stop}
        </button>
      ) : null}
    </div>
  );
}

export function CardFrames(props: FrameProps & { ready: boolean | null; onSeek: Seek }) {
  const { panel, ready, onSeek, source: { api } } = props;
  const { history, toggle, pending } = panel;
  const state = history.state.value;
  const t = cardFrameText();
  const card = cardText();
  const noticeId = useId();
  const [openingFailed, setOpeningFailed] = useState(false);
  const running = state.entries.filter((row) => row.state === "running");
  const results = state.entries.filter((row) => row.state !== "running");
  const latestError = results[0]?.error;
  const settings = ready === false || fixedInSettings(latestError) || latestError === "AI_IMAGE_UNSUPPORTED";
  const failure = state.readError ?? state.actionError;
  const body = useRef<HTMLDivElement>(null);
  const focusStop = useRef(false);
  // 页签会保留滚动位置。只有主动解释时回到顶部，异步结果不打断用户阅读。
  useLayoutEffect(() => {
    if (!pending.value) return;
    const scroller = body.current?.closest<HTMLElement>(".card-body");
    if (scroller) scroller.scrollTop = 0;
    body.current?.querySelector<HTMLButtonElement>(".card-frame-dismiss")?.focus({ preventScroll: true });
  }, [pending.value]);
  useLayoutEffect(() => {
    if (!state.open || state.sentId) pending.value = null;
  }, [state.open, state.sentId]);
  // 键盘发送时，原按钮暂时撤下。只在焦点还在展开按钮上时接到「停止」，不打断用户后续的导航。
  useLayoutEffect(() => {
    if (!focusStop.current) return;
    const stop = body.current?.querySelector<HTMLButtonElement>(".card-frame-stop:enabled");
    if (!stop && state.sending) return;
    focusStop.current = false;
    if (document.hasFocus() && document.activeElement === toggle.current) stop?.focus({ preventScroll: true });
  }, [state.entries, state.sending, toggle]);
  async function openSettings(trusted: boolean): Promise<void> {
    if (!trusted || document.visibilityState !== "visible") return;
    const reply = await api.send("options.open", { section: "ai-service" });
    setOpeningFailed(!reply.ok);
  }
  const asking = !!pending.value && !running.length && !state.sending;
  if (!state.open || (!asking && !running.length && !state.sending && !results.length && !failure)) return null;
  return (
    <section class="card-frames" aria-label={t.recent} onKeyDown={(event) => {
      if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }}>
      <div class="card-frame-body" ref={body}>
        {asking || running.length || state.sending || failure ? <div class="card-frame-confirm">
          {asking ? <p class="card-note" id={noticeId}>{ready === false ? t.unavailable : t.notice}</p> : null}
          {running.map((entry) => <Progress key={entry.id} entry={entry} history={history} toggle={toggle} />)}
          {state.sending && !running.length ? <div role="status"><Writing text={card.preparing} /></div> : null}
          {failure ? (
            <p class="card-status" data-tone="error" role="alert">{failure === "NEED_LOGIN" ? t.login : describe(failure, undefined, uiLang.value)}</p>
          ) : null}
          {openingFailed ? <p class="card-status" data-tone="error" role="alert">{card.openSettingsFailed}</p> : null}
          <div class="card-frame-actions">
            {asking ? (
              <button type="button" class="button card-frame-dismiss" data-variant="text" onClick={() => dismiss(props)}>{card.cancel}</button>
            ) : null}
            {settings && asking ? (
              <button type="button" class="button" data-variant="text" onClick={(event) => void openSettings(event.isTrusted)}>
                <Icon name="settings" size={14} />{card.settings}
              </button>
            ) : null}
            {state.readError ? (
              <button type="button" key="read" class="button card-frame-retry" data-variant="text" onClick={(event) => {
                if (event.isTrusted && event.detail === 0) toggle.current?.focus({ preventScroll: true });
                void history.reload();
              }}>
                {card.retry}
              </button>
            ) : asking && ready !== false ? (
              <button type="button" key="send" id="card-frame-send" class="button card-frame-send" data-variant="primary" aria-describedby={noticeId}
                disabled={!canSendFrame(state, ready)}
                onClick={(event) => {
                  if (event.isTrusted && event.detail === 0) {
                    focusStop.current = true;
                    toggle.current?.focus({ preventScroll: true });
                  }
                  void history.send(event.isTrusted, ready);
                }}>
                {ready === null ? card.preparing : t.send}
              </button>
            ) : null}
          </div>
        </div> : null}
        <Results entries={results} onSeek={onSeek} />
      </div>
    </section>
  );
}

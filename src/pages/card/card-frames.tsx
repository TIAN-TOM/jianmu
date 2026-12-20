// 在扩展自己的卡片里解释画面。只有展开后第二次真实点击才发送，不经宿主页面传递数据。
import { useId, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { RefObject } from "preact";
import { describe } from "../../core/errors.ts";
import { fixedInSettings } from "../../core/errors/settings-codes.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { CardFrameEntry } from "../../shared/messages/frame.ts";
import type { PageApi } from "../shared/api.ts";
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

interface FrameProps {
  readonly api: Pick<PageApi, "send" | "on">;
  readonly video: VideoKey;
  readonly ready: boolean | null;
  readonly onSeek: Seek;
}

// 只滚卡片内部。展开时露出完整说明；本次结果回来时让用户看到开头，不追着别处发起的请求滚。
function reveal(toggle: Toggle, part: "confirm" | "answer"): () => void {
  const frame = requestAnimationFrame(() => {
    const button = toggle.current;
    const body = button?.closest<HTMLElement>(".card-body");
    const confirm = button?.parentElement?.querySelector(".card-frame-confirm");
    if (!button || !body || !confirm) return;
    const bounds = body.getBoundingClientRect();
    const anchor = button.getBoundingClientRect();
    let bottom = confirm.getBoundingClientRect().bottom;
    if (part === "answer") {
      const first = button.parentElement?.querySelector(".card-frame-result p");
      // 等待中用户已经滚去别处，不拉回来。
      if (!first || bottom < bounds.top || bottom > bounds.bottom + anchor.height) return;
      const text = first.getBoundingClientRect();
      bottom = Math.min(text.bottom, text.top + parseFloat(getComputedStyle(first).lineHeight) * 3);
    }
    const move = Math.min(bottom - bounds.bottom + 6, anchor.top - bounds.top - 4);
    if (move > 0) body.scrollTop += move;
  });
  return () => cancelAnimationFrame(frame);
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

function FrameBody({ api, history, ready, onSeek, toggle }: Omit<FrameProps, "video"> & { readonly history: FrameHistory; readonly toggle: Toggle }) {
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
  const ownResult = results[0]?.id === state.sentId ? state.sentId : null;
  const body = useRef<HTMLDivElement>(null);
  const focusStop = useRef(false);
  useLayoutEffect(() => ownResult ? reveal(toggle, "answer") : undefined, [ownResult, toggle]);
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
  return (
    <div class="card-frame-body" ref={body}>
      <div class="card-frame-confirm">
        <p class="card-note" id={noticeId}>{ready === false ? t.unavailable : t.notice}</p>
        {running.map((entry) => <Progress key={entry.id} entry={entry} history={history} toggle={toggle} />)}
        {state.sending && !running.length ? <div role="status"><Writing text={card.preparing} /></div> : null}
        {failure ? (
          <p class="card-status" data-tone="error" role="alert">{failure === "NEED_LOGIN" ? t.login : describe(failure, undefined, uiLang.value)}</p>
        ) : null}
        {openingFailed ? <p class="card-status" data-tone="error" role="alert">{card.openSettingsFailed}</p> : null}
        <div class="card-frame-actions">
          {settings ? (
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
          ) : ready !== false && !running.length && !state.sending ? (
            <button type="button" key="send" class="button card-frame-send" data-variant="primary" aria-describedby={noticeId}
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
      </div>
      <Results entries={results} onSeek={onSeek} />
    </div>
  );
}

function FrameControls({ api, video, ready, onSeek }: FrameProps) {
  const history = useMemo(() => createCardFrameHistory({ api, video, visible: () => document.visibilityState === "visible" }), [api, video]);
  const open = history.state.value.open;
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => () => history.close(), [history]);
  useLayoutEffect(() => open ? reveal(toggle, "confirm") : undefined, [open, toggle]);
  return (
    <section class="card-frames" aria-labelledby={id} onKeyDown={(event) => {
      if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
      if (event.key !== "Escape" || !open) return;
      event.stopPropagation();
      event.preventDefault();
      history.close();
      toggle.current?.focus({ preventScroll: true });
    }}>
      <link rel="stylesheet" href="./card-frames.css" />
      <button type="button" class="card-frame-toggle" id={id} ref={toggle} aria-expanded={open} aria-controls={id + "-body"}
        onClick={(event) => open ? history.close() : history.open(event.isTrusted)}>
        <svg class="icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M2 5V3a1 1 0 0 1 1-1h2m6 0h2a1 1 0 0 1 1 1v2m0 6v2a1 1 0 0 1-1 1h-2m-6 0H3a1 1 0 0 1-1-1v-2" />
          <circle cx="8" cy="8" r="1.75" />
        </svg>
        {cardFrameText().button}
        <Icon name="chevron" size={14} />
      </button>
      <div id={id + "-body"} hidden={!open}>
        {open ? <FrameBody api={api} history={history} ready={ready} onSeek={onSeek} toggle={toggle} /> : null}
      </div>
    </section>
  );
}

/** 调用方用 FEATURE_FRAME_EXPLAIN 选择这个组件。换片或离开问答时卸下，先前的回复不带进新卡片。 */
export function CardFrames({ active, video, ...props }: Omit<FrameProps, "video"> & { readonly active: boolean; readonly video: VideoKey | null }) {
  return active && video ? <FrameControls key={video} {...props} video={video} /> : null;
}

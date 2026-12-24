// 卡片底部的提问：按回车或点框里的发送图标发出；上面摆这一次的问题和回答，回答里落在送给模型的范围内的时间点能点着跳。
// 正在答时可以停止；规则在 ask.ts。
import { Writing } from "../shared/ui/writing.tsx";
import { type Signal } from "@preact/signals";
import { AnswerText, Stamp } from "../shared/ui/time-links.tsx";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { useComposition } from "../shared/ui/composition.ts";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import { onOldTranscript, transcriptFingerprintOf, type QaRecord } from "../../core/notes/records.ts";
import { StaleTranscriptLine } from "../shared/ui/verdict-block.tsx";
import { readerText } from "./reader-text.ts";
import type { AskState } from "./ask.ts";
import { cardText } from "./text.ts";
import { QUESTION_MAX } from "./quote-question.ts";

export function CardAnswer({ entry, current, onSeek, onNote }: {
  entry: QaRecord; current: string | null; onSeek: (atSec: number) => void; onNote: (at: number | null, text: string) => void;
}) {
  return (
    <>
      {onOldTranscript(transcriptFingerprintOf(entry.derived), current) ? <StaleTranscriptLine /> : null}
      <p class="card-answer-text"><AnswerText entry={entry} onSeek={onSeek} /></p>
      {entry.truncated ? <p class="card-note">{cardPanelText().ask.truncated}</p> : null}
      {entry.citations.map((citation) => (
        <blockquote class="reader-quote">
          <Stamp at={citation.startSeconds} onSeek={onSeek} />{" "}{citation.quote}
        </blockquote>
      ))}
      <button type="button" class="reader-button" onClick={() => onNote(entry.citations[0]?.startSeconds ?? entry.clickable[0] ?? null, entry.answer)}>
        <Icon name="note" />{readerText().notesFromAnswer}
      </button>
    </>
  );
}

export function CardAskBox({
  blocked, draft, current, onNote, hasHistory,
  state,
  onAsk,
  onCancel,
  onSeek,
}: {
  readonly blocked?: boolean;
  readonly hasHistory: boolean;
  readonly draft: Signal<string>;
  readonly current: string | null;
  readonly onNote: (at: number | null, text: string) => void;
  readonly state: AskState;
  readonly onAsk: (question: string, event: { readonly isTrusted: boolean }) => void;
  readonly onCancel: () => void;
  readonly onSeek: (atSec: number) => void;
}) {
  const composition = useComposition();
  const input = useRef<HTMLTextAreaElement>(null);
  const value = draft.value;
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || !field.offsetWidth) return;
    const fit = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + 2}px`;
    };
    fit();
    // 隐藏页签重新显示、字号或宽度改变时重新量。只跟踪宽度，避免改高度反过来触发自身。
    let width = field.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (field.offsetWidth && field.offsetWidth !== width) {
        width = field.offsetWidth;
        fit();
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [value]);
  const t = cardText();
  const shared = cardPanelText();
  const hintId = useId();
  // 没发出去（限频、没设置好、别处在答）：把问题放回框里，不用重打。
  useEffect(() => {
    if (state.phase === "failed" && state.question && !draft.peek()) draft.value = state.question;
  }, [state.phase, state.question, draft]);
  const asking = state.phase === "asking";
  const submit = (event: { isTrusted: boolean }) => {
    if (!event.isTrusted || blocked || asking || !input.current || composition.active.current) return;
    const question = input.current.value;
    if (!question.trim()) {
      input.current.focus({ preventScroll: true });
      return;
    }
    onAsk(question, event);
    input.current.value = "";
    draft.value = "";
  };
  return (
    <section class="card-ask" aria-label={shared.ask.label}>
      {state.phase === "done" && state.entry ? (
        <div class="card-answer" id="card-answer">
          <p class="card-question">{state.entry.question}</p>
          <CardAnswer entry={state.entry} current={current} onSeek={onSeek} onNote={onNote} />
          {state.unsaved ? <p class="card-note">{shared.ask.unsaved}</p> : null}
        </div>
      ) : null}
      {asking ? (
        <div class="card-asking" role="status">
          <Writing text={state.canceling ? t.stopping : shared.ask.answering} active={!state.canceling} />
          <button type="button" class="button" data-variant="text" disabled={state.canceling} onClick={onCancel}>
            {t.stop}
          </button>
        </div>
      ) : null}
      {state.phase === "failed" ? (
        <>
          <p class="card-status" data-tone="error" role="alert">
            {state.error}
          </p>
          <ServiceSaid said={state.said} />
        </>
      ) : null}
      <form class="card-ask-form" onSubmit={(event) => event.preventDefault()}>
        <textarea
          {...composition.input}
          rows={1}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey) return;
            // 选词时让输入法先提交候选字，不把同一次回车当成换行或发送。
            event.preventDefault();
            if (event.isComposing || composition.active.current || event.keyCode === 229) return;
            submit(event);
          }}
          class="card-ask-input"
          id="card-ask-input"
          ref={input}
          aria-label={shared.ask.label}
          aria-describedby={blocked || asking ? undefined : hintId}
          placeholder={shared.ask.placeholder}
          maxLength={QUESTION_MAX}
          value={draft.value}
          disabled={asking}
          onInput={(event) => void (draft.value = event.currentTarget.value)}
        />
        <button
          type="submit"
          class="card-ask-send ask-send"
          aria-label={shared.ask.send}
          aria-keyshortcuts="Enter"
          title={shared.ask.send}
          data-ready={draft.value.trim() ? "" : undefined}
          disabled={asking || blocked}
          onClick={submit}
        >
          <Icon name="enter" />
        </button>
      </form>
      {!blocked && !asking && (
        <p id={hintId} class="card-note">{shared.ask.cost}{hasHistory ? <> {shared.ask.context}</> : null}</p>
      )}
    </section>
  );
}

// 卡片底部的提问：按回车或点框里的发送图标发出；上面摆这一次的问题和回答，回答里落在送给模型的范围内的时间点能点着跳。
// 正在答时可以停止；规则在 ask.ts。
import { useEffect, useRef, useState } from "preact/hooks";
import { citationLabel, answerDisplayParts } from "../../core/qa/citations.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { sharedText } from "../shared/text.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { useComposition } from "../shared/ui/composition.ts";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import type { AskState } from "./ask.ts";
import { cardText } from "./text.ts";

/** 问题最长多少字：再长的不像是在卡片上随手问的。 */
const QUESTION_MAX = 500;

function Answer({ state, onSeek }: { readonly state: AskState; readonly onSeek: (atSec: number) => void }) {
  const entry = state.entry;
  if (!entry) return null;
  const shared = cardPanelText();
  const clickable = new Set(entry.clickable);
  const parts = answerDisplayParts(entry.answer);
  const content = [];
  for (let index = 0; index < parts.length; index++) {
    const { text, seconds } = parts[index]!;
    if (seconds === undefined || !clickable.has(seconds)) {
      content.push(text);
      continue;
    }
    const next = parts[index + 1]?.text ?? "";
    const punctuation = next.match(/^[。，、；：！？]+/)?.[0] ?? "";
    content.push(
      <span class="card-stamp-group" key={index}>
        <button type="button" class="card-stamp" aria-label={sharedText().jumpTo(formatDuration(seconds))} onClick={() => onSeek(seconds)}>
          {citationLabel(text)}
        </button>
        {punctuation}
      </span>,
    );
    if (punctuation) {
      content.push(next.slice(punctuation.length));
      index++;
    }
  }
  return (
    <div class="card-answer" id="card-answer">
      <p class="card-question">{entry.question}</p>
      <p class="card-answer-text">{content}</p>
      {entry.truncated ? <p class="card-note">{shared.ask.truncated}</p> : null}
      {state.unsaved ? <p class="card-note">{shared.ask.unsaved}</p> : null}
    </div>
  );
}

export function CardAskBox({
  blocked,
  state,
  onAsk,
  onCancel,
  onSeek,
}: {
  readonly blocked?: boolean;
  readonly state: AskState;
  readonly onAsk: (question: string, event: { readonly isTrusted: boolean }) => void;
  readonly onCancel: () => void;
  readonly onSeek: (atSec: number) => void;
}) {
  const [draft, setDraft] = useState("");
  const composition = useComposition();
  const input = useRef<HTMLInputElement>(null);
  const t = cardText();
  const shared = cardPanelText();
  // 没发出去（限频、没设置好、别处在答）：把问题放回框里，不用重打。
  useEffect(() => {
    if (state.phase === "failed" && state.question) setDraft((now) => now || state.question);
  }, [state.phase, state.question]);
  const asking = state.phase === "asking";
  return (
    <section class="card-ask" aria-label={shared.ask.label}>
      {state.phase === "done" ? <Answer state={state} onSeek={onSeek} /> : null}
      {asking ? (
        <div class="card-asking" role="status">
          <span>{state.canceling ? t.stopping : shared.ask.answering}</span>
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
        <input
          {...composition.input}
          type="text"
          class="card-ask-input"
          id="card-ask-input"
          ref={input}
          aria-label={shared.ask.label}
          placeholder={shared.ask.placeholder}
          maxLength={QUESTION_MAX}
          value={draft}
          disabled={asking}
          onInput={(event) => setDraft(event.currentTarget.value)}
        />
        <button
          type="submit"
          class="card-ask-send ask-send"
          aria-label={shared.ask.send}
          aria-keyshortcuts="Enter"
          title={shared.ask.send}
          data-ready={draft.trim() ? "" : undefined}
          disabled={asking || blocked}
          onClick={(event) => {
            // 框里按回车也会触发这个按钮。用点击事件判断是不是用户发的。
            if (blocked || !event.isTrusted || asking || !input.current) return;
            if (event.detail === 0 && composition.active.current) return;
            const question = input.current.value;
            if (!question.trim()) {
              input.current.focus();
              return;
            }
            onAsk(question, event);
            input.current.value = "";
            setDraft("");
          }}
        >
          <Icon name="enter" />
        </button>
      </form>
    </section>
  );
}

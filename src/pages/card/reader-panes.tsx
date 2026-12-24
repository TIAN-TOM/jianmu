import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { describe } from "../../core/errors.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { CardAnswer, CardAskBox } from "./ask-view.tsx";
import type { AskState } from "./ask.ts";
import { CaptionActions } from "./caption-actions.tsx";
import { LanguageProgress } from "./language-bar.tsx";
import { CardFrames } from "./card-frames.tsx";
import type { CardActions } from "./card.tsx";
import type { Reader, ReaderSource, Section } from "./reader.ts";
import { quoteQuestion } from "./quote-question.ts";
import { readerText } from "./reader-text.ts";
import { CardNotes } from "./notes-pane.tsx";
import { ReaderNav } from "./reader-nav.tsx";
import { ScrollBody } from "./scroll-body.tsx";
import { TranscriptPane } from "./transcript-pane.tsx";
import type { CardView } from "./view.ts";

const FrameBox = FEATURE_FRAME_EXPLAIN ? CardFrames : null;

interface Props {
  reader: Reader;
  source: ReaderSource;
  actions: CardActions;
  view: CardView;
  ready: boolean | null;
  setup: string;
  ask: AskState;
  children: ComponentChildren;
}

function Questions({ reader, view, ask, actions, ready, setup, onNote }: Omit<Props, "children" | "source"> & {
  onNote: (at: number | null, text: string) => void;
}) {
  const t = readerText();
  const error = reader.historyError.value;
  const entries = reader.history.value.filter((entry) => entry.id !== ask.entry?.id);
  const form = view.canAsk || ask.phase !== "idle";
  return (
    <>
      {ready === false && form ? (
        <div class="reader-empty">
          <p>{setup}</p>
          <button class="reader-button" type="button" onClick={actions.openSettings}>{cardPanelText().openSettings}</button>
        </div>
      ) : null}
      {error ? <p class="card-status" data-tone="error" role="alert">{describe(error.code, error.detail, uiLang.value)}</p> : null}
      {!entries.length && reader.historyReady.value && !error && ready && view.canAsk && ask.phase === "idle" && !reader.question.value
        ? <p class="reader-hint">{t.emptyQuestions}</p> : null}
      {entries.length ? (
        <details class="reader-history">
          <summary>{t.history} ({entries.length})</summary>
          {entries.map((entry) => (
            <details key={entry.id}>
              <summary>{entry.question}</summary>
              <CardAnswer entry={entry} current={view.transcriptFingerprint} onSeek={actions.seek} onNote={onNote} />
            </details>
          ))}
        </details>
      ) : null}
      {reader.suggested.value && form ? (
        <div class="reader-suggest">
          <p>{reader.suggested.value}</p>
          <button type="button" class="reader-button" onClick={() => {
            const old = reader.question.value;
            reader.question.value = reader.suggested.value;
            reader.suggested.value = old;
            document.getElementById("card-ask-input")?.focus({ preventScroll: true });
          }}>{t.swapDraft}</button>
          <button type="button" class="reader-button" onClick={() => { reader.suggested.value = ""; }}>{t.discardQuote}</button>
        </div>
      ) : null}
      {form ? (
        <CardAskBox hasHistory={!!ask.entry || entries.length > 0} draft={reader.question} blocked={ready !== true} state={ask} current={view.transcriptFingerprint}
          onNote={onNote} onAsk={actions.ask} onCancel={actions.cancelAsk} onSeek={actions.seek} />
      ) : (
        <div class="reader-empty">
          <p>{t.needSource}</p>
          <button class="reader-button" type="button" onClick={() => {
            reader.show("transcript");
            document.getElementById("tab-transcript")?.focus({ preventScroll: true });
          }}>{t.seeSource}</button>
        </div>
      )}
    </>
  );
}

function Pane({ name, active, children, footer }: { name: Section; active: Section; children: ComponentChildren; footer?: ComponentChildren }) {
  const seen = useRef(false);
  if (name === active) seen.current = true;
  return (
    <div class="reader-pane" id={`pane-${name}`} role="tabpanel" aria-labelledby={`tab-${name}`} hidden={name !== active}>
      {seen.current ? <ScrollBody id={name === "overview" ? "card-body" : `body-${name}`} label={readerText().tabs[name]}>{children}</ScrollBody> : null}
      {footer}
    </div>
  );
}

export function ReaderPanes({ reader, source, actions, view, ready, setup, ask, children }: Props) {
  const active = reader.section.value;
  const t = readerText();
  const target = useRef<Section | null>(null);
  useLayoutEffect(() => {
    if (!target.current || target.current !== active) return;
    target.current = null;
    const field = active === "questions" ? document.getElementById("card-ask-input") : null;
    (field ?? document.getElementById(`tab-${active}`))?.focus({ preventScroll: true });
    if (field instanceof HTMLTextAreaElement) field.setSelectionRange(field.value.length, field.value.length);
    const body = document.getElementById(`body-${active}`);
    if (body) body.scrollTop = 0;
  }, [active]);

  const onNote = (atSec: number | null, text: string) => {
    target.current = "notes";
    reader.takeNote(atSec, text);
  };
  const onAsk = (text: string) => {
    const existing = reader.question.peek();
    const next = quoteQuestion(text, t.askPrompt);
    reader.suggested.value = existing.trim() && existing.trim() !== next ? next : "";
    if (!existing.trim()) reader.question.value = next;
    target.current = "questions";
    reader.show("questions");
  };
  return (
    <>
      <ReaderNav active={active} onChange={reader.show} />
      {active !== "transcript" ? <LanguageProgress model={reader.languages} /> : null}
      <Pane name="overview" active={active}>{children}</Pane>
      <Pane name="transcript" active={active} footer={active === "transcript" && !reader.importPreview.value ? (
        <CaptionActions reader={reader} onAsk={onAsk} onNote={onNote} />
      ) : null}>
        <TranscriptPane ready={ready} setup={setup} openSettings={actions.openSettings} reader={reader} source={source} card={view} active={active === "transcript"}
          onSeek={actions.seek} onAsk={onAsk} onNote={onNote} />
      </Pane>
      <Pane name="questions" active={active}>
        {FrameBox ? (
          <FrameBox api={source.api} video={source.video} active={active === "questions"} ready={ready} onSeek={actions.seek} />
        ) : null}
        <Questions reader={reader} view={view} ask={ask} actions={actions} ready={ready} setup={setup} onNote={onNote} />
      </Pane>
      <Pane name="notes" active={active}>
        <CardNotes externalModel={reader.notesModel} api={source.api} video={source.video} position={source.position} title={view.title}
          onSeek={actions.seek} active={active === "notes"} {...(reader.note.value ? { seed: reader.note.value } : {})} />
      </Pane>
    </>
  );
}

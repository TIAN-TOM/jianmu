// 显示方式放在搜索旁。只在需要用户决定、任务进行中或出现错误时占用额外空间。
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { describe } from "../../core/errors.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { Writing } from "../shared/ui/writing.tsx";
import type { CardActions } from "./card.tsx";
import type { CardLanguages, SubtitleDisplay } from "./languages.ts";
import { languageText } from "./language-text.ts";
import { cardText } from "./text.ts";

const options: readonly SubtitleDisplay[] = ["original", "translated", "bilingual", "tidy"];

export function LanguagePicker({ model, busy, onChoose }: {
  model: CardLanguages;
  busy: boolean;
  onChoose: () => void;
}) {
  const t = languageText();
  return (
    <select class="reader-track reader-mode" aria-label={t.view} title={t.view} disabled={busy} value={model.mode.value}
      onChange={(e) => {
        const value = options.find((item) => item === e.currentTarget.value);
        if (value) { onChoose(); model.choose(value); }
      }}>
      {options.map((mode) => <option key={mode} value={mode}>{t.modes[mode]}</option>)}
    </select>
  );
}

export function LanguageProgress({ model }: { model: CardLanguages }) {
  const session = model.running();
  if (!session) return null;
  const t = languageText();
  const tidy = session.kind === "tidy";
  const state = session.progress.value;
  const halting = state.phase === "stopping";
  const message = halting ? cardText().stopping : t.working(tidy);
  return (
    <div class="reader-language reader-translating">
      <span role="status"><Writing active={!halting} text={message} /></span>
      {state.total > 0 ? <span class="reader-done" role="progressbar" aria-label={message} aria-valuemin={0}
        aria-valuemax={state.total} aria-valuenow={state.done}>{state.done}/{state.total}</span> : null}
      {state.observing ? <span>{t.joined}</span> : (
        <button class="reader-button" type="button" aria-label={t.stop(tidy)} disabled={halting}
          onClick={(e) => { if (e.isTrusted) session.stop(); }}>{cardText().stop}</button>
      )}
    </div>
  );
}

export interface LanguageSetup {
  readonly ready: boolean | null;
  readonly setup: string;
  readonly openSettings: CardActions["openSettings"];
}

export function LanguageBar({ model, at, active, busy, ready, setup, openSettings }: LanguageSetup & {
  model: CardLanguages;
  at: number | undefined;
  active: boolean;
  busy: boolean;
}) {
  const t = languageText();
  const lang = uiLang.value;
  const session = model.active();
  const offer = model.armed.value;
  const original = model.mode.value === "original";
  const start = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const goBack = () => {
    model.disarm();
    requestAnimationFrame(() => start.current?.focus({ preventScroll: true }));
  };
  useLayoutEffect(() => {
    if (offer) message.current?.focus({ preventScroll: true });
  }, [offer]);
  useLayoutEffect(() => {
    if (!active || busy || !ready) model.disarm();
    return model.disarm;
  }, [model, active, busy, ready, lang]);
  useEffect(() => {
    if (!offer) return;
    const timer = setTimeout(model.disarm, 30_000);
    const hide = () => { if (document.hidden) model.disarm(); };
    document.addEventListener("visibilitychange", hide);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", hide); };
  }, [offer]);
  if (!active) return null;
  if (model.running()) return <LanguageProgress model={model} />;
  if (original || !session) return null;
  const status = session.progress.value;
  const tidy = session.kind === "tidy";
  const load = status.phase === "checking";
  const needsSetup = status.error === "NO_AI_CONFIG" || status.error === "NO_DATA_CONSENT" || (status.phase === "ready" && ready === false);
  const changed = status.error === "VIDEO_CHANGED" || status.error === "NO_TRANSCRIPT";
  const problem = status.error === "SETTINGS_STALE" ? t.stale : changed ? t.unavailable
    : needsSetup ? setup || t.unlock
    : status.error ? describe(status.error, undefined, lang) : status.phase === "failed" ? t.failed : "";
  const pending = session.quote.value;
  if (offer) {
    return (
      <div class="reader-language reader-language-confirm" role="group" aria-labelledby="reader-cost"
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); goBack(); } }}>
        <p tabIndex={-1} id="reader-cost" ref={message}>{t.confirm(offer.target, offer.pending)}</p>
        <button class="reader-button" type="button" onClick={goBack}>{cardText().cancel}</button>
        <button id="reader-languages-start" type="button" class="button" data-variant="primary" disabled={busy || !ready}
          onClick={(event) => { if (active && !busy && ready) model.confirm(event.isTrusted, at); }}>{t.start(tidy)}</button>
      </div>
    );
  }
  if (load) return <div role="status" class="reader-language">{t.checking}</div>;
  if (!problem && status.phase === "finished" && !status.saveFailed) return <span role="status" class="sr-only">{t.saved(tidy)}</span>;
  return (
    <div class="reader-language">
      {problem ? <span role="alert">{problem}</span> : null}
      {status.saveFailed ? <span role="alert">{t.unsaved}</span> : null}
      {status.phase === "stopped" && !problem ? <span role="status">{t.stopped}</span> : null}
      {needsSetup ? (
        <button class="reader-button" type="button" onClick={openSettings}>{cardPanelText().openSettings}</button>
      ) : pending ? (
        <>
          <span>{t.missing(tidy)}</span>
          <button id="reader-prepare" ref={start} class="reader-button reader-begin" type="button" disabled={busy || !ready}
            onClick={(e) => model.arm(e.isTrusted)}>{t.action(pending.target, pending.pending)}</button>
        </>
      ) : status.phase === "failed" || status.phase === "stopped" ? (
        <button type="button" class="reader-button" disabled={busy} onClick={model.check}>{t.check}</button>
      ) : null}
    </div>
  );
}

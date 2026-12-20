// 本片笔记：首次进入才加载，不打开侧边栏，也不调用模型。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { describe, isErrorCode } from "../../core/errors.ts";
import { splitMatches } from "../../core/highlight.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import { NOTE_TEXT_MAX, type NoteItemView } from "../../shared/messages/notes.ts";
import { downloadFile } from "../shared/download.ts";
import { sharedText } from "../shared/text.ts";
import { IconButton } from "../shared/ui/button.tsx";
import { useComposition } from "../shared/ui/composition.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { uiLang } from "../shared/ui-lang.ts";
import { notesExport } from "../sidepanel/files.ts";
import { createCardNotes, type CardNotesDeps, type CardNoteSeed } from "./notes-pane-model.ts";
import { notesPaneText } from "./notes-pane-text.ts";
import { realTimers } from "./timers.ts";

export interface CardNotesProps extends CardNotesDeps {
  readonly title: string;
  readonly onSeek: (atSec: number) => void;
  readonly active: boolean;
  readonly seed?: CardNoteSeed;
  /** 收起卡片会卸载页签。外部模型由当前视频启动和销毁，收起时只暂停列表读取。 */
  readonly externalModel?: ReturnType<typeof createCardNotes>;
}

function marked(text: string, query: string) {
  return query ? splitMatches(text, query).map((part, index) => (part.hit ? <mark key={index}>{part.text}</mark> : part.text)) : text;
}

function Timestamp({ seconds, seek }: { readonly seconds: number; readonly seek: (atSec: number) => void }) {
  const label = formatDuration(seconds);
  return (
    <button type="button" class="card-notes-time" aria-label={sharedText().jumpTo(label)} onClick={() => seek(seconds)}>
      {label}
    </button>
  );
}

function exportFile(rows: readonly NoteItemView[], title: string) {
  // 卡片可在还没有本机字幕时保存手记，这种笔记的快照里可能没有标题。
  const named = rows.map((note) => note.snapshot?.title || !title ? note : { ...note, snapshot: { ...note.snapshot, title } });
  const file = notesExport(named, { grouped: false, title: title || rows[0]?.snapshot?.title || "" }, uiLang.peek());
  if (file) downloadFile(file.fileName, [file.markdown], "text/markdown;charset=utf-8");
}

export function CardNotes({ api, video, title, position, onSeek, active, seed, externalModel }: CardNotesProps) {
  const positionRef = useRef(position);
  positionRef.current = position;
  const model = useMemo(() => externalModel ?? createCardNotes({ api, video, position: () => positionRef.current() }), [api, video, externalModel]);
  const editor = useRef<HTMLTextAreaElement>(null);
  const finder = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const composition = useComposition();
  const t = notesPaneText();
  const lang = uiLang.value;
  const { draft, timing, saving, waiting, search, rows, loading, error, notice, exporting, recentId } = model.state.value;
  const { atSec, text, editing } = draft;
  const query = search.trim();
  const length = text.trim().length;
  const tooLong = length > NOTE_TEXT_MAX;
  const canSave = active && !saving && !timing && !draft.stale && atSec !== null && length > 0 && !tooLong;
  const hasDraft = !!editing || !!text || atSec !== null || timing;
  const showTools = !!search || rows.notes.length > 0 || (loading && searchOpen);
  const compact = !search && !searchOpen && !rows.after && rows.notes.length < 4;
  const feedback = tooLong ? "NOTE_TOO_LONG" : draft.stale ? "stale" : notice;
  const message = !feedback ? "" : isErrorCode(feedback) ? describe(feedback, undefined, lang) : t[feedback];
  const success = feedback === "saved" || feedback === "updated";
  const confirmInButton = success && !hasDraft;

  // 编辑列表后面的笔记时只把卡片内部滚回输入框。
  const focusEditor = () => requestAnimationFrame(() => {
    const node = editor.current;
    if (!node || !node.getClientRects().length) return;
    const body = node.closest<HTMLElement>(".card-body");
    if (body && node.getBoundingClientRect().top < body.getBoundingClientRect().top) body.scrollTop = 0;
    node.focus({ preventScroll: true });
    node.setSelectionRange(node.value.length, node.value.length);
  });
  useLayoutEffect(() => externalModel ? undefined : model.start(), [model, externalModel]);
  useLayoutEffect(() => {
    void model.setActive(active);
    if (!active) setSearchOpen(false);
    return () => { void model.setActive(false); };
  }, [model, active]);
  useLayoutEffect(() => {
    if (model.seed(seed) && active) focusEditor();
  }, [model, seed?.id]);
  // 卡片收起或浏览器切到后台时不消耗确认提示的显示时间。
  useEffect(() => {
    if (!active || !success || !recentId) return;
    let cancel: (() => void) | undefined;
    const schedule = () => {
      cancel?.();
      if (!document.hidden) cancel = realTimers.after(2500, () => model.dismissSaved(recentId));
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => { cancel?.(); document.removeEventListener("visibilitychange", schedule); };
  }, [active, model, success, recentId]);

  const save = () => {
    if (!canSave || composition.active.current) return;
    void model.save().then((saved) => {
      if (saved && model.state.peek().draft.text) focusEditor();
    });
  };
  return (
    <section class="card-notes-pane" aria-label={t.region} hidden={!active}>
      <div class="card-notes-compose">
        <textarea
          {...composition.input}
          ref={editor}
          class="card-notes-input"
          rows={2}
          aria-label={editing ? t.edit(formatDuration(editing.atSec)) : t.editor}
          aria-keyshortcuts="Meta+Enter Control+Enter"
          aria-invalid={tooLong || undefined}
          placeholder={t.placeholder}
          value={text}
          readOnly={saving}
          onInput={(event) => model.input(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && event.isTrusted && !event.isComposing && !composition.active.current) {
              event.preventDefault();
              save();
            }
          }}
        />
        <div class="card-notes-actions">
          <div class="card-notes-position">
            {editing ? <Icon name="edit" /> : null}
            {timing ? <span>{t.timing}</span> : atSec === null ? (
              <button type="button" class="card-notes-pin" onClick={() => void model.capture()}>
                <Icon name="target" />{t.pin}
              </button>
            ) : (
              <>
                <Timestamp seconds={atSec} seek={onSeek} />
                {editing ? null : (
                  <button type="button" class="card-notes-retime" title={t.resetTiming} disabled={saving} onClick={() => void model.capture()}>
                    {t.retime}
                  </button>
                )}
              </>
            )}
          </div>
          <div class="card-notes-save">
            {hasDraft ? (
              <button type="button" class="card-notes-discard" disabled={saving}
                aria-label={editing ? t.cancelEdit : t.discardLabel} title={editing ? t.cancelEdit : t.discardLabel}
                onClick={() => { model.cancel(); focusEditor(); }}>
                {editing ? t.cancelEdit : t.discard}
              </button>
            ) : null}
            <button type="button" class="button" data-variant="primary" data-confirmed={confirmInButton ? "" : undefined} disabled={!canSave} onClick={(event) => {
              if (event.isTrusted) save();
            }}>
              {confirmInButton ? <><Icon name="check" />{t.confirmed}</> : saving ? t.saving : editing ? t.saveEdit : t.save}
            </button>
          </div>
        </div>
        {success && hasDraft ? <div class="card-notes-previous"><Icon name="check" />{t.previous}</div> : null}
      </div>
      <div class="card-notes-status" role="status" aria-live="polite" aria-atomic="true">
        {message ? success ? <span class="sr-only">{hasDraft ? t.previous : message}</span> : <p data-problem="">{message}</p> : null}
        {waiting ? <p>{waiting === 1 ? t.waitingOne : t.waiting(waiting)}</p> : null}
      </div>
      {showTools ? (
        <div class="card-notes-tools" data-compact={compact ? "" : undefined}>
          {compact ? (
            <button type="button" class="card-notes-find" title={t.search} onClick={() => {
              setSearchOpen(true);
              requestAnimationFrame(() => finder.current?.focus({ preventScroll: true }));
            }}>
              <Icon name="search" />{t.searchSmall}
            </button>
          ) : (
            <input ref={finder} type="search" class="card-notes-search" value={search} placeholder={t.search} aria-label={t.search}
              onFocus={() => setSearchOpen(true)} onInput={(event) => model.search(event.currentTarget.value)} />
          )}
          <button type="button" class="button" data-variant="text" aria-label={t.exportAll} title={t.exportAll}
            disabled={exporting || saving} onClick={(event) => {
              if (event.isTrusted) void model.exportNotes((items) => exportFile(items, title));
            }}>
            <Icon name="download" />{exporting ? t.exporting : t.export}
          </button>
        </div>
      ) : null}
      {rows.notes.length ? (
        <ol class="card-notes-list" aria-busy={loading}>
          {rows.notes.map((note) => (
            <li key={note.id} class="card-notes-item" data-editing={note.id === editing?.id ? "" : undefined}
              data-recent={success && recentId === note.id ? "" : undefined}>
              <Timestamp seconds={note.atSec} seek={onSeek} />
              <div class="card-notes-text">
                <p>{note.text ? marked(note.text, query) : t.noText}</p>
                {note.polishing ? <small>{t.polishing}</small> : null}
                {note.quote && note.quote !== note.text ? (
                  <details open={!!query}>
                    <summary>{t.quote}</summary>
                    <p>{marked(note.quote, query)}</p>
                  </details>
                ) : null}
              </div>
              <IconButton icon="edit" label={t.edit(formatDuration(note.atSec))} disabled={!!editing || saving || timing}
                onClick={() => { if (model.edit(note)) focusEditor(); }} />
            </li>
          ))}
        </ol>
      ) : null}
      <div class="card-notes-result" role="status">
        {loading ? t.reading : error || rows.partial || notice === "cannotExport" ? (
          <>
            {error ? describe(error, undefined, lang) : rows.partial ? t.partial : ""}
            <button type="button" class="button" data-variant="text" onClick={() => void model.retry()}>{t.retry}</button>
          </>
        ) : rows.after ? (
          <button type="button" class="button" data-variant="text" onClick={() => void model.reload(true)}>{t.more}</button>
        ) : !rows.notes.length ? query ? t.noResults : hasDraft || notice ? null : t.none : null}
      </div>
    </section>
  );
}

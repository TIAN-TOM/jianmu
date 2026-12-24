// 笔记页签：本视频或全部笔记，按关键词筛；点时间跳过去（别的视频的笔记在新标签页打开），能改、能删、能导出 Markdown。
// 删掉的那一条淡掉、收起，下面的跟着顶上来（shared/ui/list-exit.ts）；筛选和换范围时照旧当场换。
import { Stamp } from "../shared/ui/time-links.tsx";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { splitMatches } from "../../core/highlight.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";

import type { NoteItemView } from "../../shared/messages/notes.ts";
import { Button } from "../shared/ui/button.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { useListExit, type ExitRowProps } from "../shared/ui/list-exit.ts";
import { Menu } from "../shared/ui/menu.tsx";
import { StateBlock } from "../shared/ui/state-block.tsx";
import { copyText } from "./copy.ts";
import { downloadFile } from "../shared/download.ts";
import { notesExport } from "./files.ts";
import type { NotesScope } from "./notes.ts";
import type { Panel } from "./panel.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { panelText } from "./text.ts";

const SCOPES: readonly NotesScope[] = ["video", "all"];

function highlighted(text: string, query: string) {
  return query ? splitMatches(text, query).map((part, index) => (part.hit ? <mark key={index}>{part.text}</mark> : part.text)) : text;
}

interface Draft {
  video: string;
  text: string;
  failed: boolean;
  saving: boolean;
  revision: number;
}
type Edit = (id: string, change: (current: Draft | undefined) => Draft | undefined) => void;

// 保存期间用户可能已经移到搜索框或别的笔记，只在焦点退到页面时归还。
function restoreMenuFocus(button: HTMLButtonElement) {
  const doc = button.ownerDocument;
  if (button.isConnected && doc.activeElement === doc.body) button.focus();
}

function NoteItem({
  draft,
  edit,
  panel,
  note,
  showVideo,
  query,
  row,
  onDelete,
}: {
  readonly draft?: Draft;
  readonly edit: Edit;
  readonly panel: Panel;
  readonly note: NoteItemView;
  readonly showVideo: boolean;
  readonly query: string;
  readonly row: ExitRowProps;
  readonly onDelete: () => void;
}) {
  if (draft?.video !== note.video) draft = undefined;
  const failed = draft?.failed;
  const saving = draft?.saving;
  const here = note.video === panel.follow.target.value.video;
  const time = formatDuration(note.atSec);
  const p = panelText();
  const t = p.notes;
  const input = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const editing = draft !== undefined;
  useLayoutEffect(() => {
    const button = opener.current;
    if (!button) return;
    if (editing) {
      if (button.ownerDocument.activeElement === button) input.current?.focus();
      return;
    }
    opener.current = null;
    restoreMenuFocus(button);
  }, [editing]);

  const save = async (): Promise<void> => {
    if (!draft || draft.saving) return;
    edit(note.id, () => ({ ...draft, saving: true }));
    const problem = await panel.notes.update(note.id, draft.text);
    edit(note.id, (current) => {
      if (!current || (!problem && current.revision === draft.revision)) return undefined;
      return { ...current, saving: false, failed: !!problem };
    });
    if (problem) panel.say(problem);
  };
  return (
    <li class="note" data-id={note.id} {...row}>
      <div class="note-head">
        {here ? (
          <Stamp at={note.atSec} onSeek={panel.seek} />
        ) : (
          <a class="stamp" href={note.url} target="_blank" rel="noreferrer">
            <Icon name="external" />
            {time}
          </a>
        )}
        {showVideo && note.snapshot.title ? (
          <span class="note-video" title={note.snapshot.title}>
            {highlighted(note.snapshot.title, query)}
          </span>
        ) : null}
        {showVideo && note.snapshot.author ? (
          <span class="note-author" title={note.snapshot.author}>
            {highlighted(note.snapshot.author, query)}
          </span>
        ) : null}
        {note.polishing ? <span class="note-flag">{t.polishing}</span> : null}
        <Menu
          label={t.actions}
          context={showVideo && note.snapshot.title ? `${time} · ${note.snapshot.title}` : time}
          items={[
            { label: t.copyText, onSelect: () => void copyText(panel, note.text) },
            { label: t.copyLink, onSelect: () => void copyText(panel, note.url) },
            {
              label: t.edit,
              onSelect: () => {
                // Menu 先把焦点还给本行的入口。已有草稿时直接回到原输入框。
                if (document.activeElement instanceof HTMLButtonElement) opener.current = document.activeElement;
                input.current?.focus();
                edit(note.id, (current) =>
                  current?.video === note.video ? current : { video: note.video, text: note.text, failed: false, saving: false, revision: 0 },
                );
              },
            },
            { label: t.delete, hint: t.deleteHint, danger: true, onSelect: onDelete },
          ]}
        />
      </div>
      {!draft ? (
        <p class="note-text">{highlighted(note.text, query)}</p>
      ) : (
        <div class="note-edit">
          <textarea
            ref={input}
            class="note-input"
            aria-label={t.content}
            value={draft.text}
            onInput={(event) => {
              const text = event.currentTarget.value;
              edit(note.id, (current) => current && { ...current, text, revision: current.revision + 1 });
            }}
            rows={4}
          />
          {failed && <p role="alert">{t.unsaved}</p>}
          <span class="state-actions">
            <Button variant="primary" disabled={saving || !draft.text.trim()} onClick={() => void save()}>
              {failed ? t.retry : t.save}
            </Button>
            {failed && <Button onClick={() => void copyText(panel, draft.text)}>{t.copy}</Button>}
            <Button variant="text" disabled={saving} onClick={() => edit(note.id, () => undefined)}>
              {p.cancel}
            </Button>
          </span>
        </div>
      )}
      {note.quote && note.quote !== note.text ? <blockquote class="note-quote">{highlighted(note.quote, query)}</blockquote> : null}
    </li>
  );
}

export function NotesTab({ panel }: { readonly panel: Panel }) {
  const [query, setQuery] = useState(panel.notes.state.peek().query ?? "");
  const state = panel.notes.state.value;
  const needle = query.trim();
  const [limit, setLimit] = useState(50);
  const end = useRef<HTMLDivElement>(null);
  const [drafts, setDrafts] = useState(() => new Map<string, Draft>());
  const edit: Edit = (id, fn) =>
    setDrafts((previous) => {
      const next = new Map(previous);
      const draft = fn(previous.get(id));
      if (draft) next.set(id, draft);
      else next.delete(id);
      return next;
    });
  useLayoutEffect(
    () =>
      panel.notes.watchEditors?.({
        ids: () => [...drafts.keys()],
        remove: (id) => {
          if (id) edit(id, () => undefined);
          else setDrafts(new Map());
        },
      }),
    [panel, drafts],
  );
  // 同一 textarea 被排序挪动时，浏览器可能把焦点退回 body。
  // 只恢复这次渲染仍在场的原节点，不抢走用户已经移给其他控件的焦点。
  const list=useRef<HTMLOListElement>(null);
  const focused=list.current?.ownerDocument.activeElement;
  // 「全部」按更新时间排序，保存后刚刚获得焦点的菜单按钮也可能随整行移动。
  const menu = focused instanceof HTMLButtonElement && focused.matches('.note-head [aria-haspopup="menu"]') ? focused : null;
  const selection=focused instanceof HTMLTextAreaElement&&list.current?.contains(focused)
    ? {node:focused,start:focused.selectionStart,end:focused.selectionEnd,direction:focused.selectionDirection}
    : undefined;
  useLayoutEffect(()=>{
    if (menu && list.current?.contains(menu)) restoreMenuFocus(menu);
    if(!selection||!list.current?.contains(selection.node))return;
    const {node,start,end,direction}=selection;
    const doc=node.ownerDocument;
    if(doc.activeElement!==doc.body||!node.isConnected)return;
    node.focus({preventScroll:true});
    node.setSelectionRange(start,end,direction);
  });
  const shown = state.notes.filter((note, i) => i < limit || drafts.has(note.id));
  useEffect(() => {
    if (!end.current || (!state.after && limit >= state.notes.length)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (limit < state.notes.length) setLimit((n) => n + 50);
        else if (!state.searching) void panel.notes.more?.();
      },
      { rootMargin: "200px" },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [state, limit]);
  const exit = useListExit(shown, (note) => note.id);
  const noRows = state.loaded && !state.searching && !state.incomplete && !state.skipped && !state.error && !state.after && exit.rows.length === 0;
  // 搜索没命中时仍要能改词。输入了空格也不能让正在使用的输入框消失。
  const emptyScope = noRows && !query && !state.query;
  const p = panelText();
  const t = p.notes;
  const remove = (id: string): void => {
    exit.expect(id);
    void panel.notes.remove(id).then((problem) => {
      if (problem) exit.cancel(id);
      else edit(id, () => undefined);
      panel.say(problem || panelText().notes.deleted);
    });
  };
  const exportNotes = async (): Promise<void> => {
    const all = await panel.notes.complete();
    if (!all) return panel.say(t.exportFailed);
    const title = state.scope === "video" ? (shown[0]?.snapshot.title ?? "") : t.allNotes;
    const file = notesExport(all, { grouped: state.scope === "all", title }, uiLang.peek());
    if (!file) return panel.say(t.nothingToExport);
    downloadFile(file.fileName, [file.markdown], "text/markdown;charset=utf-8");
  };
  return (
    <div class="notes">
      <div class="toolbar">
        <span class="segmented" role="group" aria-label={t.scopeLabel}>
          {SCOPES.map((id) => (
            <button key={id} type="button" class="segment" aria-pressed={state.scope === id} onClick={() => panel.notes.setScope(id)}>
              {t.scopes[id]}
            </button>
          ))}
        </span>
        {!emptyScope && <span class="toolbar-actions">
          <span class="toolbar-count">{state.loaded ? t.count(state.notes.length) : ""}</span>
          <Button
            variant="text"
            onClick={() => void exportNotes()}
            disabled={!shown.length || state.incomplete || state.searching || !!state.skipped || !!state.error}
          >
            <Icon name="download" />
            {t.exportMarkdown}
          </Button>
        </span>}
      </div>
      {!emptyScope && <div class="search-row">
        <input
          class="search-input"
          type="search"
          placeholder={t.searchLabel}
          title={t.searchPlaceholder}
          aria-description={t.searchPlaceholder}
          aria-label={t.searchLabel}
          value={query}
          onInput={(event) => {
            const text = event.currentTarget.value;
            setQuery(text);
            setLimit(50);
            panel.notes.search?.(text.trim());
          }}
        />
      </div>}
      {!emptyScope && <p class="hint">{t.plain}</p>}
      {state.searching && <p role="status">{t.searching}</p>}
      {state.incomplete && <p role="alert">{t.incomplete}</p>}
      {!!state.skipped && <p role="alert">{t.damaged(state.skipped)}</p>}
      {state.error ? (
        <p class="error-line" role="alert">
          {state.error}
        </p>
      ) : null}
      {noRows ? (
        needle ? (
          <p class="empty-line">{p.notFound(needle)}</p>
        ) : (
          <StateBlock title={state.scope === "video" ? t.emptyVideo : t.emptyTitle} impact={t.emptyImpact} />
        )
      ) : (
        <ol ref={list} class="note-list exit-list">
          {exit.rows.map((row) => (
            <NoteItem
              key={row.key}
              draft={drafts.get(row.item.id)}
              edit={edit}
              panel={panel}
              note={row.item}
              showVideo={state.scope === "all"}
              query={needle}
              row={exit.rowProps(row)}
              onDelete={() => remove(row.key)}
            />
          ))}
        </ol>
      )}
      <div ref={end} aria-hidden="true" />
    </div>
  );
}

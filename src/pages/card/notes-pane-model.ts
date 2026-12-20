// 卡片里的笔记只属于一个视频。页签收起时保留草稿，换视频时由调用方销毁。
import { signal } from "@preact/signals";
import { fail, ok, type ErrorCode, type Result } from "../../core/errors.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import { isSeconds } from "../../shared/guards.ts";
import { NOTE_TEXT_MAX, type NoteItemView, type NoteListView } from "../../shared/messages/notes.ts";
import type { PageApi } from "../shared/api.ts";

type NotesApi = Pick<PageApi, "send" | "on">;
export interface CardNoteSeed {
  readonly id: number;
  readonly atSec: number | null;
  readonly text: string;
}

export interface CardNotesDeps {
  readonly api: NotesApi;
  readonly video: VideoKey;
  readonly position: () => Promise<number | null>;
}

interface Draft {
  readonly text: string;
  readonly atSec: number | null;
  readonly editing?: NoteItemView;
  readonly stale?: boolean;
}

interface Rows {
  readonly notes: readonly NoteItemView[];
  readonly after?: NoteListView["after"];
  readonly snapshot?: string;
  readonly partial?: boolean;
}

export type NotesNotice = "saved" | "updated" | "duplicate" | "noTime" | "stale" | "cannotExport" | ErrorCode;
interface State {
  readonly draft: Draft;
  readonly waiting: number;
  readonly timing: boolean;
  readonly saving: boolean;
  readonly exporting: boolean;
  readonly notice?: NotesNotice;
  readonly recentId?: string;
  readonly search: string;
  readonly rows: Rows;
  readonly loading: boolean;
  readonly error?: ErrorCode;
}

const blank = (): Draft => ({ text: "", atSec: null });
const initial = (): State => ({
  draft: blank(), waiting: 0, timing: false, saving: false, exporting: false,
  search: "", rows: { notes: [] }, loading: false,
});

// 数据库先分页再筛选。搜索时跨过空页；点导出时从头读完本片，不能沿用搜索结果或拼接两次恢复的记录。
async function readNotes(
  api: NotesApi, video: VideoKey, current: () => boolean,
  { query, previous, all }: { query?: string; previous?: Rows; all?: boolean },
): Promise<Result<Rows> | null> {
  const notes = new Map((previous?.notes ?? []).map((note) => [note.id, note]));
  let after = previous?.after;
  let snapshot = previous?.snapshot;
  for (;;) {
    const reply = await api.send("notes.list", { video, ...(after ? { after } : {}), ...(query ? { query } : {}) });
    if (!current()) return null;
    if (!reply.ok) return reply;
    const page = reply.value;
    if (page.notes.some((note) => note.video !== video)) return fail("VIDEO_CHANGED");
    if (after && snapshot !== page.snapshot) return ok({ notes: [], partial: true });
    snapshot = page.snapshot ?? undefined;
    for (const note of page.notes) notes.set(note.id, note);
    const partial = !!(page.skipped || page.incomplete || page.snapshot === null);
    const next = page.after;
    // 本片游标按时间、编号递增。遇到没有往前走的页，不能反复读下去。
    if (next && after && (next[0] < after[0] || (next[0] === after[0] && next[1] <= after[1]))) return fail("BACKGROUND_FAILED");
    if (!next || partial || (!all && page.notes.length)) {
      return ok({ notes: [...notes.values()].sort((a, b) => a.atSec - b.atSec), after: next, snapshot, partial });
    }
    after = next;
  }
}

/** 卡片的学习稿和独立笔记导出共用。即使笔记页签从未挂载，也要在读多页期间监听更改。 */
export async function readAllCardNotes(
  api: NotesApi, video: VideoKey, stillCurrent: () => boolean,
): Promise<readonly NoteItemView[] | null> {
  if (!stillCurrent()) return null;
  let changed = false;
  const current = () => !changed && stillCurrent();
  const offNotes = api.on("notes.changed", (message) => {
    if (!message.video || message.video === video) changed = true;
  }, { video });
  const offClear = api.on("data.cleared", () => { changed = true; });
  try {
    const result = await readNotes(api, video, current, { all: true });
    return current() && result?.ok && !result.value.partial ? result.value.notes : null;
  } catch {
    return null;
  } finally {
    offNotes();
    offClear();
  }
}

export function createCardNotes({ api, video, position }: CardNotesDeps) {
  const state = signal(initial());
  const patch = (value: Partial<State>): void => { state.value = { ...state.peek(), ...value }; };
  const queued: Draft[] = [];
  let lastSeed: number | undefined;
  let visible = false;
  let closed = false;
  let clock = 0;
  let read = 0;
  let write = 0;
  let exportId = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  function invalidate(dataChanged = false): void {
    clearTimeout(searchTimer);
    read++;
    exportId++;
    const interrupted = dataChanged && state.peek().exporting;
    patch({ loading: false, exporting: false, ...(interrupted ? { notice: "cannotExport" } : {}) });
  }

  function clear(): void {
    invalidate();
    write++;
    clock++;
    queued.length = 0;
    state.value = initial();
  }

  async function reload(append = false): Promise<void> {
    clearTimeout(searchTimer);
    const { rows, search, loading } = state.peek();
    if (closed || !visible || (append && (loading || !rows.after))) return;
    const request = ++read;
    patch({ loading: true, error: undefined });
    const result = await readNotes(api, video, () => request === read, {
      query: search.trim(), previous: append ? rows : undefined,
    });
    if (!result || request !== read) return;
    if (!result.ok) {
      patch({ loading: false, error: result.code, rows: { notes: [] } });
      return;
    }
    patch({ loading: false, rows: result.value });
  }

  function nextDraft(notice?: NotesNotice, recentId?: string): void {
    clock++;
    const draft = queued.shift() ?? blank();
    patch({ draft, waiting: queued.length, saving: false, timing: false, notice, recentId });
  }

  function start(): () => void {
    closed = false;
    const offNotes = api.on("notes.changed", ({ video: changed, deleted, id }) => {
      if (closed || (changed && changed !== video)) return;
      const { draft, rows, saving } = state.peek();
      if (deleted && !id) {
        clear();
        return;
      }
      invalidate(true);
      if (deleted) patch({ rows: { ...rows, notes: rows.notes.filter((note) => note.id !== id) } });
      if (draft.editing && (!id || draft.editing.id === id)) {
        if (deleted) {
          write++;
          nextDraft("NOTE_NOT_FOUND");
        } else if (!saving) {
          // 侧边栏刚改过这条或刚恢复备份。保留未提交的文字供复制，不把旧正文写回去。
          patch({ draft: { ...draft, stale: true }, notice: "stale" });
        }
      }
      void reload();
    }, { video });
    const offClear = api.on("data.cleared", ({ scope }) => {
      if (scope === "all") {
        clear();
      } else {
        invalidate(true);
        void reload();
      }
    });
    return () => {
      closed = true;
      visible = false;
      offNotes();
      offClear();
      clear();
    };
  }

  async function setActive(value: boolean): Promise<void> {
    if (closed || visible === value) return;
    visible = value;
    if (value) await reload();
    else invalidate();
  }

  function search(value: string): void {
    if (closed || !visible) return;
    clearTimeout(searchTimer);
    read++;
    patch({ search: value, rows: { notes: [] }, loading: true, error: undefined });
    searchTimer = setTimeout(() => void reload(), 150);
  }

  // 只在开始写下第一笔或点了重取时间时读播放器，不用打开页签的时刻，也不把读不到当成片头。
  async function capture(): Promise<void> {
    const { draft, saving } = state.peek();
    if (closed || !visible || saving || draft.editing) return;
    const ticket = ++clock;
    patch({ timing: true, notice: undefined });
    let at: number | null = null;
    try { at = await position(); } catch { /* 播放器没有就绪。 */ }
    if (ticket !== clock) return;
    const atSec = isSeconds(at) ? Math.floor(at) : null;
    patch({ timing: false, draft: { ...state.peek().draft, atSec }, notice: atSec === null ? "noTime" : undefined });
  }

  function input(text: string): void {
    const { draft, timing, saving, notice } = state.peek();
    if (closed || !visible || saving) return;
    patch({ draft: { ...draft, text }, notice: draft.stale || notice === "noTime" ? notice : undefined });
    if (!draft.text.trim() && text.trim() && draft.atSec === null && !timing && !draft.editing) void capture();
  }

  function seed(item?: CardNoteSeed): boolean {
    // 同一视频的摘录编号递增。删笔记后旧页签重挂，也不能把曾经排过的摘录再放进草稿。
    if (closed || !item || !Number.isSafeInteger(item.id) || (lastSeed !== undefined && item.id <= lastSeed) || (item.atSec !== null && !isSeconds(item.atSec))) return false;
    lastSeed = item.id;
    const { draft, saving } = state.peek();
    // 概括性回答可能没有引用，保留文字，等用户选定播放位置。
    const added = { text: item.text, atSec: item.atSec === null ? null : Math.floor(item.atSec) };
    if (saving || draft.editing || draft.text || draft.atSec !== null) {
      queued.push(added);
      patch({ waiting: queued.length });
      return false;
    }
    // 如果只是在等一次手动取时、还没写字，直接采用摘录的时刻，旧回复作废。
    clock++;
    patch({ draft: added, timing: false, notice: undefined });
    return true;
  }

  function edit(note: NoteItemView): boolean {
    const { draft, saving, timing } = state.peek();
    if (closed || !visible || saving || timing || draft.editing || note.video !== video) return false;
    if (draft.text || draft.atSec !== null) queued.unshift(draft);
    patch({ draft: { text: note.text, atSec: note.atSec, editing: note }, waiting: queued.length, notice: undefined });
    return true;
  }

  async function save(): Promise<boolean> {
    const { draft, saving, timing } = state.peek();
    const text = draft.text.trim();
    if (closed || !visible || saving || timing || draft.stale || !text || draft.atSec === null || text.length > NOTE_TEXT_MAX) return false;
    const ticket = ++write;
    patch({ saving: true, notice: undefined });
    const reply = draft.editing
      ? await api.send("notes.update", { video, id: draft.editing.id, text })
      : await api.send("notes.save", { video, atSec: draft.atSec, text });
    if (ticket !== write) return false;
    if (!reply.ok) {
      patch({ saving: false, notice: reply.code });
      return false;
    }
    const { note } = reply.value;
    if (note.video !== video || (draft.editing && note.id !== draft.editing.id)) {
      patch({ saving: false, notice: "VIDEO_CHANGED" });
      return false;
    }
    if ("duplicate" in reply.value && reply.value.duplicate && note.text.trim() !== text) {
      patch({ saving: false, notice: "duplicate" });
      return false;
    }
    nextDraft(draft.editing ? "updated" : "saved", note.id);
    // 自己保存后也更新；关闭页签时不发请求，重新打开再取。
    await reload();
    return ticket === write;
  }

  async function exportNotes(deliver: (notes: readonly NoteItemView[]) => void): Promise<void> {
    if (closed || !visible || state.peek().exporting) return;
    const ticket = ++exportId;
    patch({ exporting: true, notice: undefined });
    const notes = await readAllCardNotes(api, video, () => ticket === exportId);
    if (ticket !== exportId) return;
    patch({ exporting: false });
    if (!notes?.length) return patch({ notice: "cannotExport" });
    deliver(notes);
  }

  return {
    state, start, setActive, reload, input, capture, seed, edit, save, search, exportNotes,
    dismissSaved: (id: string) => {
      const { recentId, notice } = state.peek();
      if (id === recentId && (notice === "saved" || notice === "updated")) patch({ notice: undefined, recentId: undefined });
    },
    retry: () => {
      if (state.peek().notice === "cannotExport") patch({ notice: undefined });
      return reload();
    },
    cancel: () => { if (!state.peek().saving) nextDraft(); },
  };
}

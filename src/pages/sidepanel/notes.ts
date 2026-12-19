// 笔记页签的数据：本视频或全部笔记，跟着笔记广播重读；编辑、删除、从概览的金句存一条。
// 换了视频，旧视频的列表回复作废。
import { signal, type ReadonlySignal } from "@preact/signals";
import { describe } from "../../core/errors.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { NoteItemView } from "../../shared/messages/notes.ts";
import type { PageApi } from "../shared/api.ts";
import type { UiLang } from "../shared/ui-lang.ts";
import { panelTextOf } from "./text.ts";

export type NotesScope = "video" | "all";

export interface NotesState {
  readonly video: VideoKey | null;
  readonly scope: NotesScope;
  readonly loaded: boolean;
  readonly after?: [number, string];
  readonly skipped?: number;
  readonly incomplete?: boolean;
  readonly searching?: boolean;
  readonly query?: string;
  readonly notes: readonly NoteItemView[];
  readonly error: string;
}

export interface NotesStore {
  readonly state: ReadonlySignal<NotesState>;
  readonly videoRevision: ReadonlySignal<number>;
  watchEditors?(observer: { ids: () => string[]; remove: (id?: string) => void }): () => void;
  bind(video: VideoKey | null): void;
  setScope(scope: NotesScope): void;
  search?(query: string): void;
  more?(): Promise<void>;
  /** 笔记层导出当前筛选结果。学习稿传入视频，只读这个视频的全部笔记。 */
  complete(video?: VideoKey): Promise<readonly NoteItemView[] | null>;
  /** 存一条已经整理好的笔记（不再过模型）；回一句给用户看的结果。 */
  save(atSec: number, text: string): Promise<string>;
  update(id: string, text: string): Promise<string>;
  remove(id: string): Promise<string>;
  stop(): void;
}

/** 本视频的笔记按时间点排，全部笔记按最近改过的排。 */
export function sortNotes(notes: readonly NoteItemView[], scope: NotesScope): NoteItemView[] {
  return [...notes].sort(scope === "video" ? (a, b) => a.atSec - b.atSec : (a, b) => b.updatedAt - a.updatedAt);
}

export function createNotesStore({ api, lang }: { readonly api: Pick<PageApi, "send" | "on">; readonly lang: () => UiLang }): NotesStore {
  const state = signal<NotesState>({ video: null, scope: "video", loaded: false, notes: [], error: "" });
  let generation = 0;
  let changes = 0;
  const videoRevision = signal(0);
  // 同一条笔记只接收最后一次刷新。不同笔记的请求仍可独立完成。
  const pendingRefresh = new Map<string, number>();
  let editors: Parameters<NonNullable<NotesStore["watchEditors"]>>[0] | undefined;
  const off = api.on("notes.changed", ({ video, id, deleted }) => {
    if (deleted) editors?.remove(id);
    const now = state.peek();
    if (video === undefined || video === now.video) videoRevision.value++;
    if (now.scope !== "all" && video !== undefined && video !== now.video) return;
    changes++;
    if (!id || fetching || !now.loaded || now.skipped || now.error) {
      void reload();
      return;
    }
    void refresh(id);
  });
  async function refresh(id: string) {
    const { scope, video, query } = state.peek();
    const requested = generation;
    const revision = changes;
    pendingRefresh.set(id, revision);
    const reply = await api.send("notes.list", { id, ...(scope === "video" && video ? { video } : {}), ...(query ? { query } : {}) });
    if (pendingRefresh.get(id) !== revision) return;
    pendingRefresh.delete(id);
    if (requested !== generation) {
      if (state.peek().scope === scope && state.peek().video === video) void reload();
      return;
    }
    if (!reply.ok) {
      state.value = { ...state.peek(), error: describe(reply.code, reply.detail, lang()) };
      return;
    }
    const current = state.peek();
    const rows = current.notes.filter((item) => item.id !== id);
    rows.push(...reply.value.notes);
    state.value = { ...current, notes: sortNotes(rows, scope) };
  }

  let fetching = false;
  async function reload(append = false): Promise<void> {
    if (append && fetching) return;
    // 全量重读会覆盖旧快照。翻页保留已有记录，期间到达的更新仍需重核。
    if (!append) pendingRefresh.clear();
    const asked = ++generation;
    const previous = state.peek();
    const { video, scope, query = "" } = previous;
    if (scope === "video" && !video) {
      fetching = false;
      state.value = { ...previous, loaded: true, notes: [], error: "", after: undefined, searching: false, skipped: 0 };
      return;
    }
    fetching = true;
    let after = append ? previous.after : undefined;
    let skipped = append ? (previous.skipped ?? 0) : 0;
    const pinned = new Set(editors?.ids().filter((id) => previous.notes.some((n) => n.id === id)) ?? []);
    const moreNeeded = () => items.size < previous.notes.length || (!append && pinned.size > 0);
    const items = new Map((append ? previous.notes : []).map((n) => [n.id, n]));
    try {
      do {
        const reply = await api.send("notes.list", {
          ...(scope === "video" && video ? { video } : {}),
          ...(after ? { after } : {}),
          ...(query ? { query } : {}),
        });
        if (asked !== generation) return;
        if (!reply.ok) {
          state.value = { ...state.peek(), loaded: true, error: describe(reply.code, reply.detail, lang()), searching: false };
          return;
        }
        after = reply.value.after;
        skipped += reply.value.skipped ?? 0;
        for (const note of reply.value.notes) {
          items.set(note.id, note);
          pinned.delete(note.id);
        }
        // Retain mounted editors until their replacement has arrived.
        if (!after || append || !moreNeeded()) {
          state.value = {
            ...previous,
            loaded: true,
            notes: sortNotes([...items.values()], scope),
            after,
            skipped,
            incomplete: reply.value.incomplete,
            searching: !!(query && after),
            error: "",
          };
        }
      } while (after && (query || moreNeeded()));
    } finally {
      if (asked === generation) fetching = false;
    }
  }

  return {
    watchEditors(observer) {
      editors = observer;
      return () => {
        if (editors === observer) editors = undefined;
      };
    },
    search(query) {
      state.value = { ...state.peek(), query, notes: [], after: undefined, searching: !!query, loaded: false, skipped: 0 };
      void reload();
    },
    more: async () => {
      if (state.peek().after) await reload(true);
    },
    async complete(video) {
      const snapshot = state.peek();
      if (video !== undefined && video !== snapshot.video) return null;
      if (!video) {
        if (!snapshot.loaded || snapshot.error || snapshot.incomplete || snapshot.skipped || fetching || pendingRefresh.size) return null;
        if (!snapshot.after) return snapshot.notes;
      }
      const asked = generation;
      const version = video ? videoRevision.peek() : changes;
      const target = video ?? (snapshot.scope === "video" ? snapshot.video : null);
      const query = video ? "" : snapshot.query;
      // 抽屉里的列表可能经过筛选，甚至来自别的视频。学习稿从第一页单独读，不改变抽屉。
      const all = new Map<string, NoteItemView>();
      if (!video) for (const note of snapshot.notes) all.set(note.id, note);
      let after = video ? undefined : snapshot.after;
      let token: string | undefined;
      do {
        const reply = await api.send("notes.list", {
          ...(after ? { after } : {}),
          ...(target ? { video: target } : {}),
          ...(query ? { query } : {}),
        });
        if (!reply.ok || reply.value.incomplete || reply.value.skipped) return null;
        if (video ? version !== videoRevision.peek() : asked !== generation || version !== changes) return null;
        if (reply.value.snapshot === null || (video && after && token !== reply.value.snapshot)) return null;
        token = reply.value.snapshot;
        for (const n of reply.value.notes) {
          if (target && n.video !== target) return null;
          all.set(n.id, n);
        }
        after = reply.value.after;
      } while (after);
      return [...all.values()];
    },
    state,
    videoRevision,
    bind(video) {
      if (video === state.peek().video) return;
      videoRevision.value++;
      state.value = {
        ...state.peek(),
        video,
        after: undefined,
        loaded: false,
        notes: state.peek().scope === "video" ? [] : state.peek().notes,
      };
      void reload();
    },
    setScope(scope) {
      if (scope === state.peek().scope) return;
      state.value = { ...state.peek(), scope, after: undefined, loaded: false, notes: [] };
      void reload();
    },
    async save(atSec, text) {
      const video = state.peek().video;
      if (!video) return "";
      const reply = await api.send("notes.save", { video, atSec: Math.max(0, Math.floor(atSec)), text });
      if (!reply.ok) return describe(reply.code, reply.detail, lang());
      const t = panelTextOf(lang()).notes;
      return reply.value.duplicate ? t.duplicate : t.saved;
    },
    async update(id, text) {
      const reply = await api.send("notes.update", { id, text });
      if (!reply.ok) return describe(reply.code, reply.detail, lang());
      return "";
    },
    async remove(id) {
      const reply = await api.send("notes.delete", { id });
      if (!reply.ok) return describe(reply.code, reply.detail, lang());
      return "";
    },
    stop() {
      videoRevision.value++;
      generation += 1;
      pendingRefresh.clear();
      fetching = false;
      off();
    },
  };
}

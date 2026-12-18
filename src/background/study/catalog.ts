import { type StoreName, STUDY_MARKER, STUDY_TABLES, STORE_NAMES, RATINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY } from "../../shared/names.ts";
import { isQuotaError, readItem, type StorageArea } from "../../platform/storage.ts";
import { request, studyDatabase } from "../../platform/study-db.ts";
import { ensure, generate, identity, localKind, seal, token, unseal, verify, type Box, type Keys, type Kind, type Row } from "./cipher.ts";

export const kinds: Kind[] = [
  "notes",
  "imports",
  "overviews",
  "qa",
  "translations",
  "channels",
  RATINGS_STORAGE_KEY,
  TRIAGE_STORAGE_KEY,
  "cache",
];
export interface Entry {
  kind: Kind;
  key: string;
  id: string;
  version: string;
  video?: string;
  second?: number;
  time?: number;
  source?: string;
  edited?: boolean;
}
export type Phase = "copy" | "waiting" | "verify" | "clean" | "ready";
interface State {
  id: "state";
  group: string;
  revision: string;
  phase: Phase;
  waitingAt: number;
  shards: Record<string, string>;
  remaining: Record<string, string>;
  local: Record<string, "original" | "removing" | "absent">;
  proof: string;
}
type Db = ReturnType<typeof studyDatabase>;
const shard = (e: Entry) => e.kind + "." + e.id[0];
const binding = (e: Entry) => ["row", e.kind, e.version, e.video ?? null, e.second ?? null, e.time ?? null];
const next = () => crypto.randomUUID();

async function sign(keys: Keys, state: State) {
  state.proof = await token(keys, "state", { ...state, proof: "" });
  return state;
}
export async function sources(db: Db, local: StorageArea) {
  const original = new Map<Kind, Set<string>>();
  await db.tx(STORE_NAMES, false, async (table) => {
    for (const kind of STORE_NAMES) {
      const ids = await request(table(kind).getAllKeys());
      ensure(ids.every((key) => typeof key === "string"));
      original.set(kind, new Set(ids));
    }
  });
  for (const kind of [RATINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY] as const)
    original.set(kind, new Set((await readItem(local, kind)) === undefined ? [] : [kind]));
  return original;
}

async function inventory(pair: Keys, kind: StoreName, ids: Set<string>) {
  return token(pair, "legacy-keys", kind, [...ids].sort());
}
async function load(db: Db, local: StorageArea, old: Map<Kind, Set<string>>) {
  const legacy = [...old.values()].some((set) => set.size);
  const marker = await readItem(local, STUDY_MARKER);
  const saved = await db.tx(STUDY_TABLES, false, async (t) => ({
    keys: (await request(t("studyKeys").get("pair"))) as Keys | undefined,
    state: (await request(t("studyState").get("state"))) as State | undefined,
    pages: (await request(t("studyIndex").getAll())) as Box[],
    count: await request(t("studyRows").count()),
  }));
  if (!saved.keys && !saved.state) {
    ensure(!marker && !saved.pages.length && !saved.count);
    const pair = await generate();
    const remaining: Record<string, string> = {};
    for (const kind of STORE_NAMES) remaining[kind] = await inventory(pair, kind, old.get(kind)!);
    const localSources: State["local"] = {};
    for (const k of [TRIAGE_STORAGE_KEY, RATINGS_STORAGE_KEY] as const) localSources[k] = old.get(k)!.size ? "original" : "absent";
    const initial = await sign(pair, {
      local: localSources,
      remaining,
      id: "state",
      group: pair.group,
      revision: next(),
      phase: legacy ? "copy" : "ready",
      waitingAt: 0,
      shards: {},
      proof: "",
    });
    try {
      await db.tx(STUDY_TABLES, true, async (t) => {
        if (await request(t("studyState").count())) return;
        for (const name of STUDY_TABLES) ensure(!(await request(t(name).count())));
        t("studyKeys").add(pair);
        t("studyState").add(initial);
      });
    } catch (error) {
      // Only uninitialised legacy installations may read without a durable key pair.
      // A failed candidate never encrypts records, and no write can target the old tables.
      if (!legacy || !isQuotaError(error)) throw error;
      await db.tx(STUDY_TABLES, false, async (t) => {
        for (const name of STUDY_TABLES) ensure(!(await request(t(name).count())));
      });
      return {
        keys: pair,
        state: initial,
        catalog: new Map<Kind, Map<string, Entry>>(kinds.map((k) => [k, new Map()])),
        buckets: new Map<string, Map<string, Entry>>(),
        missing: 0,
        readOnly: true,
      };
    }
    db.close();
    return null;
  }
  const { keys, state, pages, count } = saved;
  ensure(keys && state && (!marker || marker === keys.group) && state.group === keys.group);
  await verify(keys);
  ensure(state.proof === (await token(keys, "state", { ...state, proof: "" })));
  for (const kind of STORE_NAMES) ensure(state.remaining[kind] === (await inventory(keys, kind, old.get(kind)!)));
  for (const kind of [TRIAGE_STORAGE_KEY, RATINGS_STORAGE_KEY] as const) {
    const status = state.local[kind];
    ensure(status === "removing" || status === (old.get(kind)!.size ? "original" : "absent"));
  }
  ensure(pages.length === Object.keys(state.shards).length);
  const catalog = new Map<Kind, Map<string, Entry>>(kinds.map((k) => [k, new Map()]));
  const buckets = new Map<string, Map<string, Entry>>();
  await Promise.all(
    pages.map(async (box) => {
      const stamp = state.shards[box.id];
      ensure(stamp);
      const entries = await unseal<Entry[]>(keys, box, box.id, ["index", stamp]);
      const bucket = new Map<string, Entry>();
      for (const e of entries) {
        const rows = catalog.get(e.kind);
        ensure(rows && !rows.has(e.key) && shard(e) === box.id);
        rows.set(e.key, e);
        bucket.set(e.key, e);
      }
      buckets.set(box.id, bucket);
    }),
  );
  const total = [...catalog.values()].reduce((n, map) => n + map.size, 0);
  ensure(total >= count);
  let readOnly = false;
  if (!marker) {
    try {
      await local.set({ [STUDY_MARKER]: keys.group });
    } catch (error) {
      if (!isQuotaError(error)) throw error;
      readOnly = true;
    }
  }
  return { keys, state, catalog, buckets, missing: total - count, readOnly };
}

export async function catalogFor(db: Db, local: StorageArea) {
  const old = await sources(db, local);
  const legacy = [...old.values()].some((set) => set.size);
  const first = await load(db, local, old);
  const loaded = first ?? (await load(db, local, old));
  ensure(loaded);
  const { keys, catalog, buckets } = loaded;
  let state = loaded.state;
  ensure(!legacy || state.phase !== "ready");
  const index = (k: Kind) => catalog.get(k)!;
  const errors = new Set<string>();
  // Derived only from the authenticated directory. No plaintext search terms are persisted.
  const byVideo = new Map<string, Set<string>>();
  function associate(e: Entry, add: boolean) {
    if (!e.video) return;
    const keys = [JSON.stringify([e.kind, e.video])];
    if (e.kind === "notes") keys.push(JSON.stringify([e.kind, e.video, e.second]));
    for (const group of keys) {
      if (add) {
        if (!byVideo.has(group)) byVideo.set(group, new Set());
        byVideo.get(group)!.add(e.key);
      } else {
        const bucket = byVideo.get(group);
        bucket?.delete(e.key);
        if (!bucket?.size) byVideo.delete(group);
      }
    }
  }
  for (const map of catalog.values()) for (const e of map.values()) associate(e, true);
  function related(kind: Kind, video: string, at?: number) {
    return [...(byVideo.get(JSON.stringify(at === undefined ? [kind, video] : [kind, video, at])) ?? [])];
  }
  async function checkKeys() {
    if (loaded?.readOnly) throw new DOMException("Quota", "QuotaExceededError");
    const pair = await db.tx(["studyKeys"], false, (t) => request(t("studyKeys").get("pair")));
    ensure(pair?.group === keys.group);
    await verify(pair);
    ensure(pair.proof === keys.proof && (await unseal(pair, keys.check, "check", [keys.proof])) === "study-v1");
  }

  async function originals(kind: Kind, ids: string[]) {
    if (!ids.length) return [];
    return localKind(kind)
      ? [await readItem(local, kind)]
      : db.tx([kind], false, (t) => Promise.all(ids.map((id) => request(t(kind).get(id)))));
  }

  async function read(kind: Kind, ids: string[], partial = false) {
    const meta = index(kind);
    const current = ids.filter((id) => meta.has(id));
    const legacyIds = ids.filter((id) => !meta.has(id) && old.get(kind)!.has(id));
    const raw = await originals(kind, legacyIds);
    const boxes: Box[] = current.length
      ? await db.tx(["studyRows"], false, (t) => Promise.all(current.map((id) => request(t("studyRows").get(meta.get(id)!.id)))))
      : [];
    const values = new Map<string, unknown>();
    async function checked(key: string, get: () => Promise<unknown>) {
      const tag = JSON.stringify([kind, key]);
      try {
        const value = await get();
        ensure(identity(kind, value) === key);
        values.set(key, value);
        errors.delete(tag);
      } catch {
        errors.add(tag);
        if (!partial) throw new Error("StudyIntegrity");
      }
    }
    await Promise.all([
      ...legacyIds.map((key, i) => checked(key, async () => raw[i])),
      ...current.map((key, i) =>
        checked(key, async () => {
          const e = meta.get(key)!;
          const value = await unseal<Row>(keys, boxes[i]!, e.id, binding(e));
          ensure(e.id === (await token(keys, "key", kind, key)));
          ensure(value.video === e.video && value.atSec === e.second && (value.updatedAt ?? value.timestamp ?? value.createdAt) === e.time);
          return value;
        }),
      ),
    ]);
    return ids.map((id) => values.get(id)).filter((v) => v !== undefined) as Row[];
  }

  // Every change, including source removal, advances the compare-and-swap revision.
  // Only the affected encrypted directory shards are rewritten.
  async function change(
    kind: Kind,
    put: readonly unknown[] = [],
    remove: readonly string[] = [],
    mode: "write" | "copy" | "clean" | "purge" = "write",
    phase?: Phase,
  ) {
    await checkKeys();
    const meta = index(kind);
    const originalsSet = old.get(kind)!;
    const updates = new Map<string, Entry>();
    const boxes: Box[] = [];
    const deleting = mode === "clean" ? [] : remove;
    const ids = put.map((v) => identity(kind, v));
    ensure(new Set(ids).size === ids.length);
    if (mode === "write") {
      const existing = [...ids, ...remove].filter((id) => meta.has(id) || originalsSet.has(id));
      if (existing.length) await read(kind, existing);
    }
    const raw =
      mode === "copy"
        ? put
        : await originals(
            kind,
            ids.filter((id) => originalsSet.has(id)),
          );
    const proofs = new Map<string, string>();
    await Promise.all(raw.map(async (v) => proofs.set(identity(kind, v), await token(keys, "source", kind, v))));
    await Promise.all(
      put.map(async (v, i) => {
        const key = ids[i]!;
        const previous = meta.get(key);
        const source = proofs.get(key);
        if (mode === "copy") ensure(!previous);
        if (originalsSet.has(key)) ensure(source && (!previous?.source || previous.source === source));
        const row = v as Row;
        const id = await token(keys, "key", kind, key);
        const entry: Entry = {
          kind,
          key,
          id,
          version: next(),
          video: row.video as string,
          second: row.atSec as number,
          time: (row.updatedAt ?? row.timestamp ?? row.createdAt) as number,
          source,
          edited: mode === "write",
        };
        boxes.push(await seal(keys, id, binding(entry), v));
        updates.set(key, entry);
      }),
    );
    const dirty = new Map<string, Map<string, Entry>>();
    function touch(e: Entry) {
      const name = shard(e);
      if (!dirty.has(name)) dirty.set(name, new Map(buckets.get(name)));
      return dirty.get(name)!;
    }
    for (const id of deleting) {
      const e = meta.get(id);
      if (e) touch(e).delete(id);
    }
    for (const e of updates.values()) touch(e).set(e.key, e);
    const nextState = { ...state, revision: next(), shards: { ...state.shards }, phase: phase ?? state.phase };
    if (!localKind(kind) && remove.some((id) => originalsSet.has(id))) {
      const remaining = new Set(originalsSet);
      for (const id of remove) remaining.delete(id);
      nextState.remaining = { ...state.remaining, [kind]: await inventory(keys, kind, remaining) };
    }
    if (localKind(kind) && remove.length) nextState.local = { ...state.local, [kind]: "removing" };
    if (phase === "ready") nextState.local = { [TRIAGE_STORAGE_KEY]: "absent", [RATINGS_STORAGE_KEY]: "absent" };
    if (phase === "waiting") nextState.waitingAt = Date.now();
    const pages = await Promise.all(
      [...dirty].map(async ([name, items]) => {
        if (!items.size) {
          delete nextState.shards[name];
          return name;
        }
        const stamp = (nextState.shards[name] = next());
        return seal(keys, name, ["index", stamp], [...items.values()]);
      }),
    );
    await sign(keys, nextState);
    if (phase === "ready")
      for (const name of [RATINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY]) ensure((await readItem(local, name)) === undefined);
    await db.tx([...STUDY_TABLES, ...(phase === "ready" ? STORE_NAMES : localKind(kind) ? [] : [kind])], true, async (t) => {
      const active: State = await request(t("studyState").get("state"));
      ensure(active?.revision === state.revision && active.proof === state.proof && (await request(t("studyKeys").count())) === 1);
      if (!localKind(kind)) {
        for (const key of remove) t(kind).delete(key);
        if (phase === "ready") for (const name of STORE_NAMES) ensure(!(await request(t(name).count())));
      }
      for (const key of deleting) {
        const e = meta.get(key);
        if (e) t("studyRows").delete(e.id);
      }
      for (const box of boxes) t("studyRows").put(box);
      for (const page of pages) typeof page === "string" ? t("studyIndex").delete(page) : t("studyIndex").put(page);
      t("studyState").put(nextState);
    });
    state = nextState;
    for (const [name, bucket] of dirty) buckets.set(name, bucket);
    for (const key of [...deleting, ...updates.keys()]) {
      const before = meta.get(key);
      if (before) associate(before, false);
      meta.delete(key);
    }
    for (const e of updates.values()) {
      meta.set(e.key, e);
      associate(e, true);
    }
    if (localKind(kind) && remove.length) {
      if (mode === "clean") {
        const original = await readItem(local, kind);
        ensure(meta.get(kind)?.source === (await token(keys, "source", kind, original)));
      }
      await local.remove(kind);
      ensure((await readItem(local, kind)) === undefined);
      const finished = await sign(keys, { ...state, revision: next(), local: { ...state.local, [kind]: "absent" } });
      await db.tx(["studyState"], true, async (t) => {
        const table = t("studyState");
        ensure((await request(table.get("state")))?.revision === state.revision);
        table.put(finished);
      });
      state = finished;
    }
    for (const key of remove) originalsSet.delete(key);
  }
  return {
    keys,
    old,
    errors,
    index,
    related,
    checkKeys,
    originals,
    read,
    change,
    missing: loaded.missing,
    readOnly: loaded.readOnly,
    get state() {
      return state;
    },
  };
}
export type Catalog = Awaited<ReturnType<typeof catalogFor>>;

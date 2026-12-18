import { intact } from "../../core/backup/integrity.ts";
import { ensure, identity, token, type Kind } from "./cipher.ts";
import { kinds, type Catalog } from "./catalog.ts";

// 仅按耗时缩小批次会把一次短暂的磁盘拥堵延续到整次升级。
// 字节预算另行约束，遇到大记录不让后续批次突破本轮实测上限。
export function nextBatch(limit: number, elapsed: number, ceiling: number) {
  if (elapsed > 35) return Math.max(1, Math.ceil(limit / 2));
  if (elapsed < 18) return Math.min(ceiling, limit + Math.max(1, Math.ceil(limit / 2)));
  return limit;
}

// Source ids never leave memory. The encrypted directory doubles as the durable copy journal.
// Reopening rechecks the committed copies before advancing to the next phase.
export async function* migrate(c: Catalog, startup: number, live: () => boolean) {
  const { old, index, keys, change, read, originals } = c;
  if (c.state.phase === "ready") return;
  if (c.state.phase === "waiting") {
    if (startup <= c.state.waitingAt) return;
    await change("notes", [], [], "copy", "verify");
  }
  async function check(kind: Kind, ids: string[]) {
    const rows = await read(kind, ids);
    const raw = await originals(kind, ids);
    ensure(rows.length === ids.length && raw.length === ids.length);
    await Promise.all(
      ids.map(async (key, i) => {
        const e = index(kind).get(key);
        ensure(e && identity(kind, raw[i]) === key && e.source === (await token(keys, "source", kind, raw[i])));
        ensure(e.edited || JSON.stringify(rows[i]) === JSON.stringify(raw[i]));
        if (kind === "qa" || kind === "notes" || kind === "overviews" || kind === "translations") {
          if (!intact(kind, raw[i]) || !intact(kind, rows[i])) {
            c.errors.add(JSON.stringify([kind, key]));
            throw new Error("StudyProjection");
          }
        }
      }),
    );
  }
  while (c.state.phase === "copy" || c.state.phase === "verify" || c.state.phase === "clean") {
    const phase = c.state.phase;
    ensure(!c.missing);
    for (const kind of kinds) {
      const legacy = old.get(kind)!;
      const ids = [...legacy];
      // Legacy imports have no per-note size bound. Split a large batch before crypto.
      let limit = kind === "notes" ? 48 : 1;
      let ceiling = limit;
      for (let offset = 0; offset < ids.length;) {
        yield;
        if (!live()) return;
        const start = performance.now();
        const batch = ids.slice(offset, offset + limit).filter((id) => legacy.has(id));
        offset += limit;
        if (!batch.length) continue;
        const absent = batch.filter((key) => !index(kind).has(key));
        if (absent.length) {
          ensure(phase === "copy");
          const raw = await originals(kind, absent);
          const bytes = new TextEncoder().encode(JSON.stringify(raw)).byteLength;
          if (bytes > 512 * 1024 && limit > 1) {
            offset -= limit;
            ceiling = limit = Math.max(1, Math.floor(limit / 2));
            continue;
          }
          if (bytes > 512 * 1024) {
            const estimate = await navigator.storage.estimate();
            if (estimate.quota && estimate.usage && estimate.quota - estimate.usage < bytes)
              throw new DOMException("Quota", "QuotaExceededError");
          }
          await change(kind, raw, [], "copy");
        }
        await check(kind, batch);
        if (phase === "clean") await change(kind, [], batch, "clean");
        limit = nextBatch(limit, performance.now() - start, ceiling);
      }
      if (phase === "verify") {
        const active = [...index(kind).keys()].filter((key) => !legacy.has(key));
        while (active.length) {
          yield;
          if (!live()) return;
          await read(
            kind,
            active.splice(0, kind === "notes" ? 48 : 1).filter((id) => index(kind).has(id)),
          );
        }
      }
    }
    if (phase === "copy") {
      await change("notes", [], [], "copy", "waiting");
      return;
    }
    await change("notes", [], [], "copy", phase === "verify" ? "clean" : "ready");
  }
}

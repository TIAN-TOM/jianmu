// 备份经长连接分段传：扩展的单条消息有大小上限，整份备份大了一次传不过去。
// 导出：后台先报每类多少条，再一段段发记录，这里拼回整份。导入：这里先认格式、读出记录，
// 再一段段发给后台合并，每段等后台回了才发下一段；计数按主键去重，和整份一次合并算出来的一样。
// 导出交给下载、导入读所选文件也在这里，都回一句给用户看的结果。
import { fileCheck, verifiedFile } from "../../core/backup/file-check.ts";
import { transferProof } from "../../core/backup/integrity.ts";
import { BACKUP_KIND, BACKUP_VERSION, readBackup, type Backup } from "../../core/backup/format.ts";
import type { TranslationRecord } from "../../core/notes/records.ts";
import { joinParts, splitBackup, type BackupPart } from "../../core/backup/parts.ts";
import { RECORD_KINDS, type ImportedBackup, type RecordKind } from "../../core/backup/records.ts";
import { fail, ok, type ErrorCode, type Failure, type Result } from "../../core/errors.ts";
import type { PortEvent, PortName } from "../../shared/messages.ts";
import type { BackupImportReply, ImportCount } from "../../shared/messages/data.ts";
import type { PageApi, PagePort } from "../shared/api.ts";
import type { UiLang } from "../shared/ui-lang.ts";
import type { Status } from "./ai-status.ts";
import { textOf } from "./text.ts";

type Closed = { readonly type: "closed"; readonly code: ErrorCode };

interface Channel<P extends PortName> {
  readonly port: PagePort<P>;
  /** 下一条后台发来的消息；断开了就是 closed。 */
  readonly next: () => Promise<PortEvent<P> | Closed>;
}

function open<P extends PortName>(api: Pick<PageApi, "connect">, name: P): Channel<P> {
  const events: (PortEvent<P> | Closed)[] = [];
  let waiting: ((event: PortEvent<P> | Closed) => void) | null = null;
  const deliver = (event: PortEvent<P> | Closed): void => {
    const resolve = waiting;
    waiting = null;
    if (resolve) resolve(event);
    else events.push(event);
  };
  const port = api.connect(name, { onEvent: deliver, onClose: (code) => deliver({ type: "closed", code }) });
  return {
    port,
    next: () => {
      const event = events.shift();
      return event ? Promise.resolve(event) : new Promise((resolve) => void (waiting = resolve));
    },
  };
}

/** 后台说了原因的用那个码，没说就断了的算中途断开。 */
function stopped(event: { readonly type: string; readonly code?: ErrorCode }): ErrorCode {
  return (event.type === "port.error" || event.type === "closed") && event.code ? event.code : "BACKGROUND_DROPPED";
}

/** 从后台取一份完整的备份：条数和开头报的对不上就算没传完。 */
export async function receiveBackup(api: Pick<PageApi, "connect">, partial = false): Promise<Result<Backup & { skipped?: number }>> {
  const proof = transferProof();
  const { port, next } = open(api, "backup.export");
  try {
    if (!port.post(partial ? { type: "start", partial: true } : { type: "start" })) return fail(stopped(await next()));
    const first = await next();
    if (first.type !== "head") return fail(stopped(first));
    const parts: BackupPart[] = [];
    for (;;) {
      const event = await next();
      if (event.type === "part") {
        if (proof.add(event.part) !== event.seq) return fail("BACKGROUND_DROPPED");
        parts.push(event.part);
        continue;
      }
      if (event.type !== "end") return fail(stopped(event));
      if (!(await proof.matches(event)) || event.unknownCount) return fail("BACKGROUND_DROPPED");
      const contents = joinParts(parts);
      const missing = RECORD_KINDS.reduce((n, k) => n + first.counts[k] - contents[k].length, 0);
      if (missing !== (partial ? (event.skipped ?? 0) : 0) || RECORD_KINDS.some((k) => contents[k].length > first.counts[k]))
        return fail("BACKGROUND_DROPPED");
      return ok({
        kind: BACKUP_KIND,
        version: BACKUP_VERSION,
        exportedAt: first.exportedAt,
        ...contents,
        ...(partial ? { skipped: missing } : {}),
      });
    }
  } finally {
    port.close();
  }
}

interface Tally {
  readonly added: Set<string>;
  readonly updated: Set<string>;
  skipped: number;
}

/** 选中文件就建立导入连接。读文件和合并都用这次连接，读不出文件时也要关掉。 */
export async function withBackupImport<T>(
  api: Pick<PageApi, "connect">,
  run: (send: (imported: ImportedBackup) => Promise<Result<BackupImportReply>>) => Promise<T>,
): Promise<T> {
  const channel = open(api, "backup.import");
  try {
    return await run((imported) => sendBackup(channel, imported));
  } finally {
    channel.port.close();
  }
}

/** 把读好的备份一段段交给后台合并，先新增后又补过的主键仍算新增。 */
async function sendBackup({ port, next }: Channel<"backup.import">, imported: ImportedBackup): Promise<Result<BackupImportReply>> {
  const tallies = Object.fromEntries(
    RECORD_KINDS.map((kind) => [kind, { added: new Set<string>(), updated: new Set<string>(), skipped: imported.skipped[kind] }]),
  ) as Record<RecordKind, Tally>;
  let omittedSegments = 0;
  const parts = splitBackup(imported.contents);
  for (const [seq, part] of parts.entries()) {
    if (!port.post({ type: "part", seq, kind: part.kind, records: part.records })) return fail(stopped(await next()));
    const event = await next();
    if (event.type !== "merged" || event.seq !== seq) return fail(stopped(event));
    const tally = tallies[part.kind];
    for (const key of event.added) tally.added.add(key);
    for (const key of event.updated) tally.updated.add(key);
    tally.skipped += event.skipped;
    if (part.kind === "translations") omittedSegments += event.omittedSegments ?? 0;
  }
  const counts = Object.fromEntries(
    RECORD_KINDS.map((kind) => {
      const { added, updated, skipped } = tallies[kind];
      const count: ImportCount = {
        ...(kind === "translations" && omittedSegments ? { omittedSegments } : {}),
        added: added.size,
        updated: [...updated].filter((key) => !added.has(key)).length,
        skipped,
      };
      return [kind, count];
    }),
  ) as Record<RecordKind, ImportCount>;
  return ok({ counts, promptsDropped: imported.promptsDropped });
}

/** 导入完给用户看的一句话。 */
export function importSummary(reply: BackupImportReply, lang: UiLang): string {
  return textOf(lang).backup.importSummary(reply);
}

/**
 * 备份收发失败时给用户看的一句话。中途断开对备份来说不是「可能计费、先别重试」：导出再点一次就行；
 * 导入可能已经写进去一部分，再导一次同一个文件不会重复。其余的失败按 failureText 说。
 */
export function backupFailureText(
  failure: Failure,
  kind: "export" | "import",
  failureText: (failure: Failure) => string,
  lang: UiLang,
): string {
  const t = textOf(lang).backup;
  if (failure.code === "BACKGROUND_DROPPED" || failure.code === "BACKGROUND_UNREACHABLE")
    return kind === "export" ? t.exportDropped : t.importDropped;
  return (kind === "export" ? t.exportFailed : t.importFailed)(failureText(failure));
}

/** 出口只留下载所需的文本块和最后一条可能跨段的译文。未收到完整结束标记时不交给下载。 */
export async function exportBackupFile(
  api: Pick<PageApi, "connect">,
  download: (filename: string, chunks: readonly string[]) => void,
  stamp: string,
  failureText: (failure: Failure) => string,
  lang: UiLang,
  partial = false,
  legacy = false,
): Promise<Status> {
  const t = textOf(lang).backup;
  const proof = transferProof();
  const { port, next } = open(api, "backup.export");
  const error = (code: ErrorCode): Status => ({ text: backupFailureText(fail(code), "export", failureText, lang), tone: "error" });
  try {
    if (!port.post(legacy ? { type: "start", partial: true, legacy: true } : partial ? { type: "start", partial: true } : { type: "start" }))
      return error(stopped(await next()));
    const head = await next();
    if (head.type !== "head") return error(stopped(head));
    const counts = { notes: 0, overviews: 0, qa: 0, translations: 0 };
    const fields: Record<RecordKind, string[]> = { notes: [], overviews: [], qa: [], translations: [] };
    const file = fileCheck();
    const add = (kind: RecordKind, item: unknown) => {
      file.add(kind, item);
      fields[kind].push((counts[kind]++ ? "," : "") + "\n    " + JSON.stringify(item, null, 2).replaceAll("\n", "\n    "));
    };
    let last: TranslationRecord | undefined;
    for (;;) {
      const event = await next();
      if (event.type === "part") {
        if (proof.add(event.part) !== event.seq) return error("BACKGROUND_DROPPED");
        const part = event.part;
        if (part.kind === "translations") {
          for (const record of part.records) {
            if (last?.id === record.id) Object.assign(last.segments, record.segments);
            else {
              if (last) add("translations", last);
              last = { ...record, segments: { ...record.segments } };
            }
          }
        } else for (const row of part.records) add(part.kind, row);
        continue;
      }
      if (event.type !== "end") return error(stopped(event));
      if (!(await proof.matches(event)) || (!partial && event.unknownCount)) return error("BACKGROUND_DROPPED");
      if (last) add("translations", last);
      const missing = RECORD_KINDS.reduce((n, k) => n + head.counts[k] - counts[k], 0);
      if (missing !== (partial ? (event.skipped ?? 0) : 0) || RECORD_KINDS.some((k) => counts[k] > head.counts[k]))
        return error("BACKGROUND_DROPPED");
      const chunks = [JSON.stringify({ kind: BACKUP_KIND, version: BACKUP_VERSION, exportedAt: head.exportedAt }, null, 2).slice(0, -2)];
      for (const kind of RECORD_KINDS) {
        chunks.push(',\n  "' + kind + '": [');
        for (const chunk of fields[kind]) chunks.push(chunk);
        chunks.push(counts[kind] ? "\n  ]" : "]");
      }
      const manifest = await file.finish(BACKUP_KIND, BACKUP_VERSION, head.exportedAt);
      chunks.push(',\n  "fileCheck": ' + JSON.stringify(manifest) + "\n}\n");

      const included = Object.values(counts).reduce((n, x) => n + x, 0);
      const copy = textOf(lang).data;
      if (partial && !included) return { text: copy.noReadable, tone: "error" };
      download((legacy ? "partial-legacy-" : partial ? "partial-" : "") + t.fileName(stamp), chunks);
      const warning = legacy ? copy.legacy : event.unknownCount ? copy.unknownCount : "";
      return {
        text: warning ? t.exported(counts) + " " + warning : partial ? copy.partialCount(included, missing) : t.exported(counts),
        tone: warning ? "error" : "ok",
      };
    }
  } finally {
    port.close();
  }
}

/** 读所选的文件，认出是简幕的备份再分段交给后台合并。读文件时已经占着导入连接。回一句给用户看的结果。 */
export function importBackupFile(
  api: Pick<PageApi, "connect">,
  readFile: () => Promise<string>,
  failureText: (failure: Failure) => string,
  lang: UiLang,
): Promise<Status> {
  const t = textOf(lang).backup;
  return withBackupImport(api, async (send): Promise<Status> => {
    let text: string;
    try {
      text = await readFile();
    } catch {
      return { text: t.unreadable, tone: "error" };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      return { text: t.notBackup, tone: "error" };
    }
    if (!(await verifiedFile(payload).catch(() => false)))
      return { text: t.importFailed(failureText(fail("BACKUP_DAMAGED"))), tone: "error" };
    const read = readBackup(payload);
    if (!read.ok) return { text: t.importFailed(failureText(read)), tone: "error" };
    const reply = await send(read.value);
    return reply.ok
      ? {
          text: importSummary(reply.value, lang),
          tone: Object.values(reply.value.counts).some((v) => v.skipped || v.omittedSegments) ? "warn" : "ok",
        }
      : { text: backupFailureText(reply, "import", failureText, lang), tone: "error" };
  });
}

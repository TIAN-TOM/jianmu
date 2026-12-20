// 导入的字幕文件：一个视频一份，后导入的换掉先导入的。这是用户自己的资料：清除缓存不动它，清除全部数据才清，
// 也不进备份。读出来的行不信：视频键对不上、字幕条目不像样的当作没有，记下的视频信息不像样就不用它。
import type { ClearGuard } from "../../core/clear-guard.ts";
import { transcriptFingerprint } from "../../core/transcript/fingerprint.ts";
import { MAX_ENTRIES, type SubtitleFormat } from "../../core/transcript/import-file.ts";
import { videoKeyOrNull, type VideoKey } from "../../core/video-ref.ts";
import type { ObjectStoreDriver } from "../../platform/idb.ts";
import { isRecord } from "../../shared/guards.ts";
import type { ImportVersion } from "../../shared/messages/imports.ts";
import type { Cue, VideoInfo } from "../../sites/types.ts";
import { createWriteGate, type WriteOptions } from "./write-gate.ts";

export interface ImportRecord {
  readonly videoKey: VideoKey;
  readonly fileName: string;
  readonly format: SubtitleFormat;
  readonly cues: readonly Cue[];
  /** 导入时本机已经知道的视频信息，缓存被清掉以后还能显示标题、核对时间轴；不知道就不记。 */
  readonly info?: VideoInfo;
  readonly importedAt: number;
  readonly importId?: string;
}

type ReplaceOptions = WriteOptions & { readonly expect?: ImportVersion | null | undefined };

export interface ImportStoreDeps {
  readonly driver: ObjectStoreDriver<ImportRecord>;
  readonly guard: ClearGuard;
}

export interface ImportStore {
  /** 这个视频导入的那份，没有或者读出来不像样时是 null。读不出来时抛错。 */
  readonly get: (video: VideoKey) => Promise<ImportRecord | null>;
  /** 换成 record，null 是删掉。清除过回 null，和卡片看到的不是同一份回 changed，读不出的旧记录回 unreadable。 */
  readonly replace: (video: VideoKey, record: ImportRecord | null, options?: ReplaceOptions) => Promise<{ readonly previous: ImportRecord | null } | "changed" | "unreadable" | null>;
  /** 改回 previous（null 是删掉）。清除过就不写，回 false。 */
  readonly restore: (video: VideoKey, previous: ImportRecord | null, options?: WriteOptions) => Promise<boolean>;
}

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

const isCue = (value: unknown): value is Cue => isRecord(value) && isTime(value.start) && isTime(value.duration) && typeof value.text === "string";

const isInfo = (value: unknown): value is VideoInfo =>
  isRecord(value) && isRecord(value.ref) && typeof value.title === "string" && typeof value.author === "string" && typeof value.description === "string" && isTime(value.durationSec);

export function rowOf(video: VideoKey, row: unknown): ImportRecord | null {
  if (!isRecord(row) || row.videoKey !== video || typeof row.fileName !== "string" || (row.format !== "srt" && row.format !== "vtt")) return null;
  const { cues } = row;
  if (!Array.isArray(cues) || cues.length === 0 || cues.length > MAX_ENTRIES || !cues.every(isCue)) return null;
  const importedAt = isTime(row.importedAt) ? row.importedAt : 0;
  const importId = row.importId;
  const record = {
    videoKey: video, fileName: row.fileName, format: row.format, cues, importedAt,
    ...(typeof importId === "string" && importId ? { importId } : {}),
  } as const;
  return isInfo(row.info) ? { ...record, info: row.info } : record;
}

export function createImportStore({ driver, guard }: ImportStoreDeps): ImportStore {
  // 清除缓存不动导入的字幕，只有清除全部数据才清。
  const gate = createWriteGate(guard, "all");
  return {
    async get(video) {
      return rowOf(video, await driver.get(video));
    },
    replace: (video, record, { since, expect } = {}) =>
      gate(since, async () => {
        const raw = await driver.get(video);
        const previous = rowOf(video, raw);
        // 比对和写入都在同一段串行队列里。读不懂的行也不能当作空位直接覆盖。
        if (expect !== undefined && raw !== undefined && !previous) return "unreadable" as const;
        if (expect === null && previous) return "changed" as const;
        if (expect && (!previous || previous.importId !== expect.importId || previous.fileName !== expect.fileName ||
          await transcriptFingerprint(previous.cues) !== expect.fingerprint)) return "changed" as const;
        // 清过缓存再替换，保留同一视频已知的标题和片长。
        const next = record && !record.info && previous?.info && videoKeyOrNull(previous.info.ref) === video
          ? { ...record, info: previous.info } : record;
        await driver.write(next ? { put: [next] } : { remove: [video] });
        return { previous };
      }),
    async restore(video, previous, { since } = {}) {
      const done = await gate(since, async () => {
        await driver.write(previous ? { put: [previous] } : { remove: [video] });
        return true as const;
      });
      return done === true;
    },
  };
}

// 导入和移除字幕文件：卡片只能操作路由器核过的当前视频。解析、存储和作废缓存都在取字幕服务里做，这里只核对请求形状，做成了告诉各页面这个视频的字幕换了。
import type { ClearGuard } from "../../core/clear-guard.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { ImportAddRequest, ImportRemoveRequest, ImportsApi, ImportVersion } from "../../shared/messages/imports.ts";
import type { Messenger } from "../../platform/messaging.ts";
import type { Routes } from "../router.ts";
import type { SenderCtx } from "../senders.ts";
import type { TranscriptService } from "../services/transcript/index.ts";
import { hasOnly, isId, isPlainObject, isVideoKey, refOf } from "./validate.ts";

export interface ImportRouteDeps {
  readonly clearGuard: Pick<ClearGuard, "epoch">;
  readonly transcript: Pick<TranscriptService, "importFile" | "removeImport">;
  readonly messenger: Pick<Messenger, "toPages">;
}

// 文件名只用来认扩展名和显示，过长的截掉；正文的大小由解析时核对，给出能看懂的原因。
const MAX_FILE_NAME = 1000;

function isVersion(value: unknown): value is ImportVersion {
  if (!isPlainObject(value)) return false;
  const keys = ["fileName", "fingerprint"];
  if (Object.hasOwn(value, "importId")) {
    if (!isId(value.importId)) return false;
    keys.push("importId");
  }
  return hasOnly(value, keys) && typeof value.fileName === "string" && value.fileName.length > 0 && value.fileName.length <= MAX_FILE_NAME &&
    typeof value.fingerprint === "string" && /^[0-9a-f]{16}$/.test(value.fingerprint);
}

function isAddRequest(req: unknown, ctx: SenderCtx): req is ImportAddRequest {
  const card = ctx.kind === "card";
  const keys = ["video", "fileName", "text"];
  return (
    isPlainObject(req) &&
    (card ? hasOnly(req, [...keys, "expect"]) && (req.expect === null || isVersion(req.expect)) : hasOnly(req, keys)) &&
    isVideoKey(req.video) &&
    typeof req.fileName === "string" &&
    req.fileName.length > 0 &&
    req.fileName.length <= MAX_FILE_NAME &&
    typeof req.text === "string"
  );
}

function isRemoveRequest(req: unknown, ctx: SenderCtx): req is ImportRemoveRequest {
  return isPlainObject(req) && isVideoKey(req.video) &&
    (ctx.kind === "card" ? hasOnly(req, ["video", "expect"]) && isVersion(req.expect) : hasOnly(req, ["video"]));
}

// 形状核对时已经确认解析得出。

export function importRoutes({ transcript, messenger, clearGuard }: ImportRouteDeps): Pick<Routes, keyof ImportsApi> {
  // 服务接手后用同一代数保护写入。这里覆盖消息到达后，等待启用状态和站点授权的时段。
  const clearRevision = () => clearGuard.epoch()?.all ?? 0;
  // 只是通知，发不出去不挡导入本身。
  const announce = async <R extends { readonly ok: boolean }>(video: VideoKey, local: boolean, reply: R): Promise<R> => {
    if (reply.ok) await messenger.toPages({ type: "transcript.changed", video, ...(local ? { local: true } : {}) }).catch(() => undefined);
    return reply;
  };
  return {
    "imports.add": {
      senders: ["panel", "card"],
      clearRevision,
      validate: isAddRequest,
      handler: async ({ video, fileName, text, expect }, { sender }) =>
        announce(video, sender.kind === "card", await transcript.importFile(refOf(video), { name: fileName, text }, expect)),
    },
    "imports.remove": {
      senders: ["panel", "card"],
      clearRevision,
      validate: isRemoveRequest,
      handler: async ({ video, expect }, { sender }) =>
        announce(video, sender.kind === "card", await transcript.removeImport(refOf(video), expect)),
    },
  };
}

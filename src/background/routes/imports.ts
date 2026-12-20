// 导入和移除字幕文件：卡片只能操作路由器核过的当前视频。解析、存储和作废缓存都在取字幕服务里做，这里只核对请求形状，做成了告诉各页面这个视频的字幕换了。
import type { ClearGuard } from "../../core/clear-guard.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { ImportAddRequest, ImportRemoveRequest, ImportsApi } from "../../shared/messages/imports.ts";
import type { Messenger } from "../../platform/messaging.ts";
import type { Routes } from "../router.ts";
import type { TranscriptService } from "../services/transcript/index.ts";
import { hasOnly, isPlainObject, isVideoKey, refOf } from "./validate.ts";

export interface ImportRouteDeps {
  readonly clearGuard: Pick<ClearGuard, "epoch">;
  readonly transcript: Pick<TranscriptService, "importFile" | "removeImport">;
  readonly messenger: Pick<Messenger, "toPages">;
}

// 文件名只用来认扩展名和显示，过长的截掉；正文的大小由解析时核对，给出能看懂的原因。
const MAX_FILE_NAME = 1000;

function isAddRequest(req: unknown): req is ImportAddRequest {
  return (
    isPlainObject(req) &&
    hasOnly(req, ["video", "fileName", "text"]) &&
    isVideoKey(req.video) &&
    typeof req.fileName === "string" &&
    req.fileName.length > 0 &&
    req.fileName.length <= MAX_FILE_NAME &&
    typeof req.text === "string"
  );
}

function isRemoveRequest(req: unknown): req is ImportRemoveRequest {
  return isPlainObject(req) && hasOnly(req, ["video"]) && isVideoKey(req.video);
}

// 形状核对时已经确认解析得出。

export function importRoutes({ transcript, messenger, clearGuard }: ImportRouteDeps): Pick<Routes, keyof ImportsApi> {
  // 服务接手后用同一代数保护写入。这里覆盖消息到达后，等待启用状态和站点授权的时段。
  const clearRevision = () => clearGuard.epoch()?.all ?? 0;
  // 只是通知，发不出去不挡导入本身。
  const announce = async <R extends { readonly ok: boolean }>(video: string, reply: R): Promise<R> => {
    if (reply.ok) await messenger.toPages({ type: "transcript.changed", video: video as VideoKey }).catch(() => undefined);
    return reply;
  };
  return {
    "imports.add": {
      senders: ["panel", "card"],
      clearRevision,
      validate: isAddRequest,
      handler: async ({ video, fileName, text }) => announce(video, await transcript.importFile(refOf(video), { name: fileName, text })),
    },
    "imports.remove": {
      senders: ["panel", "card"],
      clearRevision,
      validate: isRemoveRequest,
      handler: async ({ video }) => announce(video, await transcript.removeImport(refOf(video))),
    },
  };
}

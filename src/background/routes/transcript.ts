// 取字幕和查原视频还在不在。卡片展示时走轻量读取，查看原文单独处理。轻量读取不看语言、刷新和标签页，带了也拒。
// 卡片的轻量读取要问页面时只问卡片自己所在的那个标签页，按发送方认，不由消息指定。
import { fail, ok } from "../../core/errors.ts";
import { isTranscriptMode, type CardTranscriptRequest, type TranscriptApi, type TranscriptGetRequest, type TranscriptModeRequest, type VideoCheckRequest } from "../../shared/messages/transcript.ts";
import { captionsInPage } from "../../sites/rules.ts";
import type { PageTranscript } from "../services/page-transcript.ts";
import type { Routes } from "../router.ts";
import type { SenderCtx } from "../senders.ts";
import type { TranscriptService } from "../services/transcript/index.ts";
import type { ClearGuard } from "../../core/clear-guard.ts";
import type { StorageArea } from "../../platform/storage.ts";
import { createTranscriptModes } from "../stores/transcript-modes.ts";
import { isPlainObject, isTabId, isVideoKey, keysWithin, refOf } from "./validate.ts";

export interface TranscriptRouteDeps {
  readonly pageTranscript?: PageTranscript | null;
  readonly sessionStorage: StorageArea;
  readonly clearGuard: ClearGuard;
  readonly transcript: Pick<TranscriptService, "get" | "light" | "checkAvailable">;
}

const MODES: ReadonlySet<unknown> = new Set(["full", "cache-only", "local", "light"]);
// 语言码只用来在列出的字幕轨里找同名的那条。
const LANG = /^[A-Za-z0-9_-]{1,32}$/;

function isGetRequest(req: unknown, ctx: SenderCtx): req is TranscriptGetRequest {
  if (!isPlainObject(req) || !isVideoKey(req.video) || !MODES.has(req.mode)) return false;
  if (req.mode === "light") return keysWithin(req, ["video", "mode"]);
  if (ctx.kind === "card") return false;
  return (
    keysWithin(req, ["video", "mode"], ["lang", "fresh", "tabId"]) &&
    (req.lang === undefined || (typeof req.lang === "string" && LANG.test(req.lang))) &&
    (req.fresh === undefined || typeof req.fresh === "boolean") &&
    (req.tabId === undefined || isTabId(req.tabId))
  );
}

function isCardRead(req: unknown): req is CardTranscriptRequest {
  if (!isPlainObject(req) || !isVideoKey(req.video)) return false;
  if (req.mode === "local") return keysWithin(req, ["video", "mode"]);
  return req.mode === "read" && keysWithin(req, ["video", "mode"], ["lang"]) &&
    (req.lang === undefined || (typeof req.lang === "string" && LANG.test(req.lang) && !captionsInPage(refOf(req.video).platform)));
}

function isCheckRequest(req: unknown): req is VideoCheckRequest {
  return isPlainObject(req) && keysWithin(req, ["video"]) && isVideoKey(req.video);
}

// 形状核对时已经确认解析得出。

export function transcriptRoutes({ transcript, sessionStorage, clearGuard, pageTranscript }: TranscriptRouteDeps): Pick<Routes, keyof TranscriptApi> {
  const transcriptModes = createTranscriptModes({ storage: sessionStorage, guard: clearGuard });
  return {
    "card.transcript": {
      senders: ["card"],
      validate: isCardRead,
      async handler(req, { sender, cardVideo }) {
        if (sender.tabId === undefined || cardVideo !== req.video) return fail("VIDEO_CHANGED");
        const ref = refOf(cardVideo);
        if (req.mode === "local") return transcript.get(ref, { mode: "local" });
        if (captionsInPage(ref.platform) && pageTranscript) {
          const result = await pageTranscript.read(ref, sender.tabId);
          if (!("later" in result)) return result;
          if (result.later === "ad") return fail("PAGE_ACTION_NEEDED", "ad");
          return result.later === "video-changed" ? fail("VIDEO_CHANGED") : fail("UNAVAILABLE", "no-page");
        }
        return transcript.get(ref, { mode: "full", tabId: sender.tabId, lang: req.lang });
      },
    },
    "transcript.get": {
      senders: ["panel", "page", "card"],
      pages: ["options", "triage"],
      idempotent: true,
      validate: isGetRequest,
      handler: ({ video, mode, lang, fresh, tabId }, { sender }) =>
        mode === "light"
          ? transcript.light(refOf(video), sender.kind === "card" ? sender.tabId : undefined)
          : transcript.get(refOf(video), { mode, lang, fresh, tabId }),
    },
    "transcript.displayMode": {
      senders: ["panel"],
      validate: (req: unknown): req is TranscriptModeRequest =>
        isPlainObject(req) && keysWithin(req, ["video"], ["mode"]) && isVideoKey(req.video) && (!Object.hasOwn(req, "mode") || isTranscriptMode(req.mode)),
      handler: ({ video, mode }, { since }) => transcriptModes.displayMode(video, mode, since),
    },
    "video.checkAvailable": {
      senders: ["panel", "page"],
      pages: ["options", "triage"],
      idempotent: true,
      validate: isCheckRequest,
      handler: async ({ video }) => ok({ available: await transcript.checkAvailable(refOf(video)) }),
    },
  };
}

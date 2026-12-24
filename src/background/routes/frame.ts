// 解释当前画面的路由：只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进路由表，只从 routes/index.ts 的开关分支引用。
// 播放器图标只通知本标签页的卡片显示确认。真正发送时，卡片和侧边栏共用每标签页每分钟 6 次的额度。
// 设置页选好画面分析的模型后可以探一次能不能看图。
import type { ClearGuard } from "../../core/clear-guard.ts";
import { fail, isErrorCode, ok } from "../../core/errors.ts";
import { videoKeyOrNull } from "../../core/video-ref.ts";
import { CONTENT_SENDERS } from "../../shared/messages.ts";
import type { CardFrameCancelRequest, CardFrameEntry, FrameEntryView, FrameExplainRequest, FrameHereRequest, FrameRecentRequest, FrameRouteName } from "../../shared/messages/frame.ts";
import type { Messenger } from "../../platform/messaging.ts";
import type { AiWiring } from "../ai.ts";
import type { Routes } from "../router.ts";
import { configFailure, KEEP_MS, type FrameParts } from "../services/frame-explain.ts";
import { hasOnly, isEmptyRequest, isId, isPlainObject, isSeconds, isTabId, isVideoKey } from "./validate.ts";

export interface FrameRouteDeps {
  readonly frame: FrameParts | null;
  readonly ai: Pick<AiWiring, "freeze" | "configCheck">;
  readonly clearGuard: Pick<ClearGuard, "clearedSince">;
  readonly messenger: Messenger;
}

const isExplainRequest = (req: unknown): req is FrameExplainRequest =>
  isPlainObject(req) && hasOnly(req, ["video", "tabId"]) && isVideoKey(req.video) && isTabId(req.tabId);

const isHereRequest = (req: unknown): req is FrameHereRequest => isPlainObject(req) && hasOnly(req, ["video"]) && isVideoKey(req.video);

const isRecentRequest = (req: unknown): req is FrameRecentRequest => isPlainObject(req) && hasOnly(req, ["tabId"]) && isTabId(req.tabId);

const isCardCancelRequest = (req: unknown): req is CardFrameCancelRequest =>
  isPlainObject(req) && hasOnly(req, ["video", "id"]) && isVideoKey(req.video) && isId(req.id);

export function frameRoutes({ frame, ai, messenger, clearGuard }: FrameRouteDeps): Required<Pick<Routes, FrameRouteName>> | Record<string, never> {
  if (!frame) return {};
  const { service, images, checkCard } = frame;
  function forCard(entry: FrameEntryView): CardFrameEntry {
    const { id, state, phase, atSec, explanation, error } = entry;
    return {
      id, state, phase, expiresAt: entry.createdAt + KEEP_MS,
      canStop: service.canStop(entry.tabId, entry.video, id),
      ...(isSeconds(atSec) ? { atSec } : {}),
      ...(state === "done" && typeof explanation === "string" ? { explanation } : {}),
      ...(state === "failed" ? { error: isErrorCode(error?.code) ? error.code : "AI_REQUEST_FAILED" } : {}),
    };
  }
  return {
    "frame.explain": {
      senders: ["panel"],
      validate: isExplainRequest,
      async handler(req) {
        if (!service.admit(req.tabId)) return fail("FRAME_RATE_LIMITED");
        return ok(await service.start(req.tabId, req.video));
      },
    },
    "frame.explainHere": {
      senders: CONTENT_SENDERS,
      video: "from-sender",
      validate: isHereRequest,
      async handler(req, { sender }) {
        const video = "site" in sender ? videoKeyOrNull(sender.video) : null;
        if (!video || video !== req.video || sender.tabId === undefined) return fail("FORBIDDEN");
        const denied = await checkCard(sender.tabId, video, "read");
        if (denied) return fail(denied);
        await messenger.toPages({ type: "frame.requested", tabId: sender.tabId, video });
        return ok({});
      },
    },
    "frame.recent": {
      senders: ["panel"],
      idempotent: true,
      validate: isRecentRequest,
      handler: async (req) => ok({ entries: await service.recent(req.tabId) }),
    },
    "frame.cardExplain": {
      senders: ["card"],
      validate: isHereRequest,
      async handler(req, { sender, cardVideo, since }) {
        if (sender.tabId === undefined || cardVideo !== req.video) return fail("FORBIDDEN");
        if (clearGuard.clearedSince(since, "cache")) return fail("LOCAL_DATA_CLEARED");
        if (!service.admit(sender.tabId)) return fail("FRAME_RATE_LIMITED");
        const entry = await service.start(sender.tabId, cardVideo, "card");
        if (clearGuard.clearedSince(since, "cache")) return fail("LOCAL_DATA_CLEARED");
        return ok({ video: cardVideo, entry: forCard(entry) });
      },
    },
    "frame.cardRecent": {
      senders: ["card"],
      idempotent: true,
      validate: isHereRequest,
      async handler(req, { sender, cardVideo, since }) {
        if (sender.tabId === undefined || cardVideo !== req.video) return fail("FORBIDDEN");
        const rows = await service.recent(sender.tabId);
        const denied = await checkCard(sender.tabId, cardVideo, "read");
        if (clearGuard.clearedSince(since, "cache")) return fail("LOCAL_DATA_CLEARED");
        if (denied) return fail(denied);
        const entries = rows.filter((entry) => entry.tabId === sender.tabId && entry.video === cardVideo).map(forCard);
        return ok({ video: cardVideo, entries });
      },
    },
    "frame.cardCancel": {
      senders: ["card"],
      validate: isCardCancelRequest,
      async handler(req, { sender, cardVideo, since }) {
        if (sender.tabId === undefined || cardVideo !== req.video) return fail("FORBIDDEN");
        if (clearGuard.clearedSince(since, "cache")) return fail("LOCAL_DATA_CLEARED");
        return service.stop(sender.tabId, cardVideo, req.id) ? ok({}) : fail("TASK_NOT_FOUND");
      },
    },
    "ai.probeImage": {
      senders: ["page"],
      pages: ["options"],
      validate: isEmptyRequest,
      async handler() {
        const config = await ai.configCheck();
        if (!config.ready) return configFailure(config);
        const gen = await ai.freeze("frame");
        const probed = await images.probe(gen);
        return probed.ok ? ok({ model: gen.model, imageInput: probed.value.imageInput }) : probed;
      },
    },
  };
}

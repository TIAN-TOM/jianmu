// 卡片和侧边栏只读写自己正在看的视频。只有设置页能查询数量、查看汇总和清空。
import { fail, ok } from "../../core/errors.ts";
import { isRatingChannel, isStars, isVideoKind } from "../../core/ratings.ts";
import type { Messenger } from "../../platform/messaging.ts";
import type { RateRequest, RatingRequest, RatingsApi } from "../../shared/messages/ratings.ts";
import type { HandlerCtx, Route } from "../router.ts";
import type { SenderCtx } from "../senders.ts";
import type { RatingsStore } from "../stores/ratings.ts";
import { isEmptyRequest, isPlainObject, isTabId, isVideoKey, keysWithin } from "./validate.ts";

export interface RatingRouteDeps {
  readonly ratings: RatingsStore;
  readonly messenger: Pick<Messenger, "toPages">;
}

type RatingRoutes = { readonly [K in keyof RatingsApi]: Route<K> };

function valid(req: unknown, sender: SenderCtx, write: boolean): boolean {
  if (!isPlainObject(req)) return false;
  const keys = ["video", "kind"];
  if (sender.kind === "panel") keys.push("tabId");
  if (write) keys.push("stars");
  return keysWithin(req, keys, ["channelId"]) && isVideoKey(req.video) && (req.kind === null || isVideoKind(req.kind)) &&
    (req.channelId === undefined || isRatingChannel(req.channelId)) &&
    (sender.kind === "card" ? isTabId(sender.tabId) : sender.kind === "panel" && isTabId(req.tabId)) &&
    (!write || req.stars === null || isStars(req.stars));
}

export function ratingRoutes({ ratings, messenger }: RatingRouteDeps): RatingRoutes {
  let revision = 0;
  const clearRevision = () => revision;
  const changed = () => void messenger.toPages({ type: "ratings.changed" });
  const forVideo = async (req: RatingRequest | RateRequest, { sender, since }: HandlerCtx) => {
    const tab = sender.kind === "card" ? sender.tabId : req.tabId;
    if (tab === undefined) return fail("FORBIDDEN");
    const result = await ratings.forVideo(tab, req, since);
    if (result.ok && "stars" in req) changed();
    return result;
  };
  return {
    "ratings.get": {
      senders: ["panel", "card"],
      clearRevision,
      idempotent: true,
      validate: (req, sender): req is RatingRequest => valid(req, sender, false),
      handler: forVideo,
    },
    "ratings.set": {
      senders: ["panel", "card"],
      clearRevision,
      validate: (req, sender): req is RateRequest => valid(req, sender, true),
      handler: forVideo,
    },
    "ratings.count": {
      senders: ["page"],
      pages: ["options"],
      idempotent: true,
      validate: isEmptyRequest,
      handler: async () => ok({ count: await ratings.count() }),
    },
    "ratings.summary": {
      senders: ["page"],
      pages: ["options"],
      clearRevision,
      idempotent: true,
      validate: isEmptyRequest,
      handler: (_req, { since }) => ratings.summary(since),
    },
    "ratings.triage": {
      senders: ["page"],
      pages: ["triage"],
      clearRevision,
      idempotent: true,
      validate: isEmptyRequest,
      async handler(_req, { since }) {
        const started = revision;
        const result = await ratings.forTriage(since);
        return started === revision ? result : fail("LOCAL_DATA_CLEARED");
      },
    },
    "ratings.clear": {
      senders: ["page"],
      pages: ["options"],
      validate: isEmptyRequest,
      async handler(_req, { since }) {
        revision++;
        if (!(await ratings.clear(since))) return fail("NOT_ENABLED");
        changed();
        return ok({});
      },
    },
  };
}

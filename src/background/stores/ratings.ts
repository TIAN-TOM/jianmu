// 个人评分只写本机。读、改、清空共用一条队列，清除全部数据也走同一个闸门。
import type { ClearEpoch, ClearGuard } from "../../core/clear-guard.ts";
import { mapWithConcurrency } from "../../core/concurrency.ts";
import { fail, ok, type Result } from "../../core/errors.ts";
import { channelKey, parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import { classifyVideo, isRatingChannel, personalRating, ratingSubject, ratingSummary, storedRatings, withRating, type RatingSummary, type RatingView } from "../../core/ratings.ts";
import { freshState } from "../../core/triage/state.ts";
import { readItem, type StorageArea } from "../../platform/storage.ts";
import type { RateRequest, RatingRequest, TriageAdjustments } from "../../shared/messages/ratings.ts";
import { RATINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY } from "../../shared/names.ts";
import type { Sessions } from "../sessions.ts";
import { createWriteGate } from "./write-gate.ts";

export interface RatingsStore {
  forVideo(tab: number, request: RatingRequest | RateRequest, since: ClearEpoch | undefined): Promise<Result<RatingView>>;
  count(): Promise<number>;
  summary(since: ClearEpoch | undefined): Promise<Result<RatingSummary>>;
  forTriage(since: ClearEpoch | undefined): Promise<Result<TriageAdjustments>>;
  clear(since: ClearEpoch | undefined): Promise<boolean>;
}

export function createRatingsStore({ storage, guard, sessions, videoIn, enabled, now }: {
  readonly storage: StorageArea;
  readonly guard: ClearGuard;
  readonly sessions: Pick<Sessions, "ratingContext">;
  readonly videoIn: (tab: number) => Promise<VideoKey | null>;
  readonly enabled: () => Promise<boolean>;
  readonly now: () => number;
}): RatingsStore {
  const gate = createWriteGate(guard, "all");
  const read = async () => storedRatings(await readItem(storage, RATINGS_STORAGE_KEY));
  return {
    async forVideo(tab, request, since) {
      const result = await gate(since, async () => {
        // 全部清除开始后、启用确认删掉前到达的消息，可能刚刚才等到清除结束。
        if (!(await enabled())) return fail("NOT_ENABLED");
        // 暂停中或播放器还没报时长时可能没有会话。以浏览器当前地址为准，不能让旧会话认领新视频。
        const current = await videoIn(tab);
        if (!current) return fail("SESSION_NOT_FOUND");
        if (current !== request.video) return fail("VIDEO_CHANGED");
        const platform = parseVideoKey(current)?.platform;
        const session = request.channelId ? null : await sessions.ratingContext(tab);
        const channel = request.channelId && platform
          ? channelKey({ platform, channelId: request.channelId })
          : session?.video === current ? session.channel : null;
        const [subject, ratings] = await Promise.all([ratingSubject(current, channel, request.kind), read()]);
        if (await videoIn(tab) !== current) return fail("VIDEO_CHANGED");
        if (!("stars" in request)) return ok(personalRating(ratings, subject));
        const updated = withRating(ratings, subject, request.stars);
        if (updated.length) await storage.set({ [RATINGS_STORAGE_KEY]: updated });
        else await storage.remove(RATINGS_STORAGE_KEY);
        return ok(personalRating(updated, subject));
      });
      return result ?? fail("NOT_ENABLED");
    },
    async count() {
      return (await gate(undefined, async () => (await enabled()) ? (await read()).length : 0)) ?? 0;
    },
    async summary(since) {
      const result = await gate(since, async () => {
        if (!(await enabled())) return fail("NOT_ENABLED");
        return ok(ratingSummary(await read()));
      });
      return result ?? fail("LOCAL_DATA_CLEARED");
    },
    async forTriage(since) {
      // 视频、频道和类型都从本机仍有效的列表中取，页面不能指定任意视频来探测偏好。
      const from = since ?? guard.epoch();
      const result = await gate(from, async () => {
        if (!(await enabled())) return fail("NOT_ENABLED");
        if (guard.clearedSince(from, "cache")) return fail("LOCAL_DATA_CLEARED");
        const { list } = freshState(await readItem(storage, TRIAGE_STORAGE_KEY), now());
        if (!list) return fail("TRIAGE_LIST_CLEARED");
        const ratings = await read();
        const adjustments: Record<string, number> = {};
        if (ratings.length) {
          const results = await mapWithConcurrency(list.items, 8, async (item) => {
            if (item.available === false || guard.clearedSince(from, "cache")) return;
            const channel = item.channel && item.channel.platform === parseVideoKey(item.videoKey)?.platform && isRatingChannel(item.channel.channelId)
              ? channelKey(item.channel) : null;
            const kind = typeof item.title === "string" ? classifyVideo(item.title) : null;
            if (!channel && !kind) return;
            const subject = await ratingSubject(item.videoKey, channel, kind);
            const { adjustment } = personalRating(ratings, subject);
            if (adjustment) adjustments[item.videoKey] = adjustment;
          });
          if (results.some((entry) => entry.status === "rejected")) return fail("BACKGROUND_FAILED");
        }
        if (guard.clearedSince(from, "cache")) return fail("LOCAL_DATA_CLEARED");
        return ok({ fetchedAt: list.fetchedAt, adjustments });
      });
      return result ?? fail("LOCAL_DATA_CLEARED");
    },
    async clear(since) {
      return (await gate(since, async () => {
        if (!(await enabled())) return false;
        await storage.remove(RATINGS_STORAGE_KEY);
        return true;
      })) === true;
    },
  };
}

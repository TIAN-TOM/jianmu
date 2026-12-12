// 概览：开始生成、补失败块、读本机已有的概览。生成和补块认领的是先经任务登记的任务，服务核对任务的种类和视频；
// 卡片能开始生成、重新生成和补失败块，只认登记时拿到的一次性令牌，登记时已经过了卡片开关和限频。
// 手动生成或补失败块成功一次，打开就出结论就从额度用完、密钥不对的暂停里恢复。卡片在要经页面读字幕的站（YouTube）上点生成时，
// 任务认领以后先经卡片所在的标签页读到字幕（本机有就不碰页面），读不成就按页面报的原因收尾；侧边栏在那里还没读到字幕时
// 带上视频所在的标签页，走同一条路。
import { fail, type Failure } from "../../core/errors.ts";
import { parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import type { OverviewGetRequest, OverviewResultView, OverviewRetryRequest, OverviewStartRequest } from "../../shared/messages/overview.ts";
import type { CardLimits } from "../limits.ts";
import type { Route } from "../router.ts";
import type { AutoGenerate } from "../services/auto-generate.ts";
import type { OverviewService } from "../services/overview/index.ts";
import type { PageTranscript } from "../services/page-transcript.ts";
import { captionsInPage } from "../../sites/rules.ts";
import { claimTaskId, hasTaskIdOrToken } from "./task-claim.ts";
import { isPlainObject, isTabId, isVideoKey, keysWithin } from "./validate.ts";

export interface OverviewRouteDeps {
  readonly overview: OverviewService;
  readonly cardLimits: Pick<CardLimits, "redeemToken" | "admitRegenerate">;
  readonly auto?: Pick<AutoGenerate, "resume">;
  /** 经页面读字幕的站怎么读；构建里没有代开文字稿面板时没有。 */
  readonly pageTranscript?: PageTranscript | null;
}

type OverviewRoutes = { readonly [K in "overview.start" | "overview.retryFailed" | "overview.get"]: Route<K> };

/** 已有字幕的侧边栏请求只附带评论页。与读字幕的 tabId 二选一。 */
function validCommentPage(req: Record<string, unknown>, video: VideoKey): boolean {
  const ref = parseVideoKey(video);
  return keysWithin(req, ["video", "commentTabId"], ["taskId", "fresh"]) && isTabId(req.commentTabId) && !!ref && captionsInPage(ref.platform);
}

function pageOf(req: OverviewStartRequest): number | undefined {
  return req.commentTabId;
}

const withCommentPage = FEATURE_COMMENTS ? validCommentPage : null;
const pageForComments = FEATURE_COMMENTS ? pageOf : null;

function isStartRequest(req: unknown): req is OverviewStartRequest {
  if (!isPlainObject(req) || !isVideoKey(req.video)) return false;
  if (!keysWithin(req, ["video"], ["taskId", "token", "fresh", "tabId"]) && !withCommentPage?.(req, req.video)) return false;
  if (req.fresh !== undefined && typeof req.fresh !== "boolean") return false;
  if (req.tabId !== undefined && !isTabId(req.tabId)) return false;
  return hasTaskIdOrToken(req);
}

function isRetryRequest(req: unknown): req is OverviewRetryRequest {
  return isPlainObject(req) && keysWithin(req, ["video"], ["taskId", "token"]) && isVideoKey(req.video) && hasTaskIdOrToken(req);
}

function isGetRequest(req: unknown): req is OverviewGetRequest {
  return isPlainObject(req) && keysWithin(req, [], ["video"]) && isVideoKey(req.video);
}

export function overviewRoutes({ overview, cardLimits, auto, pageTranscript }: OverviewRouteDeps): OverviewRoutes {
  /**
   * 卡片要生成的视频在要经页面读的站上：交给生成的准备步骤，认领任务以后经卡片所在的标签页读到字幕。
   * 读不成时交回页面报的原因：生成时的读取连不上页面，只会报连不上。
   */
  function readInPage(video: VideoKey, tabId: number | undefined): (() => Promise<Failure | null>) | null {
    const ref = parseVideoKey(video);
    const page = pageTranscript;
    if (!ref || !captionsInPage(ref.platform) || !page || tabId === undefined) return null;
    return async () => {
      const read = await page.read(ref, tabId);
      if ("later" in read) return read.later === "ad" ? fail("PAGE_ACTION_NEEDED", "ad") : read.later === "video-changed" ? fail("VIDEO_CHANGED") : fail("UNAVAILABLE", "no-page");
      return read.ok ? null : fail(read.code, read.detail);
    };
  }
  // 真的拿到了模型的结果才算：本机已有的直接交回、中途停下的（包括结论那一步被停）都不算；补失败块要至少补上一块。
  const resumeAfter = async (pending: ReturnType<OverviewService["generate"]>, succeeded: (value: OverviewResultView) => boolean): ReturnType<OverviewService["generate"]> => {
    const result = await pending;
    if (result.ok && !result.value.canceled && !result.value.verdictCanceled && succeeded(result.value)) await auto?.resume().catch(() => undefined);
    return result;
  };
  const generated = (pending: ReturnType<OverviewService["generate"]>) => resumeAfter(pending, (value) => !value.fromCache);
  const retried = (pending: ReturnType<OverviewService["retryFailed"]>) => resumeAfter(pending, (value) => (value.recoveredChunks ?? 0) > 0);
  return {
    "overview.start": {
      senders: ["panel", "card"],
      validate: isStartRequest,
      async handler(req, { sender }) {
        // 卡片不点名标签页，先拒、不碰令牌。重新生成在卡片上先确认一次才发。
        const sourceTab = pageForComments?.(req);
        if (sender.kind === "card" && (req.tabId !== undefined || sourceTab !== undefined)) return fail("FORBIDDEN");
        const claim = claimTaskId(sender, req, cardLimits);
        if (!claim.ok) return claim;
        const { taskId } = claim;
        if (sender.kind === "card") {
          // 同一视频十分钟内在卡片上重新生成过：认领下这个任务、按太频繁收尾，不花额度。
          if (req.fresh && !cardLimits.admitRegenerate(req.video)) {
            return overview.generate(taskId, req.video, { fresh: true, prepare: async () => fail("CARD_RATE_LIMITED", "regenerate") });
          }
          const prepare = readInPage(req.video, sender.tabId);
          return generated(overview.generate(taskId, req.video, { fresh: req.fresh === true, ...(prepare ? { prepare } : {}), comments: { tabId: sender.tabId } }));
        }
        // 侧边栏在 YouTube 上还没读到字幕时点生成：和卡片一样，先经视频所在的标签页读到字幕。
        const prepare = req.tabId === undefined ? null : readInPage(req.video, req.tabId);
        return generated(overview.generate(taskId, req.video, { fresh: req.fresh === true, ...(prepare ? { prepare } : {}), comments: { tabId: sourceTab ?? req.tabId } }));
      },
    },
    "overview.retryFailed": {
      senders: ["panel", "page", "card"],
      pages: ["options", "triage"],
      validate: isRetryRequest,
      handler(req, { sender }) {
        const claim = claimTaskId(sender, req, cardLimits);
        if (!claim.ok) return Promise.resolve(claim);
        if (sender.kind === "card") {
          // 和卡片上的生成一样：要经页面读的站，本机的字幕没了就先经卡片所在的标签页读回来再补。
          const prepare = readInPage(req.video, sender.tabId);
          return retried(overview.retryFailed(claim.taskId, req.video, prepare ? { prepare } : {}));
        }
        return retried(overview.retryFailed(claim.taskId, req.video));
      },
    },
    "overview.get": {
      senders: ["panel", "page"],
      pages: ["options", "triage"],
      idempotent: true,
      validate: isGetRequest,
      handler: (req) => overview.get(req.video),
    },
  };
}

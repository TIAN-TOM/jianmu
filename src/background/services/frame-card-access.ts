// 卡片请求到达时路由已核对过发送方。等模型、字幕或截图的工夫，标签页可能跳转，权限和设置也可能变化。
// 只查浏览器和本机设置，不主动申请权限，不解锁密钥。读旧结果不要求模型服务当前可用。
import { dataConsentGiven } from "../../core/consent.ts";
import type { ErrorCode } from "../../core/errors.ts";
import { parseVideoKey, videoKeyOrNull, type VideoKey } from "../../core/video-ref.ts";
import type { SettingsStore } from "../../platform/settings-store.ts";
import type { Tabs } from "../../platform/tabs.ts";
import { activationStatus, DATA_CONSENT_CONFIRMED } from "../../shared/settings-schema.ts";
import type { SiteRules } from "../../sites/types.ts";
import type { SiteSwitch } from "../site-switch.ts";

export interface CardAccessDeps {
  readonly tabs: Pick<Tabs, "currentUrl">;
  readonly settings: Pick<SettingsStore, "loadPublic">;
  readonly siteRules: readonly SiteRules[];
  readonly siteSwitch: Pick<SiteSwitch, "granted"> | null;
}

export type CheckFrameAccess = (tabId: number, video: VideoKey, action: "read" | "send") => Promise<ErrorCode | null>;

export function createFrameAccess({ tabs, settings, siteRules, siteSwitch }: CardAccessDeps): CheckFrameAccess {
  return async (tabId, video, action) => {
    const platform = parseVideoKey(video)?.platform;
    const rule = siteRules.find((site) => site.platform === platform);
    const changed = action === "send" ? "FRAME_VIDEO_CHANGED" : "VIDEO_CHANGED";
    if (!rule) return changed;
    try {
      const current = await settings.loadPublic();
      if (activationStatus(current).state !== "current") return "NOT_ENABLED";
      if (!current.inPageCard) return "CARD_DISABLED";
      if (action === "send" && !dataConsentGiven(current, DATA_CONSENT_CONFIRMED)) return "NO_DATA_CONSENT";
      if (rule.optionalPermission && !(await siteSwitch?.granted(rule.platform))) return "NOT_ENABLED";
      // currentUrl 在页面跳转中、标签页已关闭或浏览器不再提供地址时交回 null。
      const url = await tabs.currentUrl(tabId);
      return url && videoKeyOrNull(rule.parseWatchUrl(url)) === video ? null : changed;
    } catch {
      return "NOT_ENABLED";
    }
  };
}

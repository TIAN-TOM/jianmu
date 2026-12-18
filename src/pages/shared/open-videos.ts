import { videoKeyOrNull } from "../../core/video-ref.ts";
import { watchRefOf } from "../../sites/rules.ts";

// 在会话恢复前标记旧标签。只保留标签编号和已授权的视频身份，不保存网址或标题。
export async function openVideos(): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {};
  for (const tab of await chrome.tabs.query({})) {
    if (typeof tab.id !== "number") continue;
    const ref = tab.url && watchRefOf(tab.url);
    if (ref) result[tab.id] = videoKeyOrNull(ref);
    else if (tab.discarded || tab.status !== "complete") result[tab.id] = null;
  }
  return result;
}

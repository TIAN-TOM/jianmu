import { openVideos } from "../shared/open-videos.ts";
import { createSettingsStore } from "../../platform/settings-store.ts";
import { createLocks } from "../../platform/locks.ts";
import { extensionStorage } from "../../platform/storage.ts";
import { passkeys } from "../shared/passkey.ts";
import { keyText } from "../shared/key-text.ts";
import { cardPanelText } from "../shared/card-panel-text.ts";
import { uiLang } from "../shared/ui-lang.ts";
import type { Panel } from "./panel.ts";

function binding(panel: Panel) {
  const { tabId, video } = panel.follow.target.peek();
  const now = panel.transcript.state.peek();
  return JSON.stringify([tabId, video, now.state === "ready" ? now.view.transcript.ref.fingerprint : now.state]);
}

// 验证经过页面、窗口或视频切换时，允许解锁，不代替用户执行已过期的操作。
export async function unlockPanel(panel: Panel, action?: () => void, ask = false) {
  if (panel.unlockBusy.peek()) return;
  panel.unlockBusy.value = true;
  const t = keyText(uiLang.peek());
  const target = binding(panel);
  const intent = panel.intent();
  const store = createSettingsStore({ openVideos, storage: extensionStorage(), locks: createLocks() });
  try {
    const written = await store.unlock(passkeys);
    await panel.config.check();
    if (!action) return;
    await panel.follow.refresh();
    const current = await store.load();
    const config = panel.config.state.peek();
    if (
      target !== binding(panel) ||
      !panel.pageVisible.peek() ||
      !panel.activation.enabled.peek() ||
      intent !== panel.intent() ||
      current.settingsRevision !== written.settingsRevision ||
      current.aiModel !== written.aiModel ||
      current.aiBaseUrl !== written.aiBaseUrl ||
      config.state !== "checked" ||
      !config.view.ready ||
      (ask && !panel.qaOpen.peek())
    ) {
      panel.say(t.updated);
      return;
    }
    action();
  } catch {
    panel.say(t.failed, { label: cardPanelText().openSettings, run: () => panel.openSettingsAt("ai-service") });
  } finally {
    panel.unlockBusy.value = false;
  }
}

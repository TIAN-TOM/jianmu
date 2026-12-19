// 清除跨越两个存储区。核对设置身份，防止旧数据库的收尾任务删除后来创建的设置。
import { KEY_EPOCH, SETTINGS_REVISION_KEY, SETTINGS_STORAGE_KEY, VAULT_KEY } from "../shared/names.ts";
import { sha256Hex } from "../core/task-keys.ts";
import type { StorageArea } from "./storage.ts";

export interface SettingsTicket {
  previous: string | null;
  next: string;
  content: string;
}
export async function settingsTicket(local: StorageArea): Promise<SettingsTicket> {
  const data = await local.get([KEY_EPOCH, SETTINGS_REVISION_KEY, SETTINGS_STORAGE_KEY, VAULT_KEY]);
  const revision = data[SETTINGS_REVISION_KEY];
  return {
    previous: typeof revision === "string" ? revision : null,
    next: crypto.randomUUID(),
    content: await sha256Hex(JSON.stringify([data[KEY_EPOCH], data[SETTINGS_STORAGE_KEY], data[VAULT_KEY]])),
  };
}

export async function matchesSettings(local: StorageArea, ticket: SettingsTicket, external: boolean) {
  const current = await settingsTicket(local);
  const blank = await sha256Hex(JSON.stringify([null, null, null]));
  if (!ticket || typeof ticket.next !== "string") return false;
  if (current.previous === ticket.previous && current.content === ticket.content) return true;
  return (
    external &&
    ((current.previous === ticket.next && (current.content === ticket.content || current.content === blank)) ||
      (current.previous === null && current.content === blank))
  );
}

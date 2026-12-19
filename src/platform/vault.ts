// 只有受信的扩展页面能发起 WebAuthn。存储层只接收密文和非秘密参数。
import { originOf, type NormalizedSettings } from "../shared/settings-schema.ts";

export interface VaultRecord {
  readonly version: 1;
  readonly owner: string;
  readonly credential: number[];
  readonly salt: number[];
  readonly iv: number[];
  readonly ciphertext: number[];
}

export interface KeyProtector {
  seal(key: string, owner: string): Promise<VaultRecord>;
  open(record: VaultRecord): Promise<string>;
}

export function ownerOf(settings: Pick<NormalizedSettings, "presetId" | "protocol" | "aiBaseUrl">): string {
  return JSON.stringify([settings.presetId, settings.protocol, originOf(settings.aiBaseUrl)]);
}

export function validVault(record: unknown, owner: string): record is VaultRecord {
  if (!record || typeof record !== "object") return false;
  const r = record as Partial<VaultRecord>;
  const bytes = (a: unknown, min: number, max = min) =>
    Array.isArray(a) && a.length >= min && a.length <= max && a.every((b) => Number.isInteger(b) && b >= 0 && b <= 255);
  return r.version === 1 && r.owner === owner && bytes(r.credential, 1, 1024) && bytes(r.salt, 32) && bytes(r.iv, 12) && bytes(r.ciphertext, 17, 65536);
}

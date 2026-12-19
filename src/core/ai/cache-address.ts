import { sha256Hex } from "../task-keys.ts";

// 旧缓存的键是完整地址（画面探测还拼了模型名），原地改名时保持期限与结果不变。
export const cacheAddress = (key: string) => sha256Hex("endpoint-cache/v1/" + key);
export async function privateKeys<T>(items: Record<string, T>) {
  const result: Record<string, T> = {};
  for (const [key, item] of Object.entries(items)) {
    const name = /^[a-f0-9]{64}$/.test(key) ? key : await cacheAddress(key);
    result[name] = item;
  }
  return result;
}

import type { KeyProtector } from "../../src/platform/vault.ts";

// 只测试存储协议，真实加解密另在浏览器验证。明文只留在这个测试替身的内存中。
export function fakePasskey(): KeyProtector {
  const secrets = new Map<string, string>();
  return {
    async seal(key, owner) {
      const credential = Array.from(crypto.getRandomValues(new Uint8Array(32)));
      secrets.set(JSON.stringify(credential), key);
      return { version: 1, owner, credential, ciphertext: Array(32).fill(7), iv: Array(12).fill(3), salt: Array(32).fill(5) };
    },
    async open(record) {
      const key = secrets.get(JSON.stringify(record.credential));
      if (!key) throw new Error("unknown test credential");
      return key;
    },
  };
}

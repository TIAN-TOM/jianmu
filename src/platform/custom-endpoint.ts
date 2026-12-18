// 服务地址可能在路径中包含令牌。设置页和后台沿用同一把设置锁，单独保管地址密钥，
// 不读取学习密钥、学习目录或正文。清全部时随管理表一起删除。
import { request, studyDatabase } from "./study-db.ts";
import { isRecord } from "../shared/guards.ts";
import { SETTINGS_STORAGE_KEY } from "../shared/names.ts";

const id = "endpoint-key";
const encoder = new TextEncoder();
const aad = () => encoder.encode(JSON.stringify([location.origin, SETTINGS_STORAGE_KEY, "aiBaseUrl", 1]));

export function customEndpoint(factory: IDBFactory) {
  async function readKey(create: boolean): Promise<CryptoKey> {
    const db = studyDatabase(factory);
    const get = () => db.tx(["studyState"], false, async (t) => (await request(t("studyState").get(id)))?.key);
    try {
      let key = await get();
      if (!key && create) {
        const candidate = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
        await db.tx(["studyState"], true, async (t) => {
          const table = t("studyState");
          if (await request(table.get("clear"))) throw new Error("Clearing");
          if (!(await request(table.get(id)))) table.add({ id, key: candidate });
        });
        key = await get();
      }
      if (!key || key.extractable || key.algorithm.name !== "AES-GCM") throw new Error("EndpointKey");
      return key;
    } finally {
      db.close();
    }
  }
  return {
    async protect(value: Record<string, unknown>) {
      if (value.presetId !== "custom" || !value.aiBaseUrl) return value;
      const { aiBaseUrl, ...rest } = value;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await readKey(true);
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad() }, key, encoder.encode(String(aiBaseUrl)));
      const sealed = { ...rest, protectedEndpoint: { v: 1, iv: [...iv], data: [...new Uint8Array(data)] } };
      if (((await this.restore(sealed)) as Record<string, unknown>).aiBaseUrl !== aiBaseUrl) throw new Error("EndpointCheck");
      return sealed;
    },
    async restore(value: unknown): Promise<unknown> {
      if (!isRecord(value) || !("protectedEndpoint" in value)) return value;
      const { protectedEndpoint: box, ...rest } = value;
      if (!isRecord(box) || box.v !== 1 || !Array.isArray(box.iv) || !Array.isArray(box.data) || rest.presetId !== "custom")
        throw new Error("EndpointFormat");
      const raw = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: new Uint8Array(box.iv), additionalData: aad() },
        await readKey(false),
        new Uint8Array(box.data),
      );
      return { ...rest, aiBaseUrl: new TextDecoder("utf-8", { fatal: true }).decode(raw) };
    },
  };
}

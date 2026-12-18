import type { KeyProtector, VaultRecord } from "../../platform/vault.ts";

const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));
const encode = (text: string) => new TextEncoder().encode(text);
const array = (value: ArrayBuffer) => Array.from(new Uint8Array(value));
const prf = (salt: number[]) => ({ prf: { eval: { first: new Uint8Array(salt) } } }) as AuthenticationExtensionsClientInputs;

// 创建后才知道这把凭据是否可用于派生密钥。仅显示本次随机生成的名称。
export class UnsupportedPasskey extends Error {
  readonly credentialName: string;
  constructor(credentialName: string) {
    super("prf");
    this.credentialName = credentialName;
  }
}

function verified(credential: Credential | null, id?: number[]) {
  if (!credential) throw new Error("unavailable");
  const c = credential as PublicKeyCredential;
  const response = c.response;
  const data =
    "authenticatorData" in response
      ? (response as AuthenticatorAssertionResponse).authenticatorData
      : (response as AuthenticatorAttestationResponse).getAuthenticatorData();
  if (!((new Uint8Array(data)[32] ?? 0) & 4)) throw new Error("verification");
  const credentialId = array(c.rawId);
  if (id && (credentialId.length !== id.length || id.some((b, i) => credentialId[i] !== b))) throw new Error("credential");
  const extensions = c.getClientExtensionResults() as { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };
  return { credentialId, enabled: extensions.prf?.enabled, material: extensions.prf?.results?.first };
}

type Input = Pick<VaultRecord, "salt" | "credential">;
async function assertion(r: Input) {
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      userVerification: "required",
      timeout: 120000,
      allowCredentials: [{ id: new Uint8Array(r.credential), type: "public-key" }],
      extensions: prf(r.salt),
    },
  });
  return verified(credential, r.credential).material;
}

async function derive(result: ArrayBuffer | undefined, salt: number[]) {
  if (result?.byteLength !== 32) throw new Error("prf");
  const raw = new Uint8Array(result);
  try {
    const input = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(salt), info: encode("jianmu/api-key/v1") },
      input,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    raw.fill(0);
  }
}

const params = (r: Omit<VaultRecord, "ciphertext">) => ({
  name: "AES-GCM",
  iv: new Uint8Array(r.iv),
  additionalData: encode(JSON.stringify([location.origin, r.version, r.owner, r.credential])),
});
async function decrypt(key: CryptoKey, r: VaultRecord) {
  const bytes = new Uint8Array(await crypto.subtle.decrypt(params(r), key, new Uint8Array(r.ciphertext)));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } finally {
    bytes.fill(0);
  }
}

export const passkeys: KeyProtector = {
  async seal(secret, owner) {
    const salt = Array.from(random(32));
    const name = "Jianmu " + crypto.randomUUID().slice(0, 8);
    const { credentialId, enabled, material } = verified(
      await navigator.credentials.create({
        publicKey: {
          challenge: random(32),
          rp: { name: "Jianmu" },
          user: { id: random(32), name, displayName: name },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: { residentKey: "required", userVerification: "required" },
          timeout: 120000,
          extensions: prf(salt),
        },
      }),
    );
    if (enabled === false) throw new UnsupportedPasskey(name);
    const header = { version: 1 as const, owner, credential: credentialId, iv: Array.from(random(12)), salt };
    const result = material ?? (await assertion(header));
    if (!result) throw new UnsupportedPasskey(name);
    const key = await derive(result, salt);
    const bytes = encode(secret);
    try {
      const ciphertext = array(await crypto.subtle.encrypt(params(header), key, bytes));
      const record = { ...header, ciphertext };
      if ((await decrypt(key, record)) !== secret) throw new Error("verify");
      return record;
    } finally {
      bytes.fill(0);
    }
  },
  async open(r) {
    return decrypt(await derive(await assertion(r), r.salt), r);
  },
};

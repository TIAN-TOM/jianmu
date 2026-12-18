import { checkNote, checkOverview, checkQa, checkTranslation } from "../../core/backup/records.ts";
import { isMode } from "../../core/mode/decide.ts";
import { storedRatings } from "../../core/ratings.ts";
import { parseVideoKey } from "../../core/video-ref.ts";
import { isRecord } from "../../shared/guards.ts";
import { RATINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY, type StoreName } from "../../shared/names.ts";
import { FIRST_VERSION_STORES } from "../../platform/idb.ts";
import { rowOf } from "../stores/imports.ts";

export type Kind = StoreName | typeof RATINGS_STORAGE_KEY | typeof TRIAGE_STORAGE_KEY;
export type Row = Record<string, unknown>;
export function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Error("StudyIntegrity");
}
export const localKind = (kind: Kind): kind is typeof RATINGS_STORAGE_KEY | typeof TRIAGE_STORAGE_KEY =>
  kind === RATINGS_STORAGE_KEY || kind === TRIAGE_STORAGE_KEY;

export function identity(kind: Kind, value: unknown): string {
  if (kind === RATINGS_STORAGE_KEY) {
    ensure(Array.isArray(value) && storedRatings(value).length === value.length);
    return kind;
  }
  ensure(isRecord(value));
  if (kind === TRIAGE_STORAGE_KEY) {
    ensure(
      value.version === 1 && isRecord(value.official) && (value.list === null || (isRecord(value.list) && Array.isArray(value.list.items))),
    );
    return kind;
  }
  const key = value[FIRST_VERSION_STORES[kind].keyPath];
  ensure(typeof key === "string" && key);
  switch (kind) {
    case "notes":
      ensure(checkNote(value) && Number.isFinite(value.createdAt));
      break;
    case "qa":
      ensure(checkQa(value));
      break;
    case "translations": {
      const checked = checkTranslation(value);
      ensure(checked && isRecord(value.segments) && Object.keys(checked.segments).length === Object.keys(value.segments).length);
      break;
    }
    case "overviews":
      ensure(checkOverview(value));
      break;
    case "channels":
      ensure(isMode(value.mode));
      break;
    case "cache":
      ensure(parseVideoKey(key) && Number.isFinite(value.timestamp));
      break;
    case "imports":
      ensure(parseVideoKey(key) && rowOf(key as Parameters<typeof rowOf>[0], value));
      break;
  }
  return key;
}

const utf8 = new TextEncoder();
const bytes = (v: unknown) => utf8.encode(JSON.stringify(v));
const CHUNK = 512 * 1024;
export interface Box {
  id: string;
  parts: { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }[];
}
interface Pair {
  id: string;
  group: string;
  content: CryptoKey;
  index: CryptoKey;
}
export interface Keys extends Pair {
  check: Box;
  proof: string;
}

export async function token(keys: Pair, ...fields: unknown[]) {
  const signature = await crypto.subtle.sign("HMAC", keys.index, bytes([1, location.origin, keys.group, ...fields]));
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}
function aad(keys: Pair, id: string, fields: unknown[], length: number, i: number) {
  return bytes([location.origin, "study", 1, keys.group, id, fields, length, i]);
}
export async function seal(keys: Pair, id: string, fields: unknown[], value: unknown): Promise<Box> {
  const raw = bytes(value);
  const length = Math.ceil(raw.length / CHUNK);
  const parts = await Promise.all(
    Array.from({ length }, async (_, i) => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, tagLength: 128, additionalData: aad(keys, id, fields, length, i) },
        keys.content,
        raw.subarray(i * CHUNK, (i + 1) * CHUNK),
      );
      return { iv, data };
    }),
  );
  return { id, parts };
}
export async function unseal<T>(keys: Pair, box: Box, id: string, fields: unknown[]): Promise<T> {
  ensure(box?.id === id && box.parts.length);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  for (const [i, { iv, data }] of box.parts.entries()) {
    const raw = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, tagLength: 128, additionalData: aad(keys, id, fields, box.parts.length, i) },
      keys.content,
      data,
    );
    text += decoder.decode(raw, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as T;
}
export async function generate(): Promise<Keys> {
  const pair: Pair = {
    id: "pair",
    group: crypto.randomUUID(),
    content: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
    index: await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]),
  };
  const proof = await token(pair, "check");
  return { ...pair, proof, check: await seal(pair, "check", [proof], "study-v1") };
}
export async function verify(keys: Keys) {
  ensure(keys?.id === "pair" && !keys.content.extractable && !keys.index.extractable);
  ensure(keys.proof === (await token(keys, "check")));
  ensure((await unseal(keys, keys.check, "check", [keys.proof])) === "study-v1");
}

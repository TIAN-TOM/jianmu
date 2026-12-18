import {matchesSettings,type SettingsTicket} from "./clear-settings.ts";
import { ownerOf, validVault, type KeyProtector, type VaultRecord } from "./vault.ts";
// 设置的读写。密钥默认只进会话存储；用户勾了记住并保存，才将密文写进独立的本机记录。其余设置长期存在本机存储。
// 一次保存分几步写，失败还要把密钥换回去，交错起来会互相冲掉，所以写都排在同一把独占锁里；
// 读用共享锁，不会读到保存做到一半的状态。
import type { ActivationKind, NoticeStatus } from "../core/consent.ts";
import { describe } from "../core/errors.ts";
import { SETTINGS_ERROR_CODES, type SettingsErrorCode } from "../core/errors/settings.ts";
import {
  API_KEY_LOCAL_KEY,
  VAULT_KEY,
  AUTO_SKIP_KEY,
  KEY_EPOCH,
  API_KEY_SESSION_KEY,
  SETTINGS_LOCK_NAME,
  SETTINGS_REVISION_KEY,
  SETTINGS_STORAGE_KEY,
} from "../shared/names.ts";
import {
  ACTIVATION_CONFIRMED,
  activationStatus,
  DATA_CONSENT_CONFIRMED,
  DEFAULTS,
  normalize,
  originOf,
  type NormalizedSettings,
  type SettingsInput,
} from "../shared/settings-schema.ts";
import { refreshedConsent } from "../shared/settings-carry.ts";
import { clearTargets } from "../shared/storage-plan.ts";
import type { Locks } from "./locks.ts";
import { readItem, restrictToTrustedContexts, type ExtensionStorage } from "./storage.ts";

export interface SettingsStoreDeps {
  readonly openVideos?: () => Promise<Record<string, string | null>>;
  readonly storage: ExtensionStorage;
  readonly locks: Locks;
}

/** 读出的设置带着当时的修订号。修订号在规整时丢掉，不进存储。 */
export interface LoadedSettings extends NormalizedSettings {
  readonly settingsRevision: string;
  readonly keyEpoch?: string;
  readonly legacyRemoved?: true;
  readonly hasKey?: boolean;
  readonly endpointUnavailable?:boolean;
}

export interface WrittenSettings extends LoadedSettings {
  /** 这次写之前在锁里读到的修订号。和表单记着的对不上，说明排队等锁时别的页面改过，表单要重新载入。 */
  readonly previousRevision: string;
}

/** 即改即存的设置。 */
const INSTANT_FIELDS = [
  "accentTheme",
  "themeMode",
  "uiFontScale",
  "inPageCard",
  "autoOverview",
  "autoOverviewMinutes",
  "featureEfforts",
  "analysisChunkMode",
  "language",
] as const;

/**
 * update 能改的字段，加上清空密钥、关掉记住这两个收回的动作，和答过「要不要记住密钥」。featureEfforts 只带要改的那几项功能，其余照旧。
 * 清空密钥时「问过」跟着回到没问过。写密钥、改来源、换服务商、打开记住都走 save，那里核对修订号。
 */
export type SettingsPatch = Pick<SettingsInput, (typeof INSTANT_FIELDS)[number]> & {
  readonly aiApiKey?: "";
  readonly rememberApiKey?: false;
  readonly rememberKeyAsked?: true;
};

export type { SettingsErrorCode };

export interface SettingsError extends Error {
  readonly code: SettingsErrorCode;
}

/** 不含密钥的设置：给外观、卡片开关这类读取用，回复和广播里带出去也不会带上密钥。 */
export type PublicSettings = Omit<NormalizedSettings, "aiApiKey" | "aiApiKeyOrigin">;

/** 设置读写抛出来的错：码在设置的码表里。经路由回给页面时只放码，不放异常。 */
export function isSettingsError(error: unknown): error is SettingsError {
  if (!(error instanceof Error)) return false;
  const { code } = error as { code?: unknown };
  return (SETTINGS_ERROR_CODES as readonly unknown[]).includes(code);
}

export interface SettingsStore {
  /** 读出完整设置，含算数的那份密钥。 */
  readonly load: () => Promise<LoadedSettings>;
  /** 读出不含密钥的设置，只读本机设置这一项，不碰密钥记录。 */
  readonly loadPublic: () => Promise<PublicSettings>;
  /**
   * 表单整份替换已存的设置，规整后分开存，记不记住看表单里的开关。返回规整后的完整设置。
   * 页面要自己补全表单上没有的字段。来源也是：新填的密钥来源留空，归到当前地址，留着旧来源会被当成别家的丢掉；
   * 换了地址后重新贴同一把，要写明新来源，否则按已存的那把算，不跟过去。
   * expectedRevision 用表单打开时记下的修订号，不用这次 load 读到的，在锁里核对，对不上就整次不存（SETTINGS_STALE）：
   * 别处清过密钥或全部数据之后，旧表单写不回去。
   */
  readonly save: (form: SettingsInput, expectedRevision: string, protector?: KeyProtector, rotate?: boolean) => Promise<WrittenSettings>;
  readonly lock: () => Promise<WrittenSettings>;
  readonly unlock: (protector: KeyProtector, expectedRevision?: string) => Promise<WrittenSettings>;
  /**
   * 在已存的设置上改几项再存，读和写在同一次排队里做完。SettingsPatch 之外的字段带来也不认。
   * 不核对修订号：调用方拿 previousRevision 和自己记着的比，判断别的页面改过没有。
   */
  readonly update: (patch: SettingsPatch) => Promise<WrittenSettings>;
  /** 用户勾选或取消数据说明：只有 true 才记下当前说明的版本和指纹，别的值一律清掉。和 update 一样不核对修订号。 */
  readonly setDataConsent: (given: boolean) => Promise<WrittenSettings>;
  /** 启用确认还算不算数，不算时给出这次要显示的说明。 */
  readonly activation: () => Promise<NoticeStatus<ActivationKind>>;
  /** 用户点了「启用简幕」：记下当前说明的版本和指纹，回写入之后的启用状态，不带设置和密钥。 */
  readonly confirmActivation: () => Promise<NoticeStatus<ActivationKind>>;
  /**
   * 清除全部数据时先写入清除表里标 renew 的新值，再清两个存储区，都排在同一把锁里：
   * 保存要么整段在清除之前、随后被清掉，要么整段在之后，并且核对不过清除之前打开的表单。
   */
  readonly clearAll: (ticket?:SettingsTicket) => Promise<void>;
}

/** 一次读到的存储内容。 */
interface Snapshot {
  readonly stored: unknown;
  readonly raw: unknown;
  readonly unavailable:boolean;
  readonly localRecord: unknown;
  readonly vault: unknown;
  readonly epoch: string;
  readonly sessionRecord: unknown;
  readonly revision: string;
}

const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> => (typeof value === "object" && value !== null ? { ...value } : {});

function settingsError(code: SettingsErrorCode, cause?: unknown): SettingsError {
  return Object.assign(new Error(describe(code, undefined, "zh"), { cause }), { code });
}

function compose(snapshot: Snapshot): NormalizedSettings {
  const record = fieldsOf(snapshot.sessionRecord);
  const stored = fieldsOf(snapshot.stored);
  const encrypted = snapshot.vault != null;
  const matches = !snapshot.unavailable && (snapshot.epoch ? record["epoch"] === snapshot.epoch : !record["epoch"] && !stored["rememberApiKey"]);
  const key = matches && typeof record["origin"] === "string" && record["origin"] ? record["key"] : "";
  const result = normalize({ ...stored, keyLocked: false, rememberApiKey: encrypted, aiApiKey: key, aiApiKeyOrigin: record["origin"] });
  if (encrypted && (!validVault(snapshot.vault, ownerOf(result)) || !result.aiApiKey)) return { ...result, aiApiKey: "", aiApiKeyOrigin: "", keyLocked: true };
  return result;
}

function withoutApiKey({ aiApiKey: _key, aiApiKeyOrigin: _origin, keyLocked: _locked, ...rest }: NormalizedSettings) {
  return rest;
}

function activationOf({ activationVersion, activationFingerprint }: NormalizedSettings) {
  return { activationVersion, activationFingerprint };
}

function credentialChanged(next: NormalizedSettings, before: NormalizedSettings): boolean {
  return next.aiApiKey !== before.aiApiKey || next.aiApiKeyOrigin !== before.aiApiKeyOrigin || next.rememberApiKey !== before.rememberApiKey;
}

function consentChanged(next: NormalizedSettings, before: NormalizedSettings): boolean {
  return next.dataConsentVersion !== before.dataConsentVersion || next.dataConsentFingerprint !== before.dataConsentFingerprint;
}

// 表单没写来源时，规整把密钥归到当前地址，这只给刚填的密钥用：还是已存的那把，就按它绑定的来源核对。
function settingsFromForm(form: SettingsInput, before: NormalizedSettings): NormalizedSettings {
  const settings = normalize(form);
  const stated = typeof form.aiApiKeyOrigin === "string" && form.aiApiKeyOrigin !== "";
  if (stated || settings.aiApiKey !== before.aiApiKey) return settings;
  return normalize({ ...form, aiApiKeyOrigin: before.aiApiKeyOrigin });
}

// 类型挡不住跨消息传来的值，这里按名单再挑一遍。
function allowedFields(patch: SettingsPatch): SettingsInput {
  const present = INSTANT_FIELDS.filter((field) => Object.hasOwn(patch, field));
  return {
    ...Object.fromEntries(present.map((field) => [field, patch[field]])),
    ...(patch.rememberKeyAsked === true ? { rememberKeyAsked: true } : {}),
    // 清除密钥：下一把密钥保存以后重新问要不要记住。
    ...(patch.aiApiKey === "" ? { aiApiKey: "", rememberKeyAsked: false } : {}),
    ...(patch.rememberApiKey === false ? { rememberApiKey: false } : {}),
  };
}

export function createSettingsStore({ storage, locks, openVideos }: SettingsStoreDeps): SettingsStore {
  const exclusive = <T>(work: () => T) => locks.exclusive(SETTINGS_LOCK_NAME, work);
  const shared = <T>(work: () => T) => locks.shared(SETTINGS_LOCK_NAME, work);

  const restore=async(raw:unknown)=>storage.endpoint?storage.endpoint.restore(raw):raw;
  const protect=async(raw:Record<string,unknown>)=>storage.endpoint?storage.endpoint.protect(raw):raw;
  // 下面三个只能在锁里调用，锁里不能再走 load、save。
  async function read(): Promise<Snapshot> {
    const [local, session] = await Promise.all([
      storage.local.get([SETTINGS_STORAGE_KEY, API_KEY_LOCAL_KEY, SETTINGS_REVISION_KEY, VAULT_KEY, KEY_EPOCH]),
      storage.session.get(API_KEY_SESSION_KEY),
    ]);
    const revision = local[SETTINGS_REVISION_KEY];
    const raw=local[SETTINGS_STORAGE_KEY];
    let stored=raw, unavailable=false;
    // 旧密钥的撤销不能依赖另一个存储区的可用性。
    if(local[API_KEY_LOCAL_KEY]===undefined){
      try{stored=await restore(raw);}
      catch{
        unavailable=true;
        stored={...fieldsOf(raw),presetId:"custom",aiBaseUrl:""};
      }
    }
    return {
      raw,stored,unavailable,
      localRecord: local[API_KEY_LOCAL_KEY],
      vault: local[VAULT_KEY],
      epoch: typeof local[KEY_EPOCH] === "string" ? local[KEY_EPOCH] : "",
      sessionRecord: session[API_KEY_SESSION_KEY],
      revision: typeof revision === "string" ? revision : "",
    };
  }

  // 旧版只读一次是否有记录，任何路径都不能把明文装进新表单或请求。
  async function clean(snapshot: Snapshot): Promise<Snapshot> {
    if (snapshot.localRecord === undefined) return snapshot;
    const settings = fieldsOf(snapshot.stored);
    try{
      if(!snapshot.vault&&settings["rememberApiKey"]===true){
        const {aiApiKey:_key,aiApiKeyOrigin:_origin,...rest}=settings;
        await storage.session.remove(API_KEY_SESSION_KEY);
        await storage.local.set({
          [SETTINGS_STORAGE_KEY]:{...rest,rememberApiKey:false,legacyRemoved:true},
          [KEY_EPOCH]:crypto.randomUUID(),[SETTINGS_REVISION_KEY]:crypto.randomUUID()
        });
      }
    }finally{
      await storage.local.remove(API_KEY_LOCAL_KEY);
      if(await readItem(storage.local,API_KEY_LOCAL_KEY)!==undefined)throw settingsError("SETTINGS_STALE");
    }
    return read();
  }

  function loaded(s: Snapshot): LoadedSettings {
    const settings = compose(s);
    return {
      ...settings,
      settingsRevision: s.revision,
      ...(s.unavailable?{endpointUnavailable:true,hasKey:!!s.sessionRecord}:{}),
      ...(s.epoch ? { keyEpoch: s.epoch } : {}),
      ...(fieldsOf(s.stored)["legacyRemoved"] && !settings.aiApiKey && !s.vault ? { legacyRemoved: true as const } : {}),
    };
  }
  async function currentSnapshot() {
    const s = await shared(read);
    return s.localRecord === undefined ? s : exclusive(async () => clean(await read()));
  }
  function check(s: Snapshot, expected: string) {
    if (s.revision !== expected) throw settingsError("SETTINGS_STALE");
  }

  async function write(
    next: NormalizedSettings,
    current: Snapshot,
    change: { box?: VaultRecord; clear?: boolean; transition?: boolean } = {},
  ): Promise<WrittenSettings> {
    const before = compose(current);
    const keep = !change.clear && next.rememberApiKey && ownerOf(next) === ownerOf(before) && current.vault != null;
    const box = change.box ?? (keep ? current.vault : undefined);
    const rememberApiKey = box != null;
    const settings = { ...next, rememberApiKey, rememberKeyAsked: rememberApiKey || (before.aiApiKey && !next.aiApiKey ? false : next.rememberKeyAsked) };
    const changed = !!change.transition || !!change.box || credentialChanged(settings, before) || (!settings.aiApiKey && current.sessionRecord !== undefined);
    const revision = changed || consentChanged(settings, before) ? crypto.randomUUID() : current.revision;
    const publicFields={...withoutApiKey(settings),...(!changed&&fieldsOf(current.stored)["legacyRemoved"]?{legacyRemoved:true}:{})};
    const original=fieldsOf(current.raw);
    const retainEndpoint=settings.presetId==="custom"&&settings.aiBaseUrl===before.aiBaseUrl&&original.protectedEndpoint!==undefined;
    let stored:Record<string,unknown>;
    if(retainEndpoint){
      const {aiBaseUrl:_address,...fields}=publicFields;
      stored={...fields,protectedEndpoint:original.protectedEndpoint};
    }else if(change.transition&&!settings.aiApiKey&&settings.presetId==="custom"&&settings.aiBaseUrl===before.aiBaseUrl){
      // 无法加密旧地址时仍须能撤销密钥。保留原有设置，绝不把密文换回明文。
      stored={...original,rememberApiKey};
      delete stored.aiApiKey;
      delete stored.aiApiKeyOrigin;
    }else stored=await protect(publicFields);
    const entries: Record<string, unknown> = {
      [SETTINGS_STORAGE_KEY]:stored,
      ...(revision === current.revision ? {} : { [SETTINGS_REVISION_KEY]: revision }),
    };
    if (changed) {
      const epoch = crypto.randomUUID();
      entries[KEY_EPOCH] = epoch;
      if (box) entries[VAULT_KEY] = box;
      const { aiApiKey: key, aiApiKeyOrigin: origin } = settings;
      // 把会话记录和本机版本绑定。写到一半退出，版本不匹配，旧值和新值都不能误用。
      const recovering = key && !before.aiApiKey && settings.autoOverview && activationStatus(settings).state === "current";
      const skip = recovering && openVideos ? await openVideos() : undefined;
      if (!key) await storage.local.set({ [SETTINGS_REVISION_KEY]: revision, [KEY_EPOCH]: epoch });
      else if (current.sessionRecord && !change.box) await storage.local.set({ [SETTINGS_REVISION_KEY]: revision });
      if (key) {
        try {
          await storage.session.set({ [API_KEY_SESSION_KEY]: { key, origin, epoch }, ...(skip ? { [AUTO_SKIP_KEY]: skip } : {}) });
        } catch (error) {
          if (current.sessionRecord && !change.box) await storage.local.set({ [SETTINGS_REVISION_KEY]: current.revision });
          throw error;
        }
      } else await storage.session.remove(API_KEY_SESSION_KEY);
      try {
        if (!box && current.vault != null) entries[VAULT_KEY] = null;
        await storage.local.set(entries);
      } catch (error) {
        if (current.sessionRecord && key) await storage.session.set({ [API_KEY_SESSION_KEY]: current.sessionRecord }).catch(() => {});
        else await storage.session.remove(API_KEY_SESSION_KEY).catch(() => {});
        throw error;
      }
      if (!box && current.vault != null) await storage.local.remove(VAULT_KEY);
    } else await storage.local.set(entries);
    if (before.autoOverview && !settings.autoOverview) await storage.session.remove(AUTO_SKIP_KEY);
    return { ...loaded(await read()), previousRevision: current.revision };
  }

  return {
    load: async () => loaded(await currentSnapshot()),
    save: async (form, expectedRevision, protector, rotate = false) => {
      const prepare = (s: Snapshot) => {
        check(s, expectedRevision);
        const before = compose(s);
        const restore = form.aiApiKey === undefined && ownerOf(before) === ownerOf(normalize(form));
        const next = settingsFromForm(
          { ...form, keyLocked: false, ...(restore ? { aiApiKey: before.aiApiKey, aiApiKeyOrigin: before.aiApiKeyOrigin } : {}) },
          before,
        );
        return { ...next, ...activationOf(before) };
      };
      let box: VaultRecord | undefined;
      let sealed: NormalizedSettings | undefined;
      if (form.rememberApiKey === true) {
        const s = await currentSnapshot();
        const next = prepare(s);
        if (next.aiApiKey && (rotate || !s.vault || credentialChanged(next, compose(s)) || ownerOf(next) !== ownerOf(compose(s)))) {
          if (!next.aiApiKeyOrigin || next.aiApiKeyOrigin !== originOf(next.aiBaseUrl)) throw settingsError("REMEMBER_KEY_UNBOUND");
          try {
            await restrictToTrustedContexts(storage.local);
          } catch (cause) {
            throw settingsError("REMEMBER_KEY_UNPROTECTED", cause);
          }
          if (!protector) throw settingsError("REMEMBER_KEY_UNPROTECTED");
          box = await protector.seal(next.aiApiKey, ownerOf(next));
          if (!validVault(box, ownerOf(next))) throw settingsError("REMEMBER_KEY_UNPROTECTED");
          sealed = next;
        }
      }
      return exclusive(async () => {
        const s = await clean(await read());
        const next = prepare(s);
        if (sealed && (ownerOf(next) !== ownerOf(sealed) || next.aiApiKey !== sealed.aiApiKey)) throw settingsError("SETTINGS_STALE");
        if (!box && next.rememberApiKey && next.aiApiKey && (!s.vault || credentialChanged(next, compose(s)) || ownerOf(next) !== ownerOf(compose(s))))
          throw settingsError("SETTINGS_STALE");
        return write(next, s, { box, clear: form.aiApiKey !== undefined && !next.aiApiKey });
      });
    },
    lock: () =>
      exclusive(async () => {
        const s = await clean(await read());
        return write({ ...compose(s), aiApiKey: "", aiApiKeyOrigin: "" }, s, { transition: true });
      }),
    unlock: async (protector, expectedRevision) => {
      const s = await currentSnapshot();
      if (expectedRevision !== undefined) check(s, expectedRevision);
      const settings = compose(s);
      if (s.unavailable || !settings.keyLocked || !validVault(s.vault, ownerOf(settings))) throw settingsError("SETTINGS_STALE");
      await restrictToTrustedContexts(storage.local);
      const key = await protector.open(s.vault);
      if (!key) throw settingsError("REMEMBER_KEY_UNBOUND");
      return exclusive(async () => {
        const fresh = await read();
        check(fresh, s.revision);
        if (JSON.stringify(s.vault) !== JSON.stringify(fresh.vault)) throw settingsError("SETTINGS_STALE");
        return write(normalize({ ...compose(fresh), keyLocked: false, aiApiKey: key }), fresh, { transition: true });
      });
    },
    update: (patch) =>
      exclusive(async () => {
        const current = await clean(await read());
        const before = compose(current);
        const fields = allowedFields(patch);
        const efforts = fields.featureEfforts !== undefined ? { featureEfforts: { ...before.featureEfforts, ...fieldsOf(fields.featureEfforts) } } : {};
        const clear = fields.aiApiKey === "";
        if (before.keyLocked && fields.rememberApiKey === false && !clear) throw settingsError("SETTINGS_STALE");
        return write(normalize({ ...before, ...fields, ...efforts }), current, { clear, transition: clear });
      }),
    setDataConsent: (given) =>
      exclusive(async () => {
        const current = await clean(await read());
        const { dataConsentVersion, dataConsentFingerprint } = given === true ? DATA_CONSENT_CONFIRMED : DEFAULTS;
        return write({ ...compose(current), dataConsentVersion, dataConsentFingerprint }, current);
      }),
    loadPublic: () => shared(async () => {
      const raw=await readItem(storage.local,SETTINGS_STORAGE_KEY);
      try{return withoutApiKey(normalize(await restore(raw)));}
      catch{return withoutApiKey(normalize({...fieldsOf(raw),presetId:"custom",aiBaseUrl:"",autoOverview:false}));}
    }),
    activation: () => shared(async () => activationStatus(await readItem(storage.local, SETTINGS_STORAGE_KEY))),
    confirmActivation: () =>
      exclusive(async () => {
        const current = await clean(await read());
        // 开发者本人的日用包：侧边栏「说明更新了」看过以后也走这里，同意过的数据说明一起记成当前这一版。
        const consent = FEATURE_KEEP_CONSENT ? refreshedConsent(compose(current)) : {};
        return activationStatus(await write({ ...compose(current), ...ACTIVATION_CONFIRMED, ...consent }, current));
      }),
    clearAll: (ticket) =>
      exclusive(async () => {
        if(ticket&&!await matchesSettings(storage.local,ticket,true))throw settingsError("SETTINGS_STALE");
        const { local, session, renew } = clearTargets("all");
        const renewed = Object.fromEntries(renew.map((key) => [key, ticket?.next??crypto.randomUUID()]));
        // 先换修订号：后面哪一步失败或后台被杀，清除之前打开的表单都核对不过。
        // 存储写满时可能写不进去，这不能挡住清除：连旧修订号一起删掉，删完再写。
        const written = await storage.local.set(renewed).then(
          () => true,
          () => false,
        );
        await storage.local.remove(written ? local.filter((key) => !renew.includes(key)) : [...local]);
        await storage.session.remove([...session]);
        if (!written) await storage.local.set(renewed);
      }),
  };
}

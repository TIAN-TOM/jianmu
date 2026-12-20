// 消息分发。顺序是：认发送方、认消息（不认识的单独回码）、按路由表放行发送方、核对请求形状、要手势的先打开侧边栏、
// 过启用闸门、这时才按地址认内容脚本的站点和视频、卡片开关、处理。闸门之前不读任何网页地址。
// 端口走同一套发送方核对和启用闸门；连上以后启用失效就断开，会发起工作的消息每条再查一次启用。
import type { ClearEpoch, ClearGuard } from "../core/clear-guard.ts";
import { fail, ok, type ErrorCode, type Failure, type Result } from "../core/errors.ts";
import { resolveOutputLang, type OutputLang } from "../core/output-lang.ts";
import type { Platform, VideoKey } from "../core/video-ref.ts";
import { isRecord } from "../shared/guards.ts";
import { jsonCopy, type PortLike } from "../platform/messaging.ts";
import { isSettingsError, type SettingsStore } from "../platform/settings-store.ts";
import { activationStatus } from "../shared/settings-schema.ts";
import { isQuotaError } from "../platform/storage.ts";
import { CONTENT_SENDERS, type Api, type PageName, type PortEvent, type PortMessage, type PortName, type PortNotice, type RouteName, type SenderKind } from "../shared/messages.ts";
import type { FrameRouteName } from "../shared/messages/frame.ts";
import type { YoutubeRouteName } from "../shared/messages/youtube.ts";
import type { ContentTabs } from "./content-tabs.ts";
import { errorLabel, type Log } from "./log.ts";
import type { MessageSender, SenderCtx, Senders, SiteSenderCtx } from "./senders.ts";

/** 确认前放行的路由在类型上不能要发送方的视频：确认前不读网页地址。 */
type Gate =
  | { readonly beforeEnable: true; readonly video?: never }
  | {
      readonly beforeEnable?: undefined;
      readonly video?: "from-sender";
      /** 独立清空一种资料时同步递增。检查启用或卡片开关期间清过，就不再交给处理函数。 */
      readonly clearRevision?: () => number;
    };

export interface HandlerCtx {
  /** 后台收到请求时的清除代数。 */
  readonly since?: ClearEpoch | undefined;
  readonly sender: SenderCtx | SiteSenderCtx;
  /** 卡片过了启用、站点和视频核对以后才有，不能由网页指定。 */
  readonly cardVideo?: VideoKey;
  /** 要手势的路由：分发时已经同步发起了打开侧边栏，这里是它的结果。 */
  readonly panelOpened?: Promise<boolean>;
}

export type Route<K extends RouteName> = Gate & {
  readonly senders: readonly SenderKind[];
  /** senders 含 page 时，再点名收哪些扩展页面。 */
  readonly pages?: readonly PageName[];
  /** 只查形状，不碰地址和存储。 */
  readonly validate: (req: unknown, ctx: SenderCtx) => req is Api[K]["req"];
  /** 只有幂等的请求断线时由页面自动重试。 */
  readonly idempotent?: boolean;
  /** 打开侧边栏要在用户手势还有效时同步调用，分发时先开再做别的。 */
  readonly gesture?: "open-panel";
  readonly handler: (req: Api[K]["req"], ctx: HandlerCtx) => Promise<Result<Api[K]["res"]>>;
};

/** 解释当前画面的几条、YouTube 代开文字稿只在各自的构建开关打开时有，见 routes/frame.ts、routes/youtube.ts。 */
type OptionalRouteName = FrameRouteName | YoutubeRouteName;
export type Routes = { readonly [K in Exclude<RouteName, OptionalRouteName>]: Route<K> } & { readonly [K in OptionalRouteName]?: Route<K> };

/** 分发只看这些字段，测试可以喂造好的路由表。 */
export type AnyRoute = Gate & {
  readonly senders: readonly SenderKind[];
  readonly pages?: readonly PageName[];
  readonly validate: (req: unknown, ctx: SenderCtx) => boolean;
  readonly idempotent?: boolean;
  readonly gesture?: "open-panel";
  readonly handler: (req: never, ctx: HandlerCtx) => Promise<Result<unknown>>;
};

/** 后台这一头的端口：给页面发消息、主动断开。 */
export interface PortHandle<Out = unknown> {
  /** 后台收到连接时的清除代数。 */
  readonly since?: ClearEpoch | undefined;
  readonly id: string;
  /** 仅卡片可用。按连接时的发送方和实时标签页地址重新核对。 */
  readonly checkCard?: (video: VideoKey) => Promise<Result<OutputLang>>;
  post(message: Out): void;
  close(): void;
}

/** 连上以后怎么处理：逐条收消息（已经过了形状核对和启用重查），页面断开时收尾。 */
export interface PortSession<In = unknown> {
  readonly onMessage: (message: In) => void | Promise<void>;
  readonly onDisconnect?: () => void;
}

export interface PortSpec<P extends PortName> {
  readonly senders: readonly SenderKind[];
  readonly pages?: readonly PageName[];
  readonly beforeEnable?: true;
  /** 连上以后逐条核对形状，不碰地址和存储。 */
  readonly validate: (message: unknown, ctx: SenderCtx) => message is PortMessage<P>;
  /** 这条消息会不会发起读取或模型请求；会的每条都重查一次启用。 */
  readonly starts: (message: PortMessage<P>) => boolean;
  readonly onConnect: (port: PortHandle<PortEvent<P>>, ctx: SenderCtx) => PortSession<PortMessage<P>>;
}

export type Ports = { readonly [P in PortName]?: PortSpec<P> };

/** 分发只看这些字段，测试可以喂造好的端口。 */
export interface AnyPortSpec {
  readonly senders: readonly SenderKind[];
  readonly pages?: readonly PageName[];
  readonly beforeEnable?: true;
  readonly validate: (message: unknown, ctx: SenderCtx) => boolean;
  readonly starts: (message: never) => boolean;
  readonly onConnect: (port: PortHandle<never>, ctx: SenderCtx) => PortSession<never>;
}

export interface RouterDeps {
  readonly ready?:(action?:string)=>Promise<boolean>;
  readonly observeImport?:(since:ClearEpoch|undefined)=>()=>void;
  readonly clearEpoch: ClearGuard["epoch"];
  readonly routes: Readonly<Record<string, AnyRoute>>;
  readonly ports: Readonly<Record<string, AnyPortSpec>>;
  readonly senders: Senders;
  /** 首次启用确认算不算数：版本和指纹都对得上才算。 */
  readonly enabled: () => Promise<boolean>;
  /** 播放页卡片的开关。 */
  readonly cardEnabled: () => Promise<boolean>;
  readonly cardPort?: {
    readonly settings: SettingsStore["loadPublic"];
    readonly uiLanguage: () => string;
    readonly currentUrl: (tabId: number) => Promise<string | null>;
  };
  /** 要用户另外授权的站现在授权了没有；撤了权，那个站上残留的内容脚本发来的请求一律不放行。 */
  readonly siteGranted?: (platform: Platform) => Promise<boolean>;
  /** 叫撤了权的站上残留的内容脚本整套撤下：后台刚醒时不知道哪些页面开着，靠它们自己发来的消息找到。 */
  readonly retireSite?: (tabId: number, platform: Platform) => Promise<void>;
  readonly contentTabs: ContentTabs;
  /** 同步发起打开侧边栏。 */
  readonly openPanel: (windowId: number) => Promise<boolean>;
  readonly log: Log;
}

export interface Router {
  /** 能当场拒绝的同步回，其余回 Promise；不会抛错，也不会拒绝。 */
  readonly dispatch: (message: unknown, sender: MessageSender | undefined) => Failure | Promise<Result<unknown>>;
  /** 端口连接：认不出发送方的当场断开；不在端口表里、发送方不放行、没确认启用的，回一条带码的通知再断开。 */
  readonly connect: (port: PortLike) => void;
  /** 启用失效（比如清除全部数据）：每个业务端口发一条通知再断开。 */
  readonly closeBusinessPorts: (code: ErrorCode) => void;
}

const CONTENT_KINDS: readonly SenderKind[] = CONTENT_SENDERS;

interface Envelope {
  readonly type: string;
  readonly req: unknown;
}

function isEnvelope(message: unknown): message is Envelope {
  return typeof message === "object" && message !== null && typeof (message as { type?: unknown }).type === "string" && "req" in message;
}

type Allowance = Pick<AnyRoute, "senders" | "pages">;

function senderAllowed(route: Allowance, ctx: SenderCtx): boolean {
  switch (ctx.kind) {
    case "panel":
    case "card":
      return route.senders.includes(ctx.kind);
    case "page":
      return route.senders.includes("page") && ctx.page !== undefined && ctx.page !== "other" && (route.pages ?? []).includes(ctx.page);
    case "content":
      return route.senders.some((kind) => CONTENT_KINDS.includes(kind));
  }
}

// 只收一个站的内容脚本时，站点要等闸门之后按地址核对。
const oneSiteOnly = (route: AnyRoute): boolean => route.senders.filter((kind) => CONTENT_KINDS.includes(kind)).length === 1;

// 浏览器在端口已经断开时发消息、断开会抛错，这时什么都不用做。
function quietly(action: () => void): void {
  try {
    action();
  } catch {
    // 页面已经走了。
  }
}

function refuse(port: PortLike, code: ErrorCode): void {
  quietly(() => port.postMessage({ type: "port.error", code } satisfies PortNotice));
  quietly(() => port.disconnect());
}

export function createRouter(deps: RouterDeps): Router {
  const { routes, ports, senders, contentTabs, log } = deps;
  /** 连上了、不是确认前放行的端口，启用失效时要断开的那些。 */
  const business = new Map<string, (code: ErrorCode) => void>();
  let portCount = 0;

  // 启用状态读不出来时按后台出错断开，不当成没确认。
  async function gate(): Promise<ErrorCode | null> {
    try {
      return (await deps.enabled()) ? null : "NOT_ENABLED";
    } catch (error) {
      log.error("端口核对启用状态失败", errorLabel(error));
      return "BACKGROUND_FAILED";
    }
  }

  async function checkCard(sender: MessageSender | undefined, ctx: SenderCtx, video: VideoKey): Promise<Result<OutputLang>> {
    const access = deps.cardPort;
    if (!access || !sender || ctx.tabId === undefined || ctx.kind !== "card") return fail("FORBIDDEN");
    // 一份不含密钥的设置同时核对启用、卡片开关和语言，避免三个读取拿到不同版本。
    const settings = await access.settings();
    if (activationStatus(settings).state !== "current") return fail("NOT_ENABLED");
    if (!settings.inPageCard) return fail("CARD_DISABLED");
    if (!sender.tab?.url) return fail("NOT_ENABLED");
    const connected = senders.cardTarget(sender);
    if (!connected || connected.video !== video) return fail("VIDEO_CHANGED");
    if (connected.optional && !(await deps.siteGranted?.(connected.platform))) return fail("NOT_ENABLED");
    // 端口的发送方只反映连接那一刻。换页、标签页消失或正在跳转时，都不能继续。
    const url = await access.currentUrl(ctx.tabId);
    if (!url) return fail("VIDEO_CHANGED");
    const current = senders.cardTarget({ frameId: ctx.frameId, tab: { id: ctx.tabId, url } });
    return current?.video === video ? ok(resolveOutputLang(settings.language, access.uiLanguage())) : fail("VIDEO_CHANGED");
  }

  function connect(port: PortLike): void {
    const ctx = senders.authenticate(port.sender as MessageSender | undefined);
    if (!ctx) {
      quietly(() => port.disconnect());
      return;
    }
    const spec = Object.hasOwn(ports, port.name) ? ports[port.name] : undefined;
    // 认得出的发送方被拒时先说原因再断开，页面才分得清是被拒还是中途断了。
    if (!spec) return refuse(port, "UNKNOWN_ROUTE");
    if (!senderAllowed(spec, ctx)) return refuse(port, "FORBIDDEN");
    openPort(port, spec, ctx);
  }

  // 发送方和端口名都认下了：先过启用闸门，过了才交给端口的处理，之后逐条核对。
  function openPort(port: PortLike, spec: AnyPortSpec, ctx: SenderCtx): void {
    const id = `port-${(portCount += 1)}`;
    const name = port.name;
    let state: "pending" | "open" | "closed" = "pending";
    let session: PortSession<never> | undefined;
    // 消息按到达的顺序处理，连上时的启用核对排在最前；核对完之前到的消息先排着。
    let queue: Promise<void> = Promise.resolve();
    const later = (step: () => Promise<void> | void): void => {
      queue = queue.then(step).catch((error: unknown) => log.error(`端口「${name}」处理失败`, errorLabel(error)));
    };
    const end = (): void => {
      const ending = session;
      if(!ending)unwatch?.();
      session = undefined;
      business.delete(id);
      if (ending?.onDisconnect) later(() => ending.onDisconnect?.());
    };
    const close = (code?: ErrorCode): void => {
      if (state === "closed") return;
      state = "closed";
      if (code) quietly(() => port.postMessage({ type: "port.error", code } satisfies PortNotice));
      quietly(() => port.disconnect());
      end();
    };
    const connectedSender = port.sender as MessageSender | undefined;
    const handle: PortHandle<unknown> = {
      id,
      since: deps.clearEpoch(),
      ...(ctx.kind === "card" ? { checkCard: (video: VideoKey) => checkCard(connectedSender, ctx, video) } : {}),
      post: (message) => {
        if(state!=="open")return;
        try {port.postMessage(jsonCopy(message));} catch {
          if(name==="backup.export")close("BACKGROUND_DROPPED");
        }
      },
      close: () => close(),
    };

    const unwatch=name==="backup.import"?deps.observeImport?.(handle.since):undefined;
    async function receive(message: unknown): Promise<void> {
      if (state !== "open" || !session) return;
      if (!spec.validate(message, ctx)) {
        handle.post({ type: "port.error", code: "INVALID_REQUEST" } satisfies PortNotice);
        return;
      }
      if (spec.beforeEnable !== true && spec.starts(message as never)) {
        const refused = await gate();
        if (refused) return close(refused);
      }
      if (state !== "open" || !session) return;
      // 不等处理做完：一批翻译在跑时，页面发来的「停下」也要马上轮到。
      void Promise.resolve(session.onMessage(message as never)).catch((error: unknown) =>
        log.error(`端口「${name}」处理失败`, errorLabel(error)),
      );
    }

    port.onMessage.addListener((message) => {
      if (state !== "closed") later(() => receive(message));
    });
    port.onDisconnect.addListener(() => {
      if (state === "closed") return;
      state = "closed";
      end();
    });
    later(async () => {
      if(deps.ready&&!await deps.ready(name))return close("BACKGROUND_FAILED");
      const refused = spec.beforeEnable === true ? null : await gate();
      if (refused) return close(refused);
      if (state !== "pending") return;
      state = "open";
      if (spec.beforeEnable !== true) business.set(id, close);
      session = spec.onConnect(handle as PortHandle<never>, ctx);
    });
  }

  function failureOf(type: string, error: unknown): Failure {
    if (isSettingsError(error)) return fail(error.code);
    if (isQuotaError(error)) return fail("STORAGE_FULL");
    log.error(`后台处理「${type}」失败`, errorLabel(error));
    return fail("BACKGROUND_FAILED");
  }

  async function finish(
    type: string,
    route: AnyRoute,
    req: unknown,
    ctx: SenderCtx,
    sender: MessageSender,
    panelOpened: Promise<boolean> | undefined,
  ): Promise<Result<unknown>> {
    try {
      if(deps.ready&&!await deps.ready(type)&&type!=="data.protection"&&type!=="data.clear")return fail("BACKGROUND_FAILED");
      const since = deps.clearEpoch();
      const revision = route.beforeEnable === true ? undefined : route.clearRevision?.();
      if (route.beforeEnable !== true && !(await deps.enabled())) return fail("NOT_ENABLED");
      // 撤了权的站上残留的内容脚本：业务请求不放行，确认后放行的那几条也不放行，并叫它撤下。确认前不按地址认站点。
      if (ctx.kind === "content" && deps.siteGranted && (route.beforeEnable !== true || (await deps.enabled()))) {
        const optional = senders.optionalSite(ctx, sender);
        if (optional && !(await deps.siteGranted(optional))) {
          if (ctx.tabId !== undefined) void deps.retireSite?.(ctx.tabId, optional).catch(() => undefined);
          return fail("NOT_ENABLED");
        }
      }
      let resolved: SenderCtx | SiteSenderCtx = ctx;
      if (ctx.kind === "content" && (route.video === "from-sender" || oneSiteOnly(route))) {
        const site = senders.resolveSite(ctx, sender);
        if (!site) return fail(oneSiteOnly(route) ? "FORBIDDEN" : "INVALID_REQUEST");
        if (!route.senders.includes(`content:${site.site}`)) return fail("FORBIDDEN");
        resolved = site;
      }
      if (ctx.kind === "card" && !(await deps.cardEnabled())) return fail("CARD_DISABLED");
      let cardVideo: VideoKey | undefined;
      if (ctx.kind === "card" && route.beforeEnable !== true) {
        // 撤权后浏览器可能不再提供顶层地址。没有地址或无法核实授权时均不读资料。
        if (!sender.tab?.url) return fail("NOT_ENABLED");
        const target = senders.cardTarget(sender);
        if (!target) return fail("VIDEO_CHANGED");
        if (target.optional && !(await deps.siteGranted?.(target.platform))) {
          if (ctx.tabId !== undefined) void deps.retireSite?.(ctx.tabId, target.platform).catch(() => undefined);
          return fail("NOT_ENABLED");
        }
        // 卡片的非空请求必须带本片编号。唯一例外是停止任务，处理处按任务所属视频核对。
        if (!isRecord(req) || (type !== "task.cancel" && Object.keys(req).length && req["video"] !== target.video)) return fail("VIDEO_CHANGED");
        cardVideo = target.video;
      }
      if (route.beforeEnable !== true && revision !== route.clearRevision?.()) return fail("LOCAL_DATA_CLEARED");
      return await route.handler(req as never, {
        sender: resolved, since, ...(cardVideo ? { cardVideo } : {}), ...(panelOpened ? { panelOpened } : {}),
      });
    } catch (error) {
      return failureOf(type, error);
    }
  }

  return {
    dispatch(message, sender) {
      const ctx = senders.authenticate(sender);
      if (!ctx || !sender) return fail("FORBIDDEN");
      if (!isEnvelope(message)) return fail("FORBIDDEN");
      // 不认识的请求单独回一个码：多半是页面比后台新，页面据此提示重新加载。
      const route = Object.hasOwn(routes, message.type) ? routes[message.type] : undefined;
      if (!route) return fail("UNKNOWN_ROUTE");
      if (!senderAllowed(route, ctx)) return fail("FORBIDDEN");
      // 认得出、放行了的内容脚本才登记它的标签页编号，只记编号。
      if (ctx.kind === "content" && ctx.tabId !== undefined) contentTabs.add(ctx.tabId);
      if (!route.validate(message.req, ctx)) return fail("INVALID_REQUEST");
      // 打开侧边栏前面不能有任何等待，否则浏览器认为用户手势已经过期。
      const panelOpened =
        route.gesture === "open-panel"
          ? ctx.windowId === undefined
            ? Promise.resolve(false)
            : deps.openPanel(ctx.windowId)
          : undefined;
      return finish(message.type, route, message.req, ctx, sender, panelOpened);
    },
    connect,
    closeBusinessPorts(code) {
      for (const close of [...business.values()]) close(code);
    },
  };
}

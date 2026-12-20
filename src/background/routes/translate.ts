// 翻译和整理共用端口。卡片有独立的字段白名单和核对流程，侧边栏照常发起或接上任务。
import type { PortSpec } from "../router.ts";
import type { TranslateService } from "../services/translate.ts";
import type { TranslateIn } from "../../shared/messages/translate.ts";
import { hasOnly, isPlainObject, isSeconds, isVideoKey } from "./validate.ts";
import { isCardTranslation, openCardTranslation, type CardTranslateDeps } from "./translate-card.ts";

export interface TranslatePortDeps {
  readonly translate: Pick<TranslateService, "start" | "stop" | "leave">;
  readonly cardTranslate?: CardTranslateDeps;
}

function isTranslateIn(message: unknown): message is TranslateIn {
  if (!isPlainObject(message)) return false;
  if (message.type === "translate.stop") return hasOnly(message, ["type"]);
  if (message.type !== "translate.start" || !isVideoKey(message.video)) return false;
  const optional = ["fromSec", "purpose", "storedOnly", "tabId"].filter((key) => Object.hasOwn(message, key));
  return (
    hasOnly(message, ["type", "video", ...optional]) &&
    (!optional.includes("fromSec") || isSeconds(message.fromSec)) &&
    (!optional.includes("purpose") || message.purpose === "tidy") &&
    (!optional.includes("storedOnly") || message.storedOnly === true) &&
    (!optional.includes("tabId") || (Number.isSafeInteger(message.tabId) && Number(message.tabId) >= 0))
  );
}

export function translatePort({ translate, cardTranslate }: TranslatePortDeps): { readonly translate: PortSpec<"translate"> } {
  return {
    translate: {
      senders: ["panel", "card"],
      validate: (message, ctx): message is TranslateIn => ctx.kind === "card" ? isCardTranslation(message) : isTranslateIn(message),
      starts: (message) => message.type === "translate.start",
      onConnect(port, ctx) {
        if (ctx.kind === "card") return openCardTranslation(port, ctx.tabId, translate, cardTranslate);
        const listener = { id: port.id, post: port.post };
        return {
          onMessage(message) {
            if (message.type === "translate.stop") return translate.stop(port.id);
            return translate.start(message.video, { origin: "user", fromSec: message.fromSec, purpose: message.purpose, storedOnly: message.storedOnly === true, tabId: message.tabId, listener });
          },
          onDisconnect: () => translate.leave(port.id),
        };
      },
    },
  };
}

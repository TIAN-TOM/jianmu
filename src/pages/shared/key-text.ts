import { KEY_HANT } from "./key-text-hant.ts";
import type { UiLang } from "./ui-lang.ts";

const zh = {
  unlock: "解锁 API 密钥",
  locked: "API 密钥已锁定",
  open: "已加密保存 · 已解锁",
  lock: "立即锁定",
  ask: "解锁并提问",
  generate: "解锁并生成概览",
  unavailable: "当前环境无法加密保存密钥，但可以仅在本次会话使用。",
  failed: "验证未完成。请重试或到设置页更换密钥。",
  unsupported: (name: string) => `未能加密保存。新建的通行密钥不支持加密，可以在密码管理器中删除「${name}」。请换用其他通行密钥提供方，或仅在本次会话使用 API 密钥。`,
  fallback: "未能加密保存。请重试，或取消勾选后仅在本次会话使用。",
  rotate: "更换通行密钥",
  change: "更换 API 密钥",
  once: "仅在本次会话使用",
  onceConfirm: "移除本机加密保存的 API 密钥？本次会话仍可使用，重启 Chrome 或重新加载简幕后需要重新填写。",
  session: "仅本次会话使用",
  legacy: "旧版保存的密钥已移除，请重新填写。",
  replace: "保存后会替换原有密钥，或解除与原服务的绑定。要继续吗？",
  notice: "请先解锁 API 密钥，再使用 AI 功能。",
  updated: "状态已变化，请重新确认。",
  more: "更多密钥操作",
};
export function keyText(lang: UiLang): typeof zh {
  if (lang === "en")
    return {
      unlock: "Unlock API key",
      locked: "API key locked",
      open: "Encrypted on this device · Unlocked",
      lock: "Lock now",
      ask: "Unlock and ask",
      generate: "Unlock and generate overview",
      unavailable: "Encrypted storage isn’t available here. You can still use your key for this session only.",
      failed: "Verification wasn’t completed. Try again, or replace the key in settings.",
      unsupported: (name: string) => `This passkey can’t encrypt your API key, so the key wasn’t saved. You can delete “${name}” from your password manager. Try another passkey provider, or use your API key for this session only.`,
      fallback: "Couldn’t save with a passkey. Try again, or untick the box and use the key for this session only.",
      rotate: "Change passkey",
      change: "Replace API key",
      once: "Use for this session only",
      onceConfirm: "Remove the API key saved on this device? You can still use it until you restart Chrome or reload Jianmu.",
      session: "This session only",
      legacy: "The key saved by an earlier version was removed. Enter your key again.",
      replace: "Saving will replace the existing key or unlink it from its previous service. Continue?",
      notice: "Unlock your API key to use AI.",
      updated: "The API key status changed. Check the key and try again.",
      more: "More key options",
    };
  if (lang === "zh-Hant") return KEY_HANT;
  return zh;
}

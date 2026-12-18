import { KEY_HANT } from "./key-text-hant.ts";
import type { UiLang } from "./ui-lang.ts";

const zh = {
  unlock: "解锁 AI 功能",
  locked: "API 密钥已锁定",
  open: "已加密保存 · 已解锁",
  lock: "立即锁定",
  ask: "解锁并提问",
  generate: "解锁并生成概览",
  unavailable: "当前环境不能安全保存密钥，仍可仅在本次会话使用。",
  failed: "验证未完成。请重试或到设置页更换密钥。",
  unsupported: (name: string) => `未能加密保存。新通行密钥不支持加密，可在密码管理器中删除「${name}」。请换用其他提供方，或仅在本次会话使用 API 密钥。`,
  fallback: "未能加密保存。请重试，或取消勾选后仅在本次会话使用。",
  rotate: "更换通行密钥",
  change: "更换 API 密钥",
  once: "仅本次使用",
  onceConfirm: "移除本机密文？退出 Chrome 后需重新填写。",
  session: "仅本次会话使用",
  legacy: "旧版保存的密钥已移除，请重新填写。",
  replace: "保存将替换原有密钥或解除原服务绑定。继续吗？",
  notice: "密钥已锁定。解锁后可使用 AI 功能。",
  updated: "状态已变化，请重新确认。",
  more: "更多密钥操作",
};
export function keyText(lang: UiLang): typeof zh {
  if (lang === "en")
    return {
      unlock: "Unlock AI features",
      locked: "API key locked",
      open: "Encrypted on this device · Unlocked",
      lock: "Lock now",
      ask: "Unlock and ask",
      generate: "Unlock and generate overview",
      unavailable: "Secure storage is unavailable here. You can still use a key for this session.",
      failed: "Couldn’t unlock. Try again or replace the key in settings.",
      unsupported: (name: string) => `This passkey cannot encrypt your API key. You can remove “${name}” from your password manager. Try another provider or use your API key for this session only.`,
      fallback: "Couldn’t save with a passkey. Retry or untick the box and save for this session only.",
      rotate: "Change passkey",
      change: "Replace API key",
      once: "Use for this session only",
      onceConfirm: "Remove the encrypted copy? You’ll need the key again after restarting Chrome.",
      session: "This session only",
      legacy: "The old unencrypted key was removed. Enter your key again.",
      replace: "Saving will replace the previous key or remove its service binding. Continue?",
      notice: "Unlock your API key to use AI features.",
      updated: "Something changed. Check before trying again.",
      more: "More key options",
    };
  if (lang === "zh-Hant") return KEY_HANT;
  return zh;
}

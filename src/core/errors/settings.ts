// 设置读写的错误码和给用户看的三段话。
import type { ErrorCopy } from "./copy.ts";

export type SettingsErrorCode = "SETTINGS_STALE" | "REMEMBER_KEY_UNPROTECTED" | "REMEMBER_KEY_UNBOUND";

const NOT_REMEMBERED = "未能在本机保存密钥，这次的修改也没有保存。";

export const SETTINGS_ERROR_TEXT: Readonly<Record<SettingsErrorCode, ErrorCopy>> = {
  SETTINGS_STALE: { cause: "其他页面已更改设置，当前表单还没有更新。", impact: "这次没有保存。", next: "请按最新设置重新修改。" },
  REMEMBER_KEY_UNPROTECTED: { cause: "未能限制本机存储的访问权限。", impact: NOT_REMEMBERED, next: "先取消勾选「使用通行密钥加密保存」再保存，这样密钥只留在这次会话里。" },
  REMEMBER_KEY_UNBOUND: { cause: "这个密钥还没有对应的 API 地址。", impact: NOT_REMEMBERED, next: "到设置页填好 API 地址，再点「保存」。" },
};

const NOT_REMEMBERED_EN = "The key couldn’t be saved on this device, and your changes weren’t saved either.";

export const SETTINGS_ERROR_TEXT_EN: Readonly<Record<SettingsErrorCode, ErrorCopy>> = {
  SETTINGS_STALE: { cause: "Settings were just changed on another page, so this form is out of date.", impact: "Nothing was saved.", next: "Make your changes again using the latest settings." },
  REMEMBER_KEY_UNPROTECTED: { cause: "Jianmu couldn't restrict access to its local storage.", impact: NOT_REMEMBERED_EN, next: "Untick “Encrypt and save with a passkey” and save again. The key will then be kept for this browser session only." },
  REMEMBER_KEY_UNBOUND: { cause: "The key has no API address to go with it.", impact: NOT_REMEMBERED_EN, next: "Fill in the API address in settings, then click “Save”." },
};

/** 运行时核对用的码表，跨消息或从异常里取出的码要先过它。 */
export const SETTINGS_ERROR_CODES: readonly SettingsErrorCode[] = Object.freeze(
  Object.keys(SETTINGS_ERROR_TEXT) as SettingsErrorCode[],
);

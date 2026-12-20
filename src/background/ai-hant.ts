// 后台自己写的模型服务说明，繁体这份。形状由 ai.ts 里简体那份定，少一条、多一条或签名不一样，类型检查就报错。
// 模块顶层只放字面量和函数。
import type { WiringText } from "./ai.ts";

export const WIRING_HANT: WiringText = {
  addressChanged: "工作開始後，API 網址或金鑰狀態發生變更。請確認設定後再試。",
  badAddress: "API 網址無效，請到設定頁檢查。",
  noPermission: (origin) => `簡幕還沒有存取 ${origin} 的權限。請打開設定頁，點選「儲存」。`,
  noKey: "請先在設定頁填寫 API 金鑰。",
  testPrompt: "回覆兩個字：可用",
};

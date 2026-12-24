// 校验设置时给用户看的提示的繁体那份，形状跟简体那份（settings-text.ts）一样。模块顶层只放字面量和函数。
import type { SettingsCheckText } from "./settings-text.ts";

export const CHECK_HANT: SettingsCheckText = {
  missingKey: "請填寫 API 金鑰。若未勾選「使用通行密鑰加密儲存」，重新啟動瀏覽器或重新載入簡幕後需要再次輸入。",
  missingModel: "請填寫模型名稱，或點選「儲存並取得模型清單」後從清單中選擇。",
};

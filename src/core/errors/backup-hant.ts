// 备份导入的错误码给用户看的三段话，繁体这份。码由简体那份（backup.ts）定，少一条、多一条，类型检查就报错。
import type { BackupErrorCode } from "./backup.ts";
import type { ErrorCopy } from "./copy.ts";

const UNTOUCHED = "未匯入任何內容，本機原有的資料不受影響。";

export const BACKUP_ERROR_TEXT_HANT: Readonly<Record<BackupErrorCode, ErrorCopy>> = {
  BACKUP_UNRECOGNIZED: { cause: "這不是簡幕的備份檔案。", impact: UNTOUCHED, next: "請選擇在設定頁點選「匯出備份」時儲存的檔案。" },
  BACKUP_TOO_NEW: { cause: "這份備份來自較新版本的簡幕。", impact: UNTOUCHED, next: "先把簡幕更新到最新版，再匯入。" },
  BACKUP_DAMAGED: { cause: "備份中的部分資料格式不正確。", impact: "未匯入任何內容，本機原有的資料不受影響。", next: "換一份完整的備份再試。" },
};

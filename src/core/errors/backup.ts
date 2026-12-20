// 备份导入的错误码：认不出的文件、更新的版本写的备份、整份结构坏了。逐条的坏记录不报错，跳过并计数。
import type { ErrorCopy } from "./copy.ts";

export type BackupErrorCode = "BACKUP_UNRECOGNIZED" | "BACKUP_TOO_NEW" | "BACKUP_DAMAGED";

const UNTOUCHED = "未导入任何内容，本机原有的数据不受影响。";

export const BACKUP_ERROR_TEXT: Readonly<Record<BackupErrorCode, ErrorCopy>> = {
  BACKUP_UNRECOGNIZED: { cause: "这不是简幕的备份文件。", impact: UNTOUCHED, next: "请使用在设置页点击「导出备份」时保存的文件。" },
  BACKUP_TOO_NEW: { cause: "这份备份来自更高版本的简幕。", impact: UNTOUCHED, next: "请先将简幕更新到最新版本，再恢复备份。" },
  BACKUP_DAMAGED: { cause: "备份中的部分数据格式不正确。", impact: "未导入任何内容，本机原有的数据不受影响。", next: "换一份完整的备份再试。" },
};

const UNTOUCHED_EN = "Nothing was restored, and the data already on this computer hasn't changed.";

export const BACKUP_ERROR_TEXT_EN: Readonly<Record<BackupErrorCode, ErrorCopy>> = {
  BACKUP_UNRECOGNIZED: { cause: "This isn't a Jianmu backup file.", impact: UNTOUCHED_EN, next: "Choose a file saved with “Export backup” in settings and try again." },
  BACKUP_TOO_NEW: { cause: "This backup comes from a newer version of Jianmu.", impact: UNTOUCHED_EN, next: "Update Jianmu to the latest version, then restore the backup." },
  BACKUP_DAMAGED: { cause: "Part of the backup file isn't in the right format.", impact: "None of it was restored, and the data already on this computer hasn't changed.", next: "Try again with a complete backup." },
};

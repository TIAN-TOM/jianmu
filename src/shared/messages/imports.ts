// 导入和移除字幕文件。卡片先在本机预览，后台重新解析、核对版本后写入。
import type { VideoKey } from "../../core/video-ref.ts";
import type { EmptyRequest } from "./core.ts";

/** 卡片看到的这份字幕。旧版导入没有 importId，按文件名、含时间的字幕指纹核对。 */
export interface ImportVersion {
  readonly fileName: string;
  readonly fingerprint: string;
  readonly importId?: string;
}

export interface ImportAddRequest {
  readonly video: VideoKey;
  /** 侧边栏不传。卡片必须指定要替换的版本，没有旧文件时传 null。 */
  readonly expect?: ImportVersion | null;
  readonly fileName: string;
  /** 文件内容。大小由后台解析时核对，侧边栏读文件前也先拦一道。 */
  readonly text: string;
}

export interface ImportRemoveRequest {
  readonly video: VideoKey;
  readonly expect?: ImportVersion;
}

/** 存进去的文件名和读出的字幕条数。 */
export interface ImportReceipt {
  readonly fileName: string;
  readonly entries: number;
}

export interface ImportsApi {
  "imports.add": { req: ImportAddRequest; res: ImportReceipt };
  "imports.remove": { req: ImportRemoveRequest; res: EmptyRequest };
}

// 翻译和整理共用端口。卡片每轮单独连接，只能处理本机已有的当前字幕。
import type { ErrorCode } from "../../core/errors.ts";
import type { TextTarget, TranscriptRef } from "../../core/notes/records.ts";
import type { TaskView } from "../../core/tasks.ts";
import type { VideoKey } from "../../core/video-ref.ts";

/** 这一轮做什么：不写是翻译，tidy 是整理字幕。 */
export type TextPurpose = "tidy";

export type TranslateIn =
  /** 翻译这个视频现在的字幕。fromSec：从这一秒往后的先译，前面的随后补齐。 */
  /** storedOnly：只交回本机已经存着的，不请求模型（打开视频时取之前整理好的结果）。 */
  /** tabId：视频所在的标签页，它换了视频或关掉时停下。 */
  | {
      readonly type: "translate.start";
      readonly video: VideoKey;
      readonly fromSec?: number;
      readonly purpose?: TextPurpose;
      readonly storedOnly?: true;
      /** 只有侧边栏能带。卡片一律按发送方取。 */
      readonly tabId?: number;
      /** 以下只给卡片：读取和确认都要带正在看的字幕指纹，确认还要带目标与待处理段数。 */
      readonly fingerprint?: string;
      readonly target?: TextTarget;
      readonly pending?: number;
      /** 仅主动请求可带本页仍保留的分段编号，不能附正文或补发这些段落。 */
      readonly retained?: readonly string[];
    }
  /** 停掉这个页面发起或接上的翻译。 */
  | { readonly type: "translate.stop" };

export interface TranslateFailure {
  readonly code: ErrorCode;
  readonly detail?: string;
  /** 模型服务报错时自己说的话，只给页面显示，不存。 */
  readonly said?: string;
}

export type TranslateOut =
  /** 登记好了：接上了别的页面在跑的同一份翻译时 joined 为真。pending 是这次还要请求模型的段数。 */
  | {
      readonly type: "translate.started";
      readonly task: TaskView;
      readonly joined: boolean;
      /** 卡片上的停止只交给本标签页发起的任务，原端口断开后允许同一标签页重新接手。 */
      readonly canStop?: boolean;
      readonly transcript: TranscriptRef;
      readonly target: TextTarget;
      readonly pending: number;
    }
  /**
   * 一批译文，键是分段编号。fingerprint 是译的那一版字幕，页面显示的不是这一版就不用它。
   * stored：本机已经存着的，不是这次请求模型得来的。saveFailed：付过费，但没能存下。
   */
  | {
      readonly type: "translate.segments";
      readonly taskId?: string;
      readonly fingerprint: string;
      readonly translated: Readonly<Record<string, string>>;
      readonly stored?: true;
      readonly saveFailed?: true;
    }
  /** 这一轮翻译结束。没有要请求模型的段时不登记任务，也没有任务号。 */
  | {
      readonly type: "translate.done";
      readonly taskId?: string;
      readonly state: "completed" | "failed" | "canceled";
      readonly totalBatches: number;
      readonly failedBatches: number;
      /** 卡片读完本机结果后，在这里拿到确认所需的目标、指纹和最多还要处理的段数。 */
      readonly target?: TextTarget;
      readonly fingerprint?: string;
      readonly pending?: number;
      /** 全部失败时的原因。 */
      readonly failure?: TranslateFailure;
      readonly saveFailed?: true;
    }
  /** 没能开始：取不到字幕、同一个视频已有不一样的翻译在跑（带着那个任务）、配置不对这些。 */
  | { readonly type: "translate.refused"; readonly failure: TranslateFailure; readonly task?: TaskView };

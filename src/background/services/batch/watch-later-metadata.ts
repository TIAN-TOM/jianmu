// 速览只利用这次获取官方总结本就读到的两份材料。没有第二次平台请求，也不拿页面上的昵称当身份。
import { triageRef, type TriageItem } from "../../../core/triage/state.ts";
import type { ChannelRef } from "../../../core/video-ref.ts";
import { trimmedOrEmpty } from "../../../shared/guards.ts";
import type { TriageDisplay } from "../../../shared/messages/batch.ts";
import type { TranscriptView } from "../../../shared/messages/transcript.ts";

const positiveId = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d*$/.test(value);

export function differentCreator(first?: ChannelRef, second?: ChannelRef): boolean {
  if (!first || !second) return false;
  return first.platform !== second.platform || first.channelId !== second.channelId;
}

/** 缓存读取已按视频键及当前 CID 过滤。列表用整片标题，播放页多 P 时用分集标题，不能混补。 */
export function displayFromCache(item: TriageItem, listAt: number, view: TranscriptView): TriageDisplay | null {
  const ref = triageRef(item.videoKey);
  if (!ref || item.channel?.platform !== ref.platform || item.available !== true || item.paidChecked !== true || item.pageCount !== 1 || !positiveId(item.mediaVersion)) return null;
  if (view.fromCache !== true || view.subtitleMismatch || view.refreshMismatched || view.transcript.ref.kind === "imported") return null;
  if (view.video !== item.videoKey || view.transcript.ref.video !== item.videoKey) return null;
  const { info } = view;
  const channelId = item.channel?.channelId;
  if (!positiveId(channelId) || !info.channel || differentCreator(item.channel, info.channel)) return null;
  if (info.segments?.length !== 1 || info.segments[0]?.index !== 1 || info.segments[0].durationSec !== info.durationSec) return null;
  if (!Number.isFinite(info.durationSec) || info.durationSec <= 0 || item.duration !== info.durationSec) return null;
  const title = !trimmedOrEmpty(item.title) && trimmedOrEmpty(info.title);
  const ownerName = !trimmedOrEmpty(item.ownerName) && trimmedOrEmpty(info.author);
  if (!title && !ownerName) return null;
  return { listAt, mediaVersion: item.mediaVersion, channelId, ...(title ? { title } : {}), ...(ownerName ? { ownerName } : {}) };
}

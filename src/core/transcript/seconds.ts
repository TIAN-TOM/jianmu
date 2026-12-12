// 把外来的时间值换成秒数，再按播放器的习惯显示时间点或时长。

/** 认得出的非负秒数；空值、认不出的和负数都是 null。空值换成数字会变 0，跳到片头比没有落点更糟。 */
export function secondsOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/** 界面和给读者的文字从一小时起显示时分秒。字幕与模型交换时仍用 formatTimestamp 的累计分钟。 */
export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.floor(secondsOrNull(seconds) ?? 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

// 单次回复和写结论时仍有原来的条数上限。本机目录另算，多块合并后给导航和导出留足空间。
export const REQUEST_LIMITS = { chapters: 100, keyQuotes: 50 } as const;
export const OVERVIEW_LIMITS = { chapters: 500, keyQuotes: 250 } as const;

export interface EntryCounts {
  readonly chapters: number;
  readonly keyQuotes: number;
}

/** 已按时间排好，超过上限时按顺序等距选取，让片头、片尾都能进入结论。 */
export function acrossTimeline<T>(entries: readonly T[], limit: number): readonly T[] {
  if (entries.length <= limit) return entries;
  if (limit < 2) return limit === 1 ? entries.slice(0, 1) : [];
  const last = entries.length - 1;
  return Array.from({ length: limit }, (_, index) => entries[Math.round(index * last / (limit - 1))]!);
}

export function exceedsLimits(value: unknown, limits: EntryCounts): boolean {
  if (!value || typeof value !== "object") return false;
  const { chapters, keyQuotes } = value as { readonly chapters?: unknown; readonly keyQuotes?: unknown };
  return (Array.isArray(chapters) && chapters.length > limits.chapters)
    || (Array.isArray(keyQuotes) && keyQuotes.length > limits.keyQuotes);
}

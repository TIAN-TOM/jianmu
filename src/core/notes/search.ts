import { textMatcher } from "../highlight.ts";
import { formatDuration } from "../transcript/seconds.ts";
import { formatTimestamp } from "../transcript/segment.ts";
import type { NoteRecord } from "./records.ts";

export function noteMatcher(query: string): (note: NoteRecord) => boolean {
  if (!query) return () => true;
  const matches = textMatcher(query);
  const checkTime = query.includes(":");
  return (note) => {
    if (checkTime && (formatDuration(note.atSec).includes(query) || formatTimestamp(note.atSec).includes(query))) return true;
    return [note.text, note.quote, note.snapshot.title, note.snapshot.author].some(matches);
  };
}

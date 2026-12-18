import { hasMatch, splitMatches } from "../highlight.ts";
import { formatDuration } from "../transcript/seconds.ts";
import { formatTimestamp } from "../transcript/segment.ts";
import type { NoteRecord } from "./records.ts";

export function matches(note: NoteRecord, needle: string): boolean {
  if (!needle) return true;
  if (needle.includes(":") && [formatDuration(note.atSec), formatTimestamp(note.atSec)].some((time) => time.includes(needle))) return true;
  return [note.text, note.quote ?? "", note.snapshot.title, note.snapshot.author].some((field) => hasMatch(splitMatches(field, needle)));
}

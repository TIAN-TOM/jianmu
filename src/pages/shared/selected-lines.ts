/** 跨段时只取落在选区里的字幕，不夹带相邻的时间按钮。 */
export function selectedLines(
  selection: Selection, range: Range, first: Element, last: Element, sourceOf: (node: Element) => string,
  rowSelector: string, textSelector: string,
) {
  if (first === last && first.contains(range.startContainer) && last.contains(range.endContainer)) return { text: selection.toString(), source: sourceOf(first), start: first };
  const lines: string[] = [];
  const sources = new Set<string>();
  let start: Element | undefined;
  const end = last.closest(rowSelector);
  for (let cue = first.closest(rowSelector); cue; cue = cue.nextElementSibling) {
    for (const line of cue.querySelectorAll(textSelector)) {
      if (!range.intersectsNode(line)) continue;
      const part = document.createRange();
      part.selectNodeContents(line);
      if (line === first && line.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
      if (line === last && line.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
      const text = part.toString().trim();
      if (!text) continue;
      start ??= line;
      lines.push(text);
      sources.add(sourceOf(line));
    }
    if (cue === end) break;
  }
  return { text: lines.join("\n"), source: [...sources].join(" / "), start };
}

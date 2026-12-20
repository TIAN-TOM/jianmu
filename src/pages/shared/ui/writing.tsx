// 同一组笔画依次组成播放键、羽毛笔和字幕。读屏只读实际的任务进度，动画本身不代表完成度。
export function Writing({ text, active = true }: { readonly text: string; readonly active?: boolean }) {
  if (!active) return <span>{text}</span>;
  return (
    <span class="writing">
      <svg class="writing-sign" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
        <path class="writing-nib" d="M4 18 C4 14 4 10 4 6 C4 5 4.7 4.5 5.6 5 C8.4 6.8 11.6 9 14 10.9 C15 11.6 15 12.4 14 13.1 C11.4 15 8.5 17 5.6 19 C4.7 19.5 4 19 4 18 Z" />
        <path class="writing-stem" d="M14.5 5 L21 5" />
        <path class="writing-line" d="M14.5 19 L19 19" />
        <path class="writing-tip" d="M19.5 12 L21 12" />
      </svg>
      <span class="writing-text">{text}</span>
    </span>
  );
}

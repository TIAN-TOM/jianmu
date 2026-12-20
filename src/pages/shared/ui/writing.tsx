// 同一组笔画依次组成播放键、羽毛笔和字幕。读屏只读实际的任务进度，动画本身不代表完成度。
export function Writing({ text, active = true }: { readonly text: string; readonly active?: boolean }) {
  if (!active) return <span>{text}</span>;
  return (
    <span class="writing">
      <svg class="writing-sign" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
        <path class="writing-nib" d="M6.5 16 C5.9 13.6 7.2 10 9.8 7.5 C12.5 4.7 16.4 3.1 21 3 C20.8 6 19.8 9.2 17 12 C16 13.1 14.9 14 13.7 14.6 C12.5 15.2 11.2 15.7 9.7 15.9 C8.6 16.1 7.5 16.1 6.5 16 Z" />
        <path class="writing-stem" d="M2.75 20.5 L14 9" />
        <path class="writing-line" d="M3.8 20.8 L4.2 20.8" />
        <path class="writing-tip" d="M3.8 20.8 L18.8 20.8" />
      </svg>
      <span class="writing-text">{text}</span>
    </span>
  );
}

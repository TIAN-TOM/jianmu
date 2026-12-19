// 侧边栏和播放页共用。列表里只保留一个入口，展开才出现五颗可选的星。
import { useEffect, useId, useMemo, useRef, useState } from "preact/hooks";
import { verdictLabelOf } from "../../../core/ai/verdict.ts";
import { classifyVideo, isRatingChannel, recommendation } from "../../../core/ratings.ts";
import type { VideoKey } from "../../../core/video-ref.ts";
import type { PageApi } from "../api.ts";
import { createRatingState } from "../ratings.ts";
import { ratingsText } from "../ratings-text.ts";
import { STAR_PATH } from "./icons.ts";

function Star({ filled }: { readonly filled: boolean }) {
  return (
    <svg class="rating-star" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={STAR_PATH} stroke="currentColor" stroke-width={1.4} stroke-linejoin="round" fill={filled ? "currentColor" : "none"} />
    </svg>
  );
}

export function PersonalRating({ api, video, tabId, channel, title, original }: {
  readonly api: PageApi;
  readonly video: VideoKey;
  readonly tabId?: number;
  readonly channel?: string | null | undefined;
  readonly title: string;
  readonly original: unknown;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const t = ratingsText();
  const kind = classifyVideo(title);
  const channelId = isRatingChannel(channel) ? channel : null;
  const model = useMemo(() => createRatingState(api, { video, kind, ...(channelId ? { channelId } : {}), ...(tabId === undefined ? {} : { tabId }) }), [api, video, kind, channelId, tabId]);
  useEffect(() => model.start(), [model]);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(0);
  const view = model.view.value;
  const busy = model.busy.value;
  const failure = model.failure.value;
  const stars = view?.stars;
  const raw = verdictLabelOf(original);
  const adjusted = view ? recommendation(raw, view) : null;
  const score = adjusted !== null && adjusted !== raw ? t.recommended(adjusted.toFixed(1)) : "";
  const factors = [view?.channelMatch ? t.channel : "", kind && view?.kindMatch ? t.kinds[kind] : ""].filter(Boolean).join(t.and);
  const label = stars ? t.rated(stars) : t.rate;
  const onKeyDown = (event: KeyboardEvent) => {
    setHover(0);
    if (!open || event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        class="rating-trigger"
        aria-label={score ? `${score} · ${label}` : label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onKeyDown={onKeyDown}
        onClick={() => {
          if (!open && failure === "read") void model.refresh();
          setOpen(!open);
          setHover(0);
        }}
      >
        {score ? <span class="rating-score">{score}</span> : null}
        <Star filled={Boolean(stars)} />
        <span>{stars ?? t.rate}</span>
      </button>
      {open ? (
        <div class="rating-sheet" id={id} onKeyDown={onKeyDown}>
          {score && typeof raw === "number" ? (
            <p class="rating-explain">{score} · {t.original(raw)}<br />{t.match(factors)}</p>
          ) : null}
          <p id={`${id}-notice`}>{t.notice}</p>
          {view ? (
            <div class="rating-controls">
              <span class="rating-mine">{t.mine}</span>
              <div role="radiogroup" aria-label={t.mine} aria-describedby={`${id}-notice`} class="rating-choice" onMouseLeave={() => setHover(0)}>
                {([1, 2, 3, 4, 5] as const).map((value) => (
                  <label class="rating-option" key={value} onMouseEnter={() => setHover(value)}>
                    <input
                      type="radio"
                      name={id}
                      value={value}
                      checked={stars === value}
                      aria-label={t.stars(value)}
                      aria-disabled={busy}
                      onClick={(event) => {
                        if (busy || !event.isTrusted) return event.preventDefault();
                        void model.rate(value);
                      }}
                    />
                    <Star filled={value <= (hover || stars || 0)} />
                  </label>
                ))}
              </div>
              {stars ? (
                <button type="button" class="button" data-variant="text" disabled={busy} onClick={(event) => {
                  if (!event.isTrusted) return;
                  trigger.current?.focus();
                  void model.rate(null);
                }}>{t.undo}</button>
              ) : null}
            </div>
          ) : null}
          <span role="status" class={failure ? "rating-error" : "sr-only"}>
            {failure === "write" ? t.notSaved : failure === "read" ? t.failed : !view ? t.loading : stars ? t.rated(stars) : ""}
          </span>
          {failure === "read" ? <button type="button" class="button" data-variant="text" onClick={() => void model.refresh()}>{t.retry}</button> : null}
          {kind && !score ? <span class="rating-kind">{t.type(t.kinds[kind])}</span> : null}
        </div>
      ) : null}
    </>
  );
}

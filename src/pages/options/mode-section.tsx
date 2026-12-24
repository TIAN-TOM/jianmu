// 设置页「速读和精读」一节：说明打开视频时怎么定模式，写明记住了几个 UP 主或频道，能全部清掉。清掉以后同一频道的视频回到按时长定。
// 一个都没记时不摆清除按钮；数没问到时照旧摆着。
import { useEffect, useId, useRef, useState } from "preact/hooks";
import type { Result } from "../../core/errors.ts";
import type { RatingSummary } from "../../core/ratings.ts";
import { Button } from "../shared/ui/button.tsx";
import type { PageApi } from "../shared/api.ts";
import { ratingsText } from "../shared/ratings-text.ts";
import { Confirmable, HintDetails, StatusLine } from "./controls.tsx";
import type { Status } from "./state.ts";
import { optionsText } from "./text.ts";

type ModeApi = Pick<PageApi, "send" | "on">;

function RatingImpact({ summary }: { readonly summary: RatingSummary }) {
  const { kinds } = ratingsText();
  const t = optionsText().preferences;
  return (
    <div class="rating-impact">
      <p class="hint">{summary.types.length ? t.explain : t.unknown} {summary.channels ? t.channels(summary.channels) : ""}</p>
      {summary.types.length ? (
        <ul aria-label={t.title}>
          {summary.types.map(({ kind, count, adjustment }) => {
            const sign = adjustment > 0 ? "+" : adjustment < 0 ? "−" : "";
            const magnitude = Math.abs(adjustment);
            return (
              <li key={kind}>
                <div><span>{kinds[kind]}</span><span>{t.videos(count)}</span></div>
                <i aria-hidden="true" data-negative={adjustment < 0 ? "" : undefined} style={`--weight:${Math.min(50, magnitude * 100)}%`} />
                <span role="img" aria-label={t.adjustment(adjustment)}>{sign}{magnitude.toFixed(1)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function MyRatings({ api, asking, onOpenChange }: { readonly api: ModeApi; readonly asking: boolean; readonly onOpenChange: (open: boolean) => void }) {
  const t = ratingsText();
  const prefs = optionsText().preferences;
  const [count, setCount] = useState<number | null>(null);
  const [summary, setSummary] = useState<RatingSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cleared, setCleared] = useState<boolean | null>(null);
  const ticket = useRef(0);
  const details = useRef<HTMLDetailsElement>(null);
  // 收起只问总数。展开、关闭、跨窗口改分或清空后，忽略上轮还没返回的结果。
  const refresh = () => {
    const asked = ++ticket.current;
    setFailed(false);
    setSummary(null);
    const request: Promise<Result<RatingSummary | Pick<RatingSummary, "count">>> = details.current?.open ? api.send("ratings.summary", {}) : api.send("ratings.count", {});
    void request.then((reply) => {
      if (ticket.current !== asked) return;
      if (!reply.ok) {
        setCount(null);
        setFailed(true);
        return;
      }
      setCount(reply.value.count);
      if (reply.value.count > 0) setCleared(null);
      if ("types" in reply.value && details.current?.open) setSummary(reply.value);
    });
  };
  useEffect(() => {
    const off = api.on("ratings.changed", refresh);
    refresh();
    return () => {
      ++ticket.current;
      off();
    };
  }, [api]);
  const clear = async () => {
    if (busy) return;
    setBusy(true);
    const reply = await api.send("ratings.clear", {});
    setBusy(false);
    setCleared(reply.ok);
    if (reply.ok) {
      setCount(0);
      setSummary(null);
      refresh();
    }
  };
  const status: Status | null = cleared === null || (failed && cleared)
    ? null
    : cleared ? { text: t.cleared, tone: "ok" } : { text: t.clearFailed, tone: "error" };
  const canClear = count === null ? failed && !cleared : count > 0;
  return (
    <div id="personal-ratings">
      <h3>{prefs.heading}</h3>
      <p class="hint">{count !== null && (count > 0 || cleared) ? t.count(count) + " " : ""}{count === 0 ? prefs.empty : prefs.notice}</p>
      {count ? (
        <details ref={details} onToggle={refresh}>
          <summary>{prefs.title}</summary>
          {summary ? <RatingImpact summary={summary} /> : !failed ? <p class="hint" role="status">{t.loading}</p> : null}
        </details>
      ) : null}
      {failed ? <p role="alert">{cleared ? prefs.verifyFailed : t.failed} <Button variant="text" onClick={refresh}>{t.retry}</Button></p> : null}
      {canClear ? <Confirmable danger open={asking} onOpenChange={onOpenChange} disabled={busy} label={t.clear} question={t.question} confirmLabel={t.confirm} onConfirm={() => void clear()} /> : null}
      <StatusLine status={status} inline />
    </div>
  );
}

export function ModeSection({ api }: { readonly api: ModeApi }) {
  const t = optionsText().modes;
  const [asking, setAsking] = useState<"modes" | "ratings" | null>(null);
  const id = useId();
  const [status, setStatus] = useState<Status | null>(null);
  const [count, setCount] = useState<number | null>(null);
  // 设置页常开着放在一边：回到这一页时重新数一次，在侧边栏刚记住或「不记」的频道也算进来。
  useEffect(() => {
    let alive = true;
    const refresh = (): void => {
      void api.send("channels.count", {}).then((reply) => {
        if (alive && reply.ok) setCount(reply.value.count);
      });
    };
    const onVisible = (): void => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const clear = async (): Promise<void> => {
    const reply = await api.send("channels.clear", {});
    setStatus(reply.ok ? { text: t.cleared, tone: "ok" } : { text: t.clearFailed, tone: "error" });
    if (reply.ok) setCount(0);
  };
  return (
    <section class="card" id="modes" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      <p class="hint">{t.hint}<HintDetails label={t.more} text={t.details} /></p>
      {count ? <p class="field-hint">{t.count(count)}</p> : null}
      {count !== 0 ? <Confirmable open={asking === "modes"} onOpenChange={(open) => setAsking(open ? "modes" : null)} label={t.clear} question={t.clearQuestion} confirmLabel={t.clearConfirm} onConfirm={() => void clear()} /> : null}
      <StatusLine status={status} inline />
      <MyRatings api={api} asking={asking === "ratings"} onOpenChange={(open) => setAsking(open ? "ratings" : null)} />
    </section>
  );
}

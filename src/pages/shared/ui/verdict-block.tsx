// 卡片、侧边栏和列表先给结论和能带走的要点，再说明回看原片的价值。
import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import { Badge } from "./button.tsx";
import { coverageNotice, verdictLabelOf, verdictName, type VerdictRating } from "../../../core/ai/verdict.ts";
import type { LearningAnalysis } from "../../../core/notes/records.ts";
import { CRITERIA, watchCriteria, type WatchCriteria } from "../../../core/ai/watch-criteria.ts";
import { Icon, VerdictStars } from "./icon.tsx";
import { sharedText } from "../text.ts";
import { uiLang } from "../ui-lang.ts";
import { bandOf, basisText, type BasisSource } from "./verdict.ts";

export interface VerdictBlockProps {
  /** 结论可能来自旧记录，展示时再认出它的星数。 */
  readonly label: unknown;
  readonly text: string;
  readonly card?: boolean;
  readonly takeaway?: string;
  readonly reason?: string;
  /** 评分依据下可以核对的材料，例如速览页的官方总结。 */
  readonly evidence?: ComponentChildren;
  readonly criteria?: unknown;
  readonly basis?: BasisSource | null;
  /** 换过字幕：这份结论基于旧字幕。 */
  readonly staleTranscript?: boolean;
  /** 概览有失败的块，结论只基于部分内容。 */
  readonly incomplete?: boolean;
  /** 右上角的菜单，由页面放进来。 */
  readonly menu?: ComponentChildren;
  readonly personal?: ComponentChildren;
  /** 这一屏上看着它写出来的（先是「正在写结论」）：进来时有「有结果了」那一下。打开页面时已经有的不算。 */
  readonly fresh?: boolean;
}

function RatingBasis({ criteria }: { readonly criteria: WatchCriteria }) {
  const t = sharedText().verdict;
  return (
    <>
      <dl class="watch-criteria">
        {CRITERIA.map((key) => {
          const level = criteria[key];
          if (!level) return null;
          const terms = t.criteria[key];
          return (
            <>
              <dt>{terms[0]}</dt>
              <dd>
                <span class="criterion-meter" aria-hidden="true">
                  {[1, 2, 3].map((step) => <i key={step} data-filled={step <= level ? "true" : undefined} />)}
                </span>
                <span>{terms[level]}</span>
              </dd>
            </>
          );
        })}
      </dl>
      {criteria.evidence ? <p class="criteria-note">{t.evidenceNote}</p> : null}
    </>
  );
}

/** 进度更新不重新扫描长目录。只在取材有缺口、取样或需要核对数值时提示。 */
export function CoverageLine({ analysis }: { readonly analysis: LearningAnalysis }) {
  const lang = uiLang.value;
  const text = useMemo(() => coverageNotice(analysis, lang), [analysis, lang]);
  return text ? <p class="verdict-basis coverage-note">{text}</p> : null;
}

/** 不在结论块里的结果（章节、问答）基于旧字幕时，单独标一行。 */
export function StaleTranscriptLine() {
  return (
    <p class="verdict-basis">
      <Badge tone="line">{sharedText().verdict.stale}</Badge>
    </p>
  );
}

/** 星级和短词只有一个读屏名称；信息不足直接读出短词。 */
export function VerdictLabel({ rating, class: className = "verdict-label", compact = false, explain = false }: { readonly rating: VerdictRating; readonly class?: string; readonly compact?: boolean; readonly explain?: boolean }) {
  const name = verdictName(rating, uiLang.value);
  if (compact) {
    if (typeof rating !== "number") return <span class="sr-only">{name}</span>;
    const label = sharedText().verdict.stars(rating, name);
    return <span class={className} role="img" aria-label={label} title={label}>★{rating}</span>;
  }
  if (typeof rating !== "number") return <span class={className}><span class="verdict-name">{name}</span></span>;
  return (
    <span class={className} role="img" aria-label={sharedText().verdict.stars(rating, name)}>
      {explain ? (
        <span class="verdict-score" aria-hidden="true">
          {sharedText().verdict.rewatch}
          <VerdictStars stars={rating} />
        </span>
      ) : <VerdictStars stars={rating} />}
      <span class="verdict-name" aria-hidden="true">{name}</span>
    </span>
  );
}

export function VerdictBlock({ label, text, card, takeaway, reason, criteria, basis, staleTranscript = false, incomplete = false, menu, personal, fresh = false, evidence }: VerdictBlockProps) {
  const t = sharedText().verdict;
  const lang = uiLang.value;
  const rating = verdictLabelOf(label);
  const extra = takeaway && takeaway !== text ? takeaway : "";
  const why = reason && reason !== text && reason !== extra ? reason : "";
  const breakdown = typeof rating === "number" ? watchCriteria(criteria) : null;
  const stars = rating ? <VerdictLabel rating={rating} explain /> : null;
  return (
    <section class="verdict" aria-label={t.label} data-band={bandOf(rating)} data-fresh={fresh ? "true" : undefined}>
      <p class={card ? "card-summary" : "verdict-text"}>{text}</p>
      {extra ? <p class="verdict-value">{extra}</p> : null}
      {basis || staleTranscript || incomplete ? (
        <p class="verdict-basis">
          {basis ? <span>{basisText(basis, lang)}</span> : null}
          {incomplete ? <Badge tone="warn">{t.incomplete}</Badge> : null}
          {staleTranscript ? <Badge tone="line">{t.stale}</Badge> : null}
        </p>
      ) : null}
      {stars || why || breakdown || evidence || menu || personal ? (
        <div class="verdict-head">
          {why || breakdown || evidence ? (
            <details class="verdict-why">
              <summary title={stars ? t.why : undefined}>
                {stars}
                <span class={stars ? "sr-only" : undefined}>{t.why}</span>
                <Icon name="chevron" />
              </summary>
              {why ? <p>{why}</p> : null}
              {breakdown ? <RatingBasis criteria={breakdown} /> : null}
              {evidence}
            </details>
          ) : stars}
          {menu ? <span class="verdict-menu">{menu}</span> : null}
          {personal}
        </div>
      ) : null}
    </section>
  );
}

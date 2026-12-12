// 卡片展开和收起共用当前章节。只问本标签页的播放器，有章节且在前台时才问。
// 收起时还可以临时说一句话（浏览器没让卡片打开侧边栏时说怎么办），只在看得见时计时。
import { verdictLabelOf, type VerdictRating } from "../../core/ai/verdict.ts";
import type { LearningAnalysis } from "../../core/notes/records.ts";
import { chapterAt, type ChapterStart } from "../shared/ui/chapters.ts";
import { CARD_ZH } from "./text-zh.ts";
import type { CardTimers } from "./timers.ts";

/** 只在换章时更新界面，不让整张卡片跟着播放时间重绘。 */
export const GLANCE_POLL_MS = 500;
/** 内容脚本不再回应时放弃这一轮，下一次轮询仍能跟上。 */
const POSITION_TIMEOUT_MS = 2_000;
/** 收起那一行上的一句话留多久。 */
export const HEAD_NOTE_MS = 6_000;
/** 中文的那一句；说什么由卡片模型按界面语言从文案表取。 */
export const PANEL_REFUSED_NOTE = CARD_ZH.panelRefusedNote;

const trimmed = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** 没有当前章时直接显示内容摘要。评分无效的结论仍有摘要。 */
export function conclusionOf(view: { readonly analysis: LearningAnalysis | null; readonly verdictPending: boolean | string }): { readonly label: VerdictRating | ""; readonly text: string } | null {
  const verdict = view.verdictPending ? undefined : view.analysis?.verdict;
  const summary = trimmed(verdict?.summary);
  if (!summary) return null;
  return { label: verdictLabelOf(verdict?.verdict), text: summary };
}

export interface GlanceState {
  /** 播放到的那一章在按开始时间排好的章节里的序号；不知道时是 null。 */
  readonly chapterNow: number | null;
  /** 临时说的一句话，没有时是空串。 */
  readonly headNote: string;
}

export interface GlanceDeps {
  readonly timers: Pick<CardTimers, "every" | "after" | "timeout">;
  /** 卡片所在的标签页在不在前台；不给时当一直在前台。 */
  readonly visible: () => boolean;
  /** 本页的播放器播到第几秒；问不到时是 null。不给就不写当前章节。 */
  readonly position: (() => Promise<number | null>) | null;
  /** 卡片已启用且可见。 */
  readonly wanted: () => boolean;
  /** 按开始时间排好的章节。 */
  readonly chapters: () => readonly ChapterStart[];
  readonly state: () => GlanceState;
  readonly set: (next: Partial<GlanceState>) => void;
}

export function createGlance({ timers, visible, position, wanted, chapters, state, set }: GlanceDeps) {
  let stopPolling: (() => void) | null = null;
  let generation = 0;
  let reading = false;
  let last: readonly ChapterStart[] | null = null;
  let cancelNote: (() => void) | null = null;
  // 说话时、或者到点时标签页不在前台：回到前台再从头数。
  let noteWaitsForSight = false;

  async function read(): Promise<void> {
    if (!position || !visible() || reading) return;
    reading = true;
    const asked = generation;
    let at: number | null = null;
    try {
      const reply = await timers.timeout(position(), POSITION_TIMEOUT_MS);
      if (reply !== "timeout") at = reply;
    } catch {
      // 标签页切换或脚本重载时，播放位置暂时未知。
    }
    if (asked !== generation || !stopPolling) return;
    reading = false;
    if (!visible()) return;
    const index = chapterAt(chapters(), at);
    const next = index >= 0 ? index : null;
    if (next !== state().chapterNow) set({ chapterNow: next });
  }

  function say(text: string): void {
    cancelNote?.();
    cancelNote = null;
    noteWaitsForSight = false;
    if (text !== state().headNote) set({ headNote: text });
    if (!text) return;
    if (!visible()) {
      noteWaitsForSight = true;
      return;
    }
    cancelNote = timers.after(HEAD_NOTE_MS, () => {
      cancelNote = null;
      // 说完以后标签页切到了后台，到点时还没回来：这句话没被看够，先留着。
      if (!visible()) {
        noteWaitsForSight = true;
        return;
      }
      set({ headNote: "" });
    });
  }

  return {
    /** 卡片的样子变了：该问播放位置就开始问，不该问了就停、把当前章节抹掉。 */
    sync(): void {
      const rows = position !== null && wanted() ? chapters() : null;
      const next = rows?.length ? rows : null;
      if (last === next) return;
      last = next;
      generation += 1;
      reading = false;
      stopPolling?.();
      stopPolling = null;
      if (state().chapterNow !== null) set({ chapterNow: null });
      if (next) {
        stopPolling = timers.every(GLANCE_POLL_MS, () => void read());
        void read();
      }
    },
    /** 在收起的那一行上说一句，过一会儿自己收回；空串是马上收回。 */
    say,
    /** 标签页回到前台：等着的那句话从现在开始数，当前章节马上问一次。 */
    seen(): void {
      if (noteWaitsForSight) say(state().headNote);
      if (stopPolling) void read();
    },
    stop(): void {
      generation += 1;
      stopPolling?.();
      stopPolling = null;
      cancelNote?.();
      cancelNote = null;
    },
  };
}

// 侧边栏的界面文案，英文这份。形状由简体那份（text-zh.ts）定，少一条、多一条或者函数签名不一样，类型检查就报错。
// 构建开关保护的功能的文案不放这里，见 text-zh.ts 开头。模块顶层只放字面量和函数。
import { plural } from "../../core/output-lang.ts";
import type { PanelText } from "./text-zh.ts";

export const PANEL_EN: PanelText = {
  title: "Jianmu",
  loading: "Loading…",
  retry: "Try again",
  stop: "Stop",
  cancel: "Cancel",
  inUse: "In use",
  notFound: (query) => `No results for “${query}”`,
  optionsFailed: "Couldn't open settings. You can open Jianmu's options from the extensions page.",
  remembered: (author, study) => `${study ? "Study" : "Skim"} is now the default for ${author || "this channel"}`,
  forget: "Forget",
  forgotten: () => "Channel preference removed",
  forgetFailed: "Couldn't forget it. Try again.",
  copied: "Copied",
  copyFailed: "Couldn't copy. The browser blocked clipboard access",

  head: {
    loadingVideo: "Loading video",
    switchTrack: "Change subtitle language",
    imported: (fileName) => `Imported: ${fileName}`,
    notes: "Notes",
  },

  noVideo: {
    title: "Open a Bilibili video",
    impact: "Sign in to Bilibili and open a video with subtitles, or import a subtitle file.",
    study: "Press / to search subtitles. Select a timestamp to jump back or highlight text to save a note. No API key needed.",
    skim: "Set up a model service to generate an overview and read key points by chapter. Your provider may charge for overviews and questions.",
  },

  dock: {
    open: "Open Q&A and keep this draft",
    history: "Q&A history",
    saveNote: "Save note",
    noPosition: "Jianmu doesn't know where the video is up to yet. Try again once the video page connects.",
  },

  notices: {
    connect: "The video page hasn’t connected to Jianmu yet. If it has finished loading, refresh it.",
    reloadPage: "Refresh video page",
    switchedToStudy: "Switched to Study",
    backToSkim: "Back to Skim",
  },

  player: {
    VIDEO_CHANGED: "The video on the page has changed. Refresh the side panel or go back to the original video and try again.",
    AD_PLAYING: "An ad is playing. Wait for it to finish, then try again.",
    NO_VIDEO: "Couldn't find a video on the page.",
    UNREACHABLE: "The video page isn't connected to Jianmu yet. Refresh it to jump around.",
  },

  batch: {
    label: "Generate all in this window",
    counting: "Counting the videos in this window…",
    notice: (concurrency) =>
      `Once you confirm, Jianmu reads each video's subtitles and sends them to your model service to write an overview. This uses your API credit, with up to ${concurrency} requests at a time. It keeps going if you close the side panel.`,
    start: (count) => `Generate ${count}`,
    gotIt: "Got it",
    progressLabel: "Progress in this window",
    stopping: "Stopping…",
    stopAll: "Stop all",
    canceled: "Stopped",
    failed: "Couldn't generate",
    partialLabel: "Incomplete overviews",
    partialReason: "Some parts didn't generate. Open this video and click “Redo failed parts”.",
    stopped: (reason) => `This batch stopped. ${reason}`,
    empty: "There are no videos open in this window.",
    head: (total, existing, running, todo) => {
      const head = `This window has ${plural(total, "video", "videos")}.`;
      const skipped = [existing ? `${existing} with an overview already` : "", running ? `${running} being generated` : ""].filter(Boolean);
      if (!todo) return `${head} ${skipped.join(" and ")}, so there's nothing new to generate.`;
      const fresh = `${plural(todo, "overview", "overviews")} to generate.`;
      if (!skipped.length) return `${head} ${fresh}`;
      if (skipped.length === 1) return `${head} Skipping ${skipped[0]}. ${fresh}`;
      return `${head} Skipping ${existing + running} (${skipped.join(", ")}). ${fresh}`;
    },
    openEach: (count, head) => {
      const videos = plural(count, "YouTube video", "YouTube videos");
      const tail = "to open one at a time. Click “Read subtitles” on each video page.";
      return head ? `${head} ${count === 1 ? "There's also" : "There are also"} ${videos} ${tail}` : `This window has ${videos} ${tail}`;
    },
    progress: (counts) => {
      const parts = [`This window: ${counts.completed} of ${counts.total} done`];
      if (counts.partial) parts.push(`${counts.partial} incomplete`);
      if (counts.failed) parts.push(`${counts.failed} failed`);
      if (counts.canceled) parts.push(`${counts.canceled} stopped`);
      if (counts.skipped) parts.push(`${counts.skipped} skipped`);
      return parts.join(", ");
    },
    withStop: (progress, stop) => `${progress}. ${stop}`,
    stop: {
      "rate-limited": "Bilibili is limiting requests, so the rest weren't read. Try them one at a time in a few minutes.",
      "need-login": "Bilibili asked you to sign in, so the rest weren't read. Sign in, then try them one at a time.",
      source: "Bilibili sent back something Jianmu couldn't read, so the rest weren't read. Try them one at a time later.",
    },
  },

  guides: {
    official: "Bilibili's official summary",
    creator: "Creator's chapters",
    queued: "Bilibili doesn't have an official summary for this video yet.",
    needLogin: "Sign in to Bilibili to see its official summary.",
    failed: "Couldn't get the official summary this time. Jianmu will ask again shortly.",
    pending: "Getting the official summary…",
  },

  skim: {
    brief: "In brief",
    overviewRead: "By topic",
    chronology: "In order",
    checkCondition: "Check the conditions in this chapter.",
    checkConclusion: "The chapter suggests a different conclusion. Check the video.",
    checkPercent: (label) => `“${label}” does not appear in this form in the transcript. Check the figure in the summary.`,
    checkFigure: (claim, source) => `The summary says “${claim}”. The transcript here mentions “${source}”. Check the source.`,
    checkTimings: "These times differ widely. Check which result each time refers to.",
    sourceText: "Transcript",
    savedQuote: "Overview quote",
    profiles: {
      tutorial: { label: "How-to guide", first: "Preparation", second: "Steps", third: "Checks and troubleshooting" },
      interview: { label: "Interview", first: "Questions and views", second: "Reasons and experience", third: "Disagreements" },
      lesson: { label: "Study guide", first: "Concepts", second: "How it works", third: "Applications and examples" },
      news: { label: "News brief", first: "Developments", second: "Statements and analysis", third: "Unconfirmed reports and forecasts" },
      review: { label: "Review", first: "Who it suits", second: "Tests and comparisons", third: "Trade-offs" },
      documentary: { label: "Documentary", first: "Background", second: "Personal accounts", third: "Turning points and impact" },
    },
    sections: { limits: "Conditions and corrections", points: "Key points", examples: "Examples and comparisons", context: "Related details" },
    reviewVerdict: "Conclusion",
    backToReading: "Go back",
    readingTime: "Reading time",
    shortRead: "30 sec",
    mediumRead: "3 min",
    deepRead: "10 min",
    fullRead: "Full",
    estimate: (seconds: number) => {
      const min = Math.floor(seconds / 60);
      const sec = seconds % 60;
      return ["About", min ? `${min} min` : "", sec ? `${sec} sec` : ""].filter(Boolean).join(" ");
    },
    selection: (count: number, total: number) => count ? `${count} of ${total} chapters` : "Takeaway only",
    timingHint: "Estimated from the takeaway, chapters and quotes. Excludes playback and extra text you open. Switching uses no API quota.",
    saveAsNote: "Save as note",
    savedNote: "Saved",
    chapterCues: "Subtitles for this part",
    quotes: "Key quotes",
    verdictFromOfficial: "Get key points from the official summary",
    verdictFromOfficialNote: "Sends one small request without reading the subtitles",
    nothingToExport: "There's nothing to export yet",
    generating: (done, total) => `Generating overview, part ${done} of ${total}`,
    generatingPlain: "Generating overview…",
    stopGenerating: "Stop generating",
    saveFailed: "The overview was generated but couldn't be saved on this computer.",
    canceled: "Stopped partway. The finished parts were saved.",
    overviewLabel: "Overview written by the model",
    needTranscript: "Subtitles need to load first",
    exportStudy: "Export study notes",
    exportScope: "Includes all notes for this video. The file is unencrypted.",
    transcriptLabel: "Subtitles",
  },

  study: {
    currentChapter: "Current chapter",
    jumpToChapter: (time) => `Jump to the start of this chapter at ${time}`,
    place: (index, count, time) => `Chapter ${index} of ${count}, starts at ${time}`,
  },

  notes: {
    incomplete:"Part of the index is unavailable. Some notes may be missing.",
    searching:"Searching…",damaged:(n:number)=>`Unable to open ${n} notes. Originals retained.`,unsaved:"Unsaved. Your text is still on this page. Retry or copy it.", retry:"Retry",copy:"Copy",plain:"Markdown exports are unencrypted. Keep them safe.",
    saved: "Saved as a note",
    duplicate: "There's already a note at this time",
    deleted: "Note deleted",
    scopes: { video: "This video", all: "All" },
    scopeLabel: "Which notes",
    polishing: "Polishing",
    actions: "Note actions",
    edit: "Edit",
    delete: "Delete",
    deleteHint: "This can't be undone",
    copyText: "Copy text",
    copyLink: "Copy link",
    content: "Note text",
    save: "Save",
    nothingToExport: "There are no notes to export",
    exportFailed: "Some notes couldn't be read. No file was exported. Check your notes and try again.",
    allNotes: "All notes",
    count: (count) => plural(count, "note", "notes"),
    exportMarkdown: "Export Markdown",
    searchPlaceholder: "Search notes, titles or creators",
    searchLabel: "Search notes",
    emptyTitle: "No notes yet",
    emptyImpact: "In Study, highlight subtitle text and choose Save excerpt. You can also press n on the video page to mark the current time.",
  },

  qa: {
    title: "Q&A",
    actions: "Q&A actions",
    delete: "Delete",
    deleted: "Q&A deleted",
    copyAnswer: "Copy answer",
    citations: "Quoted subtitles",
    ask: "Ask",
    hint: "Each question is answered on its own, so write follow-up questions out in full.",
    emptyTitle: "No Q&A yet",
    failed: "Couldn't answer this question.",
    pending: "Answering a question",
  },

  transcript: {
    modes: { original: "Original", translated: "Translation", bilingual: "Both" },
    explain: "Explain with AI",
    explainTitle: (selection) => `Explain: ${selection}`,
    explaining: "Asking the model to explain…",
    translateHint: "Asks the model to translate any segments not yet translated, using your API credit. It keeps going if you close the side panel",
    file: "Subtitles",
    copied: "Copied all subtitles",
    reload: "Reload subtitles",
    reloadHint: "Skips the copy saved on this computer",
    copyAll: "Copy all subtitles",
    copyExcerpt: "Copy with link",
    saveExcerpt: "Save excerpt",
    copiedExcerpt: "Copied the excerpt and a link to this point in the video",
    importedSource: "Imported subtitles",
    tidiedSource: "Tidied subtitles",
    originalCount: (n) => n === 1 ? "1 segment stays in the original language" : `${n} segments stay in the original language`,
    exportSrt: "Export SRT",
    exportSrtHint: (mode) => `Matches the ${mode} view`,
    importFile: "Import subtitle file",
    importHint: "SRT or VTT. Keep the original files. Backup excludes imported subtitles.",
    removeImport: "Remove imported subtitles",
    removeImportHint: "Switch back to the video site's subtitles",
    imported: (fileName) => `Imported ${fileName}. It's stored only on this computer`,
    removed: "Switched back to the video site's subtitles",
    segments: (count) => plural(count, "segment", "segments"),
    view: "Subtitle view",
    search: "Search subtitles",
    more: "More subtitle actions",
    tidying: (done, total) => `Tidying subtitles, ${done} of ${total} segments. It keeps going if you close the side panel`,
    tidyingPlain: "Tidying subtitles…",
    tidy: "Tidy up subtitles",
    tidyNote: "Adds punctuation and fixes misheard words, using your API credit (for a long video, about as much as translating it once). It finishes even if you close the side panel",
    showOriginal: "Show original subtitles",
    showTidied: "Show tidied subtitles",
    continueTidy: "Keep tidying",
    tidyUnfinished: "Some segments aren't tidied yet",
    tidyStopped: "Tidy-up stopped",
    translating: (done, total) => `Translating, ${done} of ${total} segments. It keeps going if you close the side panel`,
    translatingPlain: "Translating…",
    translateUnfinished: "Some segments aren't translated yet",
    translateStopped: "Translation stopped",
    continueTranslate: "Keep translating",
    searchPlaceholder: "Search subtitles (original and translation)",
    matches: (count) => plural(count, "matching segment", "matching segments"),
    previousMatch: "Previous matching segment",
    nextMatch: "Next matching segment",
    matchAt: (index, count) => `Match ${index} of ${count}`,
    backToCurrent: "Back to current line",
    loading: "Loading subtitles…",
    waitForPage: "You can read subtitles once the video page connects. If the page has finished loading, check the connection.",
    checkConnection: "Check connection",
    readTitle: "Read this video's subtitles",
    read: "Read subtitles",
    manualReadHint: "Open the transcript on the video page and wait for the text to appear, then click Read subtitles. Jianmu only reads what the transcript is already showing.",
    guided: (impact) => (impact ? `${impact} The video site's own guide is below.` : "The video site's own guide is below."),
  },
};

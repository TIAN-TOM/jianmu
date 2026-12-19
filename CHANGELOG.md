# 更新记录

## 0.1.1

**从 0.1.0 升级前，请确认你能重新取得或换发 API 密钥。** 升级会移除旧版保存在本机的明文密钥，学习资料和其他设置会保留。备份不含密钥。

- 本机学习资料和索引自动加密，无需另设密码。升级后可在设置页查看迁移进度，重启浏览器后会复核旧资料。能使用完整浏览器资料的人仍可能读到内容。
- 恢复备份时会检查记录和关联，遇到损坏时可以单独导出仍可读取的资料。JSON 备份和 Markdown 文件未加密，导入的字幕请另存原件。
- YouTube 视频页接通后才显示读取按钮。跳转后立刻记笔记会重新核对播放位置。长视频问答会优先保留你指定时间附近的字幕。
- 密钥默认仅在本次浏览器会话中使用。支持的设备可以选择用通行密钥加密保存 API 密钥，重启 Chrome 后验证身份即可解锁。
- 立即锁定会停止排队的任务，并尝试取消已发出的请求。已经发送的部分仍可能计费。解锁或重新填写密钥时，简幕会跳过此前已打开的视频。此前因密钥被拒而暂停的自动生成，可在设置中点「恢复」。
- 首次启用时可展开查看详细说明。侧边栏在你前往设置时保留原视频的问题，返回后可以继续输入。
- 搜索字幕时可以逐段查看结果，播放位置保持不变。选中字幕后可以把选文和原片时间链接一起复制，或摘录到本机笔记。
- 速读导出的学习稿会包含本视频的全部笔记，不受笔记搜索和分页影响。译文不完整时，复制和导出字幕前会提示有多少段保留原文。
- 改善了未登录时的引导、窄侧边栏的布局和键盘焦点。用输入法选词时按回车不再提前提交问题。

### English

Before updating from 0.1.0, make sure you can retrieve or replace your API key. The update removes the old unencrypted copy. Your study material and other settings are kept. Backups exclude keys.

- Study material and indexes are encrypted automatically. Check migration progress in Settings and restart Chrome to verify existing data. Anyone with access to the full browser profile may still read it.
- Backup restoration checks records and their links. If some records are damaged, you can export readable material separately. JSON and Markdown exports are unencrypted. Keep the original subtitle files separately.
- On YouTube the read button appears once the page connects. Saving a note after seeking checks the current playback time. Questions about long videos prioritise subtitles near the time you specify.
- Session storage remains the default. On supported devices, you can use a passkey to encrypt and save your API key locally. Verify your identity after restarting Chrome.
- Locking stops queued work and attempts to cancel requests in progress. Providers may still charge for requests already sent. Unlocking or re-entering your key skips videos already open. If a rejected key paused automatic overviews, choose Resume in Settings when ready.
- Expand the details on first use, keep a question while opening settings from the side panel and use subtitle controls in narrower windows.
- Step through subtitle matches without seeking. Save a selected passage as a note or copy it with a timestamped video link.
- Study exports include all notes for the current video, regardless of search filters or pagination. Before copying or exporting translated subtitles, check how many segments still use the original text.
- Keyboard focus is easier to see. Pressing Enter to confirm an input method candidate no longer submits the question.

## 0.1.0

简幕的第一个公开版本。它帮你用更短的时间看懂长视频：先读结论和章节摘要，再按时间点回到原片核对。

### 能做什么

- **速读**：先给核心结论和具体收获，再给带时间点的章节摘要。可以按 30 秒、3 分钟、10 分钟或不限时长来读，切换不花额度。
- **精读**：字幕跟着播放走，可以搜索、划词解释，按 `n` 记下带时间点的笔记。
- **提问**：回答附上时间点和字幕原文，点一下就回到原片。字幕里找不到依据时会直接说明。
- **播放页卡片**：在视频旁边显示结论和章节，跟着播放高亮当前这一章。
- **回看建议**：星级表示读完摘要以后，看原片还能得到多少。你也可以自己打分，这些评分只在本机用来调整推荐。
- **字幕**：翻译成双语对照，给自动字幕补标点、改明显的同音错字，也可以导入自己的 SRT 或 VTT 文件。
- **解释当前画面**：看不懂幻灯片、公式或图表时，把这一帧交给能看图的模型。
- **批量处理**：一次为当前窗口的视频生成概览，或者先筛一遍 B 站的稍后再看。
- 学习稿和笔记可以导出。界面和输出支持简体中文、繁體中文和英文。

### 用之前要知道

- 需要 Chrome 116 或更新版本。
- 生成概览、翻译和提问要接上你自己的模型服务。云端服务需要密钥，费用由服务商收取；也可以用本机的 Ollama。读字幕、记笔记和打分不用接模型。
- B 站要先登录才能读字幕，YouTube 要单独启用。确认是付费或充电专属的视频，简幕不读。
- 笔记、概览和问答存在你的浏览器里。你同意数据说明以后，简幕才会把需要的内容发给你选的模型服务，详见[隐私政策](https://github.com/TIAN-TOM/jianmu/blob/main/PRIVACY.md)。
- 摘要由模型生成，可能出错或遗漏。重要的内容，请点时间点回到原片核对。

### English

The first public release of Jianmu, a Chrome extension that helps you get through long Bilibili and YouTube videos in less time. Read the conclusion and chapter summaries first, then jump to the parts worth checking.

- **Skim** gives you the main finding, the key takeaways and timestamped chapter summaries. Read for 30 seconds, 3 minutes, 10 minutes or as long as you like. Switching costs nothing.
- **Study** follows the subtitles as the video plays. Search them, ask for an explanation of a selected line, or press `n` to save a timestamped note.
- **Q&A** backs its answers with timestamps and the original subtitle lines. If the subtitles don't cover your question, it says so.
- **The card beside the video** shows the conclusion and chapters, and highlights the one that's playing.
- **Star ratings** tell you how much the video still offers once you've read the summary. Your own ratings stay on your computer and only adjust recommendations there.
- You can also translate and tidy subtitles, import SRT or VTT files, ask about the current frame, generate overviews for every video in a window, and export your notes.

Before you start:

- You need Chrome 116 or later.
- Overviews, translation and Q&A need a model service you set up yourself. Cloud services need your own API key and bill you directly. A local Ollama works too. You can read subtitles, take notes and rate videos without one.
- Sign in to Bilibili to read its subtitles. YouTube has to be turned on separately. Jianmu doesn't read videos it can tell are paid or for supporters only.
- Notes, overviews and answers are kept in your browser. Jianmu sends content to your chosen model service only after you agree to the data notice. See the [privacy policy](https://github.com/TIAN-TOM/jianmu/blob/main/PRIVACY.md#english).
- Models write the summaries, so they can be wrong or miss things. Check anything important against the video.

To install, download `jianmu-0.1.0.zip` and `jianmu-0.1.0.zip.sha256` below and follow the steps in the [README](https://github.com/TIAN-TOM/jianmu/blob/v0.1.0/README.en.md#install-and-update). Jianmu doesn't update itself. New versions appear on this page.

YouTube is a trademark of Google LLC. 哔哩哔哩 and bilibili are trademarks of their respective owners. Jianmu is an independent project with no affiliation to, authorisation from or endorsement by Google, YouTube or Bilibili.

<h1 align="center">Jianmu</h1>

<p align="center"><strong>Find key moments in long videos.</strong><br>A Chrome extension for Bilibili and YouTube™</p>

<p align="center"><a href="README.md">简体中文</a> · <a href="#install-and-update">Install</a> · <a href=".github/SUPPORT.md#jianmu-help">Help</a> · <a href="#privacy-and-costs">Privacy</a></p>

A database lecture runs for 52 minutes and 40 seconds. In one example, an order query goes from 3 seconds to about 20 milliseconds. What changed?

In the card beside the video, find the chapter on composite indexes in **Overview**. In **Q&A**, ask “Why does the date column go last?” Select **18:41** for the old query or **19:22** to hear why the new plan checks fewer orders.

<p align="center">
<picture>
  <source media="(max-width: 640px)" srcset=".github/assets/answer-en.png">
  <img src=".github/assets/study-qa-en.png" alt="The answer links to three lines of Chinese subtitles. At 18:41 the lecturer describes the old query, at 19:12 the new column order and at 19:22 why fewer orders need checking.">
</picture>
</p>

The lecture, subtitles and answers are fictional examples. Reading subtitles and saving existing text as a note require no API key. Your model provider may charge for overviews, answers, subtitle translation or cleanup, and frame explanations.

<details>
<summary>Watch the 27-second walkthrough, from overview to saved note</summary>

![Generate an overview, choose 30 sec, check the subtitles and ask a question. Follow the 18:41 citation, add the answer to a note draft and save it.](.github/assets/demo-en.gif)

The walkthrough shows the actual extension card. Both walkthroughs use the same lecture. The citations quote the original Chinese subtitles.

</details>

> [!NOTE]
> This page describes the `main` branch. Some features in the screenshot and walkthrough may not be in your release yet. Download the extension from [Releases](https://github.com/TIAN-TOM/jianmu/releases/latest) and follow the [installation steps](#install-and-update). Check your installed version in **Settings → About**.

## Getting started

[Sign in to Bilibili or grant access to YouTube](#platform-access), then open a video. If the card is collapsed, select **Jianmu** to expand it.

| Tab | What you can do |
| --- | --- |
| **Overview** | Select **Generate overview** for the main finding and practical takeaways. Open a chapter title to read its summary, then select **Chapter subtitles** to check the exact words. While the overview is being generated, a play icon beside the progress message turns into a pen, then lines of text. Select **Stop** to cancel. |
| **Subtitles** | Read the subtitles already on your device. If none are available, select **Load subtitles** or import an SRT or VTT file. Searching leaves playback alone. Select a timestamp to jump to a line, or **Back to current line** to follow playback again. |
| **Q&A** | Type a question, or select a passage in the subtitles and choose **Explain…** to draft a question about it. The card waits until you select **Send** to share the question and context with your model. You can also review previous answers here. |
| **Notes** | Select text in the subtitles and choose **Draft note**, or choose **Add this answer to your note draft** beneath an answer. Edit the draft and select **Save**. You can search by text or time and export the notes for this video. |

**At the end of a long list**, the card shows “You’ve reached the bottom” and **Back to top**. Move your pointer outside the card to scroll the page. If you’ve scrolled away from the current chapter, select its title or number at the bottom to find it again without changing playback.

### Choose how much to read

Once you have an overview, open **More actions** (…) at the top right of the card and choose **Reading time**. Switching views uses no API credit.

- **30 sec** gives you the main finding and the most important supporting points. The [English overview for this lecture](.github/assets/skim-en.png) includes two chapters and takes an estimated 26 seconds to read.
- **3 min** groups the main points by topic. For a tutorial, you can quickly find the setup, steps and troubleshooting advice.
- **10 min** follows the video in order. Select the time beside an excerpt to check the corresponding subtitles.

Select **Full outline** or **Full** to return to the chapter list. Choose **Key** to read the highlights. In this example, **Key (3) · 18m 13s total** shows the combined length of the three key chapters. With seven or more chapters, use the magnifying glass to search titles and summaries. Press Esc to leave search.

### Translate subtitles or explain a frame

In **Subtitles**, switch from **Original** to **Translated** or **Bilingual**. **Cleaned up** adds punctuation and corrects obvious transcription errors. You can read saved results immediately. Before processing more subtitles, check the number of lines and the cost notice, then select **Start translating** or **Start cleanup**.

Select **Explain a frame** in the card header, or the viewfinder icon on the player. When the card is collapsed, only the icon appears in the header. Either shortcut pauses the video and opens **Q&A** so you can review what will be sent and see recent explanations. Nothing is captured until you select **Send a frame**. Jianmu then sends one frame and its timestamp to the selected model, along with the video title and nearby subtitles if available. You can stop the request. Your provider may still charge for data already sent.

Use **More actions** to export study notes, open Settings or open the side panel. The side panel is useful for finding notes across videos, copying quotes with links and working in batches.

**Press N on the video page** to take a note at the current time. The shortcut is disabled while you’re typing. Jianmu saves nearby subtitles when available. If you’ve agreed to share data and your model is available, Jianmu may ask it to polish the saved text. Your provider may charge for this. Saving existing text skips this step. See the [privacy policy](PRIVACY.md#english).

<details>
<summary>Compare the three themes and find controls in another language</summary>

Choose a theme in **Settings → Appearance**. **Timecode** shows chapter lengths with bars, **Highlighter** marks key points in yellow and **Colour band** shows rewatch recommendations by colour. The card matches the video page’s light or dark appearance when possible. If you prefer reduced motion, progress still appears as text.

[Compare the three themes using the same lecture](.github/assets/card-en.png)

| English | 简体中文 | 繁體中文 |
| --- | --- | --- |
| Overview / Subtitles / Q&A / Notes | 概览 / 字幕 / 问答 / 笔记 | 概覽 / 字幕 / 問答 / 筆記 |
| Load subtitles / Import subtitles | 读取字幕 / 导入字幕 | 讀取字幕 / 匯入字幕 |
| Original / Translated / Bilingual / Cleaned up | 原文 / 译文 / 双语 / 整理版 | 原文 / 譯文 / 雙語 / 整理版 |
| Explain… / Draft note / Save | 解释… / 写笔记 / 保存 | 解釋… / 寫筆記 / 儲存 |
| Explain a frame / Send a frame | 解释画面 / 发送画面 | 解釋畫面 / 傳送畫面 |
| Back to top / Open side panel | 回到顶部 / 打开侧边栏 | 回到頂端 / 打開側邊欄 |
| Timecode / Highlighter / Colour band | 时间码 / 荧光笔 / 色带 | 時間碼 / 螢光筆 / 色帶 |

</details>

<details>
<summary>Side panel shortcuts, notes across videos and batch processing</summary>

In **Study**, press `/` to search subtitles. Use `Enter` for the next matching segment and `Shift+Enter` for the previous one. Highlight a passage and choose **Save to notes**, or **Copy with link** to paste the quote and a timestamped video link into Markdown. In the side panel, **Explain with AI** sends the selection and surrounding context directly to your model. Your provider may charge for this.

From the one-hour mark, timestamps show hours, minutes and seconds. To find a note you saved at `3:58:00`, search for either `3:58:00` or `238:00`.

**Generate all in this window** processes videos in batches using your chosen model. Charges may apply. In **Watch Later overview**, read Bilibili’s official summaries without using your API quota. Generating key takeaways uses your quota, so Jianmu asks for confirmation first. Choose **Recommended first** to sort rated videos on this device. Filters and exports keep the original model ratings. The order on Bilibili stays the same.

</details>

<details>
<summary>How reading estimates work and what to check in an overview</summary>

Jianmu uses the title and chapter headings to organise the three-minute view. Tutorials highlight steps and troubleshooting, interviews separate views from disagreements, and news reports flag uncertain claims. Lessons, reviews and documentaries have their own sections too. Ambiguous videos keep the general layout. Existing overviews use local data. New overviews use the same requests with a short instruction tailored to the material. Check important claims against the video.

Reading time is an estimate based on about 200 English words or 300 Chinese characters a minute. It excludes time spent watching the video or reading passages you expand. Short summaries stay short, and a long takeaway stays intact even if it runs over the target. Switching uses the overview and subtitles already on your device. Search and exports still cover the full chapter list.

[Compare the three views](.github/assets/reading-depth-en.png). The 10-minute view uses excerpts from the overview first. For chapters without a suitable excerpt, it can show a related transcript segment if the outline is complete and the subtitle version matches. A match in wording alone does not verify a claim.

For very long videos, Jianmu keeps up to 500 chapters and 250 quotes on this device. The takeaway draws on up to 100 chapters and 50 quotes. For longer lists, Jianmu keeps the first and last entries, gives priority to explicit corrections and conditions, and samples the rest across the video. The card, side panel and exported study notes flag material that may be incomplete.

Jianmu checks percentages and durations in the takeaway against figures of the same kind in the chapters and quotes. It can compare seconds with milliseconds, for example. If a figure doesn’t match, you’ll see a reminder to check the video. This runs on your device. A matching number alone can’t tell you whether it refers to the right thing.

</details>

### What the stars mean

A key chapter might explain the result, show the steps or spell out a limitation. A tutorial can earn two stars and still have a key chapter if its summary covers all three steps clearly. If no chapters stand out, you can read all the summaries. Updating Jianmu leaves existing overviews and their key chapters intact.

The card puts the main finding and practical takeaways first. Collapse it to see the current chapter number and title. Exported study notes start with the main finding, key chapters and a timestamped outline. The rewatch recommendation comes last.

**After reading the overview, what would you gain by watching the video?** Open the rating to see what the footage adds, what evidence it contains, how much information it covers and where the useful parts are. When there’s too little information to give a rating, you’ll see **Not enough info**. Check important claims against the original sources.

You can give a video one to five stars on the card or in the side panel. To adjust a recommendation on this device, Jianmu uses only the ratings you’ve given other videos in a recognised genre or from the same channel. The adjustment is capped at one star in either direction. The original model score stays visible. Change or remove a rating at any time. In **Settings → Skim and Study**, open **How ratings affect recommendations** to see the estimated effect of each genre and the number of channels Jianmu can match. You can also clear all your ratings there.

In the [rating example](.github/assets/rating-en.png), the viewer gives the lecture five stars. The model’s four-star rewatch recommendation stays visible.

## Install and update

Jianmu requires Chrome 116 or later. You don’t need a Jianmu account.

Version 0.1.0 was tested by hand on real video pages in Chrome 159 on macOS 27.

### Install

1. Under **Assets** on the [release page](https://github.com/TIAN-TOM/jianmu/releases/latest), download `jianmu-<version>.zip` and its matching `.sha256` file. [Verify the package](.github/SUPPORT.md#verify-the-package) before installing. Skip **Source code (zip)**. It can download with the same filename, but Chrome can’t load it directly.
2. Unzip the package into a folder you’ll keep, with `manifest.json` at the top level.
3. Open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked** and choose that folder. See [Chrome’s installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
4. Open Jianmu from Chrome’s Extensions menu. Read the notice, scroll down if needed and select **Turn on Jianmu**. You can pin the icon to your toolbar. Right-click it to open Watch Later or manage the player card.
5. You can read subtitles, save excerpts and rate videos without a model. For overviews and answers, choose a provider and model in Settings, enter an API key if required, review the data notice, give consent and save.

<details>
<summary>Package it from source</summary>

You’ll need Git, Node.js 24.12 or later, npm 11.10 or later and the `zip` command. Run these commands in a terminal, then look in `dist/` for `jianmu-<version>.zip` and its matching `.sha256` file and continue from step 2 above. This builds the `main` branch, which may differ from the package on Releases.

```bash
git clone https://github.com/TIAN-TOM/jianmu.git
cd jianmu
npm ci
npm run package
```

</details>

### Platform access

**Bilibili** requires you to sign in to read platform subtitles, official summaries and Watch Later. When you’re signed out, Jianmu reads basic video details such as the title and duration. It skips content identified as paid or exclusive to supporters. It doesn’t download audio or video. If subtitles and an official summary are both unavailable, select a timestamp under **Creator's chapters** if Jianmu has already loaded them for this video.

**YouTube** requires separate access. Choose **Turn on for YouTube** in Settings or the side panel and grant access. When you load subtitles in the card or generate an overview, Jianmu closes the transcript panel only if it opened that panel from the description for this task. A panel you opened stays open. Choosing **Read subtitles** in the side panel’s **Study** view also leaves the transcript open.

Jianmu uses subtitles retrieved by the player only when it can confirm there’s no transcript button on the page. It may turn captions on briefly and then restore your setting. Jianmu doesn’t fetch subtitle files directly from YouTube.

**Where did these subtitles come from?** Check the source in **Subtitles**. The card distinguishes a transcript, player subtitles, AI subtitles from Bilibili’s official summary and a file you imported. When opening a saved copy, Jianmu doesn’t guess how it originally got the subtitles.

You can import your own SRT or VTT file on either platform. If you’re replacing a previous import or the timing looks wrong for the video, the card asks you to check the filename, time range and video before you proceed. Cancel to keep the existing subtitles. Keep your original files separately. Backups exclude imported subtitles.

### Update without losing your data

**Before updating from 0.1.0, make sure you can retrieve or replace your API key.** Version 0.1.1 removes the old unencrypted copy. Backups exclude keys. Enter your key again after the update.

Export a backup first and keep the original subtitle files separately. Version 0.1.1 encrypts study material automatically and checks the migration on the next browser startup. Check its status in Settings. If verification fails, keep your profile and avoid downgrading, uninstalling or clearing data. Chrome can decrypt the records automatically, so anyone with access to the full profile may still read them. Exported JSON, Markdown and subtitle files are unencrypted.

Copy the new package contents over the existing files in the same folder. **Keep the extension installed.** Removing it deletes local data. Jianmu reloads when it detects the new files, waiting for any generation, export, restore or data clearing to finish. Reopen the side panel afterwards. Enter your session key again or unlock your encrypted key.

Jianmu doesn’t check for updates. To receive notifications, select **Watch → Custom → Releases** on GitHub.

## Privacy and costs

Jianmu has no developer-operated server. Your browser stores your notes, overviews, Q&A history, settings and caches locally. Your last 500 video ratings stay on this device and are never uploaded or included in backups. Clearing the cache keeps your ratings. Clearing all data removes them. Read the [privacy policy](PRIVACY.md#english) for details.

- You give separate consent before using a model. Depending on the feature, Jianmu sends your chosen service the subtitles, video details, questions, relevant official summaries or a frame you ask it to explain. The extension uses that frame once and doesn’t save it. Bring your own API key for cloud services and pay the provider directly. Leave the key blank for a local service that doesn’t require one.
- By default, Jianmu keeps your API key only until the session ends. **If you ask version 0.1.0 to remember your key, it stores an unencrypted copy on this device.** On supported devices, 0.1.1 offers **Encrypt and save with a passkey**. After restarting Chrome, verify your identity to unlock the key. Your operating system or password manager may sync the passkey. If you lose it, enter your API key again. Unlocking or re-entering a key doesn’t start work on videos that are already open.
- **Summarise on open** is off by default. Once enabled, it queues videos above your duration threshold, including background tabs and YouTube videos you’ve granted access to. The threshold starts at ten minutes. The service receives the subtitles, title, duration, creator or channel name and description. Opening more tabs can use more of your quota.
- Translation is manual. Once started, translation and subtitle cleanup continue in the background after you close the side panel. They use your quota until they finish or you stop them.

<details>
<summary>Interface language, model output and translation direction</summary>

In **Settings → Appearance**, choose English, Simplified Chinese or Traditional Chinese. The default follows your browser. Chinese locales for Taiwan, Hong Kong and Macao use Traditional Chinese with Taiwanese wording. Other Chinese locales use Simplified Chinese. Other languages default to English. Existing results keep their language until you regenerate them.

With English selected, English subtitles translate into Simplified Chinese and other languages into English. With either Chinese option selected, Chinese subtitles translate into English and other languages into the selected form of Chinese.

</details>

## Contributing

Run `npm run quality` for the offline summary evaluation. It checks coverage, annotated errors, reading efficiency, video categories and request usage. See the [evaluation guide in Chinese](tests/quality/README.md).

Run `npm run check` for type checks, unit tests, the build and public repository checks. Browser tests use fictional videos and local fixtures. See the [contribution guide](.github/CONTRIBUTING.md#contributing-to-jianmu) for changes and bug reports. Please report security issues privately using the [security policy](SECURITY.md#security-policy).

Jianmu uses TypeScript and Preact. Site adapters read the video and subtitles. Both platforms share the overview, Q&A and task logic. Each video and part has its own identifier. Subtitle fingerprints help detect when the source of a result changes. Activation, website access and consent to send data to a model are separate checks. The [architecture notes](notes/architecture.md) explain the trade-offs in Chinese.

[Product requirements](notes/product-prd.md) · [Manual checks](notes/manual-checklist.md) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/TIAN-TOM/jianmu/issues/new/choose)

## Licence and acknowledgements

Jianmu uses the [MIT licence](LICENSE).

YouTube is a trademark of Google LLC. 哔哩哔哩 and bilibili are trademarks of their respective owners. Jianmu is an independent project with no affiliation to, authorisation from or endorsement by Google, YouTube or Bilibili.

Jianmu started from [Digest for Bilibili](https://github.com/biuworks/bilibili-digest), which in turn builds on [youtube-digest](https://github.com/zarazhangrui/youtube-digest).

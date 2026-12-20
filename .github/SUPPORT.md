# 简幕常见问题

[English](#jianmu-help) · [安装和更新](../README.md#安装和更新) · [隐私和费用](../README.md#隐私和费用)

**遇到安全问题请[私下报告](https://github.com/TIAN-TOM/jianmu/security/advisories/new)。** 公开讨论中请隐去密钥、Cookie、账号和私人内容。不要上传备份、完整请求记录或未打码的截图。

| 遇到的情况 | 可以怎么做 |
| --- | --- |
| Chrome 提示找不到清单 | 选择打开后就能看到 `manifest.json` 的那一层文件夹。若只有 `manifest.template.json`，请回到 [Releases](https://github.com/TIAN-TOM/jianmu/releases/latest)，下载 `jianmu-<版本>.zip`，跳过 **Source code (zip)**。 |
| 找不到简幕卡片 | 在「设置 → 播放页」勾选「在视频右侧显示总结卡片」。卡片收起时点「简幕」展开。如果只有侧边栏，在「设置 → 关于」查看版本，再对照[更新记录](../CHANGELOG.md)。[主分支说明](../README.md#怎么用)中的部分功能可能还没发布。 |
| B 站只有标题，没有字幕 | 登录 B 站后回到视频页，在卡片点「字幕 → 读取字幕」。没有可用字幕时，可以看已有的「UP 主分段」，或点「导入字幕」选择自己的 SRT 或 VTT 文件。备份不含导入的字幕，请保留原件。 |
| YouTube 上找不到读取按钮 | 在设置或侧边栏点「在 YouTube 上启用」并授权。回到视频页，在卡片点「字幕 → 读取字幕」。已有字幕可直接读。若侧边栏显示「检查连接」，先点它，仍未连上再刷新视频页。 |
| 导入时提示时间对不上 | 核对视频、分 P、文件名和字幕时间。拿不准就点「取消」，原有字幕会保留。确认文件属于当前视频后，再点「仍要导入」或「仍要替换」。 |
| 字幕不再跟着播放 | 手动滚动会暂停跟随。先清空搜索框。如果字幕还没跟上，再点「回到当前句」，播放位置不会变。 |
| 卡片已经到底，想继续滚动网页 | 把鼠标移出卡片再滚动。要重新看卡片开头，点「回到顶部」。 |
| 能读字幕，无法生成概览 | 在设置里检查服务商、模型、密钥和数据同意，保存时按提示授权服务商域名。回到视频页，点「概览 → 生成概览」。这一步可能产生费用。 |
| 升级后提示资料无法核验 | 保留当前 Chrome 个人资料，先按设置页提示导出仍能读取的资料。不要卸载、降级或清除数据。详见[升级说明](../README.md#更新时保留数据)。 |

## 核对安装包

把同一版本的 zip 和 `.sha256` 文件放在一个空文件夹里，保留原文件名。在这个文件夹中打开终端，运行对应的命令。

| 系统 | 命令 | 如何判断 |
| --- | --- | --- |
| macOS | `shasum -a 256 -c jianmu-*.zip.sha256` | 文件名后显示 `OK`。 |
| Linux | `sha256sum -c jianmu-*.zip.sha256` | 文件名后显示 `OK`。 |
| Windows PowerShell | `(Get-FileHash .\jianmu-*.zip -Algorithm SHA256).Hash` | 与 `.sha256` 文件开头的 64 个字符逐一比较，忽略大小写。 |

核对失败时先暂停安装，从同一个发布页重新下载两个文件。

## 还需要帮助

在「设置 → 关于」点版本旁的复制按钮，即可取得版本和构建号。打开[问题表单](https://github.com/TIAN-TOM/jianmu/issues/new/choose)，写明操作步骤、预期结果和实际情况。遇到键盘或读屏问题时，请说明卡在哪个控件上。

---

# Jianmu help

[简体中文](#简幕常见问题) · [Install and update](../README.en.md#install-and-update) · [Privacy and costs](../README.en.md#privacy-and-costs)

**[Report security issues privately](https://github.com/TIAN-TOM/jianmu/security/advisories/new).** Remove credentials, cookies, account details and private content from public posts. Keep backups, full request logs and unredacted screenshots off GitHub.

| Problem | What to try |
| --- | --- |
| Chrome can’t find the manifest | Select the folder that contains `manifest.json` at the top level. If you only see `manifest.template.json`, go back to [Releases](https://github.com/TIAN-TOM/jianmu/releases/latest) and choose `jianmu-<version>.zip`. Skip **Source code (zip)**. |
| The card is missing | In **Settings → Video page**, turn on **Show the summary card beside the video**. Select **Jianmu** to expand a collapsed card. If you only have the side panel, find your version in **Settings → About** and check the [changelog](../CHANGELOG.md). Some features in the [main branch guide](../README.en.md#getting-started) may not be in your release yet. |
| Bilibili shows the title but no subtitles | Sign in to Bilibili, return to the video and choose **Subtitles → Load subtitles** in the card. If there are no usable subtitles, try **Creator's chapters** when available, or **Import subtitles** to open your SRT or VTT file. Keep the original file. Backups exclude imported subtitles. |
| There’s no button to load YouTube subtitles | Choose **Turn on for YouTube** in Settings or the side panel and grant access. Return to the video and choose **Subtitles → Load subtitles** in the card. If subtitles are already there, start reading. If you see **Check connection** in the side panel, try that before refreshing the page. |
| I get a timing warning when importing subtitles | Check the video, part number, filename and subtitle times. Choose **Cancel** to keep the existing subtitles if you’re unsure. Only choose **Import anyway** or **Replace anyway** if the file belongs to this video. |
| Subtitles stop following playback | The subtitles stop following playback when you scroll. Clear the search box. If the subtitles still don’t follow playback, select **Back to current line**. Your playback position stays the same. |
| How do I scroll the page again? | Move your pointer outside the card to scroll the page. To return to the start of the card, select **Back to top**. |
| Subtitles work but I can’t generate an overview | Check the provider, model, API key and data consent in Settings. Save and grant access to the provider’s domain if prompted. Return to the video and select **Overview → Generate overview**. Your provider may charge for this step. |
| Jianmu can’t verify my data after an update | Keep your current Chrome profile. Follow the instructions in Settings to export readable data first. Avoid uninstalling, downgrading or clearing data. See the [update guide](../README.en.md#update-without-losing-your-data). |

## Verify the package

Put the zip and `.sha256` files from the same release in an empty folder. Keep their original names. Open a terminal in that folder and run the command for your system.

| System | Command | What to look for |
| --- | --- | --- |
| macOS | `shasum -a 256 -c jianmu-*.zip.sha256` | The filename followed by `OK`. |
| Linux | `sha256sum -c jianmu-*.zip.sha256` | The filename followed by `OK`. |
| Windows PowerShell | `(Get-FileHash .\jianmu-*.zip -Algorithm SHA256).Hash` | Check that the result matches the first 64 characters in the `.sha256` file, ignoring case. |

If verification fails, stop before installing and download both files again from the same release.

## Still stuck?

In **Settings → About**, select the copy button beside the version to get the version and build ID. Use the [issue forms](https://github.com/TIAN-TOM/jianmu/issues/new/choose) to describe your steps, the expected result and what happened. For keyboard or screen reader issues, tell us which control you got stuck on.

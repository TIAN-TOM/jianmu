# 简幕常见问题

[English](#jianmu-help) · [安装和更新](../README.md#安装和更新) · [隐私和费用](../README.md#隐私和费用)

**遇到安全问题请[私下报告](https://github.com/TIAN-TOM/jianmu/security/advisories/new)。** 公开讨论中请隐去密钥、Cookie、账号和私人内容。不要上传备份、完整请求记录或未打码的截图。

| 遇到的情况 | 可以怎么做 |
| --- | --- |
| Chrome 提示找不到清单 | 选择打开后就能看到 `manifest.json` 的那一层文件夹。若只有 `manifest.template.json`，请回到 [Releases](https://github.com/TIAN-TOM/jianmu/releases/latest)，点击 `jianmu-<版本>.zip`，跳过 **Source code (zip)**。 |
| B 站只有标题，没有字幕 | 登录 B 站后回到视频页。如果「精读」里还没有字幕，点「重试」。视频没有可读字幕时，可以点「导入字幕文件」，选择自己的 SRT 或 VTT 文件。请保留原件，备份不含导入的字幕文件。 |
| YouTube 上找不到读取按钮 | 在侧边栏或设置里点「在 YouTube 上启用」并授权。打开视频，在「精读」里点「读取字幕」。如有「检查连接」按钮，先点它，仍未连上再刷新视频页。已有字幕时可直接阅读。 |
| 字幕不再跟着播放 | 手动滚动会暂停跟随。清空搜索框后，若还没跟上，点「回到当前句」，播放位置不变。 |
| 能读字幕，无法生成概览 | 在设置里检查服务商、模型、密钥和数据同意，保存时按提示授权服务商域名。回到视频页，选「速读」并点「生成概览」。这一步可能产生费用。 |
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

在「设置 → 关于」点版本旁的复制按钮，即可取得版本和构建号。打开[问题表单](https://github.com/TIAN-TOM/jianmu/issues/new/choose)，写明操作步骤、预期结果和实际情况。遇到键盘或读屏问题时，请说明在哪个控件停了下来。

---

# Jianmu help

[简体中文](#简幕常见问题) · [Install and update](../README.en.md#install-and-update) · [Privacy and costs](../README.en.md#privacy-and-costs)

**[Report security issues privately](https://github.com/TIAN-TOM/jianmu/security/advisories/new).** Remove credentials, cookies, account details and private content from public posts. Keep backups, full request logs and unredacted screenshots off GitHub.

| Problem | What to try |
| --- | --- |
| Chrome can’t find the manifest | Select the folder that contains `manifest.json` at the top level. If you only see `manifest.template.json`, go back to [Releases](https://github.com/TIAN-TOM/jianmu/releases/latest) and choose `jianmu-<version>.zip`. Skip **Source code (zip)**. |
| Bilibili shows the title but no subtitles | Sign in to Bilibili and return to the video. If **Study** still shows no subtitles, choose **Try again**. If there are no readable subtitles, choose **Import subtitle file** and select your own SRT or VTT file. Keep the original file as backups exclude imported subtitles. |
| There’s no button to read YouTube subtitles | Choose **Turn on for YouTube** in the side panel or Settings and grant access. Open a video and choose **Study → Read subtitles**. If you see **Check connection**, try that first. Refresh the video page if it still won’t connect. You can read any subtitles already shown. |
| Subtitles stop following playback | Scrolling manually pauses the follow feature. Clear the search box. If the subtitles still don’t follow playback, select **Back to current line**. Your playback position stays the same. |
| Subtitles work but I can’t generate an overview | Check the provider, model, API key and data consent in Settings. Save and grant access to the provider’s domain if prompted. Back on the video page, choose **Skim → Generate overview**. Your provider may charge for this step. |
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

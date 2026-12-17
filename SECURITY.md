# 安全策略

[English](#security-policy)

目前维护最新发布的版本和 `main` 分支。旧版本不单独修补，请先更新到最新版再报告。

## 报告漏洞

请通过 GitHub 提交[私密漏洞报告](https://github.com/TIAN-TOM/jianmu/security/advisories/new)。请勿在公开 issue 或 PR 中描述漏洞细节。

请说明影响、复现步骤和 Chrome 版本。如能打开简幕设置，可在「关于」里复制版本和构建号，便于定位问题。复现时请使用自造数据。简幕由个人维护，会尽力跟进，无法承诺固定的响应时间。

## 范围

我们尤其关注以下问题。

- 网页、内容脚本、日志、错误提示、导出的备份或浏览器同步中出现 API 密钥。密钥被发到用户配置以外的地址，或在用户没有选择记住时被写入磁盘。
- 网页冒充用户触发计费操作，或绕过启用确认和数据同意。
- 扩展页面或内容脚本将不可信的页面内容当作代码执行。
- 字幕、笔记等内容被发送给用户选择以外的服务。

视频平台或用户选用的模型服务自身的问题，请直接报告给相应服务商。

## 请保护个人信息

即使是私密报告，也请隐去 API 密钥、Cookie、其他凭证和私人内容。请勿上传真实备份、完整请求记录或未脱敏的截图。

---

# Security policy

[简体中文](#安全策略)

Fixes go into the latest release and the `main` branch. Older versions aren’t patched, so please update before reporting an issue.

## Report a vulnerability

Submit a [private vulnerability report](https://github.com/TIAN-TOM/jianmu/security/advisories/new) on GitHub. Keep vulnerability details out of public issues and pull requests.

Describe the impact, the steps to reproduce the issue and your Chrome version. If you can open Jianmu, copy the version and build ID from **Settings → About**. Use sample data to reproduce the issue. One person maintains Jianmu and will follow up as time allows. There’s no guaranteed response time.

## Scope

We’re particularly interested in the following issues.

- An API key appears on a web page, in a content script, log, error message or exported backup, or in browser sync. A key reaches an address the user didn’t configure or is saved to disk without the user choosing to remember it.
- A website triggers a paid operation on the user’s behalf or bypasses activation or consent to send data.
- An extension page or content script executes untrusted page content as code.
- Subtitles, notes or other data reach a service the user didn’t select.

For issues in a video platform or model service itself, please contact the provider directly.

## Protect personal information

Even in private reports, remove API keys, cookies, other credentials and private content. Leave out personal backups, full request logs and unredacted screenshots.

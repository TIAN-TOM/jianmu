# 简幕隐私政策 · Jianmu Privacy Policy

> 正文按哔哩哔哩（下称 B 站）来写，YouTube 单列在「YouTube」一节。
>
> The main text covers Bilibili. YouTube has its own section below.

[中文](#中文) · [English](#english)

## 中文

### 从 0.1.0 升级到 0.1.1 前，请注意

- **请先确认能重新取得或换发 API 密钥。** 如果你在 0.1.0 选择过记住密钥，升级会移除旧版保存的明文副本，不会自动转为加密保存。备份不含密钥。如果你已升级，继续使用需要密钥的服务时，请重新填写或向服务商换发密钥。
- 0.1.1 会在本机自动加密学习资料，无需另设密码。迁移期间请勿卸载扩展或清除数据。旧副本在核验完成前可能仍是明文。
- 建议升级前导出学习资料备份，并单独保留导入的字幕原件。**导出文件未加密，请妥善保管。**

本文同时说明两个版本的行为。请在简幕设置的「关于」中查看你安装的版本。

### 概要

- 简幕是一个 Chrome 扩展，无需注册简幕账号。简幕不投放广告，不做行为统计或崩溃上报。开发者不运营接收扩展使用数据的服务器，也不会通过扩展收到你的观看记录、学习资料或 API 密钥。
- 资料保存在当前设备的 Chrome 个人资料中。0.1.1 会自动加密学习资料，但能使用这份完整浏览器资料的人仍可能读到内容。导出文件未加密。
- 启用简幕和同意向模型服务发送内容是两步。只有你另行同意数据说明后，简幕才会将相应功能所需的内容直接发到你选择的服务地址。部分服务会继续转发请求。
- **记笔记后的自动润色可能产生费用。**「打开时生成概览」默认关闭。开启后，后台标签页和开启时已经打开的标签页也可能自动生成概览并产生费用。
- YouTube 支持默认关闭，需要你另行授权。部分 B 站功能需要登录 B 站。
- 你可以在设置中撤回同意、导出备份或清除本机数据。备份不含 API 密钥、设置、导入的字幕原件或个人评分。

### 数据从哪来

- **B 站**提供播放状态。简幕会根据你使用的功能向 B 站请求视频信息、字幕、官方总结或稍后再看列表。读取字幕、官方总结或稍后再看列表前，简幕会先检查 B 站登录状态。未登录时仍可读取公开视频信息和播放状态，也可以使用本机已有的资料和导入的字幕。
- 没有字幕轨或读取字幕失败时，简幕可能改用官方总结附带的 AI 字幕，并标明来源。确认是付费或充电专属的视频会跳过。无法判断时，简幕仍可能读取字幕和视频信息。简幕不下载音频或视频。
- **你自己**：你输入的问题、选中的文字、记的笔记，导入的字幕文件和备份文件，填的 API 密钥和各项设置。
- **模型服务**：服务商返回的概览、结论、译文、回答和解释。

### 在本机读取什么

首次安装后，简幕会先在侧边栏或设置页说明读取范围。你点「启用简幕」后，它才会开始读取视频数据。具体内容取决于你使用的功能。

- 当前标签页中简幕有权访问的地址和标题，用于识别视频和跟随页面切换。视频信息还包括 UP 主、时长、简介，以及用于识别视频和频道的编号。
- 字幕。
- B 站官方总结和 UP 主分段。
- 观看状态：播放、暂停、累计播放时长。
- B 站登录状态：只看是否已登录，见下一节。
- 用「本窗口全部生成」时，当前窗口里已授权网站的标签页的地址和标题。
- 启用「打开时生成概览」以后，已授权网站各标签页的地址，用来认出打开的视频，包括在后台打开、还没切过去看的。
- 在速览页点读取时，你的 B 站稍后再看列表，以及每个视频看到了哪里。速览页显示这份列表时，会从 B 站的图片服务器加载封面图。
- 你点播放器上「解释当前画面」的图标，或者侧边栏里的按钮时，视频当前的一帧画面。只截视频本身，不截整个网页。加密播放（比如番剧、电影）、确认是付费的视频、正在播广告、视频页不在前台时不截。确认不了是不是付费的照截。

这些内容用来在侧边栏和播放页卡片里显示，按时长、频道和播放情况选速读或精读，以及作为之后生成概览和回答问题的材料。

启用简幕后，简幕可以从视频网站获取资料并在本机处理。向模型服务发送内容需要你另行同意。

### Cookie 和登录状态

- **简幕不读取 Cookie 的值。** 简幕没有申请读取 Cookie 的权限。它根据 B 站返回的登录状态判断你是否已登录，不会把 B 站的 Cookie 发给模型服务。
- **浏览器会按网站规则附带登录凭证。** 向 B 站请求视频信息、字幕列表、官方总结和稍后再看列表时，浏览器可以随请求向 B 站发送登录 Cookie。获取字幕文件时，简幕要求浏览器不携带这些凭证。

### 什么时候发给模型服务

在设置页「AI 服务」中勾选同意，或在「打开时生成概览」中点「同意并打开」后，简幕才能请求模型服务。未同意时，连获取模型列表和测试连接也不会发起。撤回同意后，简幕会停止发送新的模型请求。已经发出的请求仍可能完成并产生费用。

**会发送的内容**，只发当前功能用得到的：

- 字幕文本、相关时间点和语言信息。文本可包括你导入的字幕、官方总结附带的 AI 字幕，以及解释所选文字时需要的字幕上下文。
- 你选中的文字
- 你的问题
- 视频标题和时长
- UP 主名和简介
- 「从官方总结提炼要点」和速览写结论时用到的 B 站官方总结
- 提炼核心结论时，这次已经生成的章节标题、摘要和金句
- 使用「解释当前画面」时，简幕会把视频当前的一帧、画面时间点、视频标题和可用的附近字幕发给你为这项功能选择的模型。
- 如果你为所选服务配置了 API 密钥，简幕会随请求发送密钥，供该服务验证身份。使用不需要密钥的本机服务并留空密钥时，请求不带密钥。

**用来做什么**：翻译、整理字幕（补标点、改明显的同音错字）、概览、核心结论、划词解释、笔记润色、问答、速览时提炼核心结论，以及解释当前画面。

**什么时候发**：

- 你点「生成概览」、提问、点「解释」或「解释当前画面」时，简幕会发送相应功能所需的内容。翻译和整理字幕开始后会在后台分批发送，关闭侧边栏也会继续，直到完成、你点停止、视频标签页切换到其他视频或关闭。
- **记笔记时可能自动润色并产生费用。** 你在播放页点记笔记按钮、按 N 键，或在侧边栏点「存笔记」时，如果没有现成的笔记正文，简幕会尝试从当前位置的字幕生成笔记。只有你已同意数据说明、模型服务可用且能取得字幕时，保存后才可能请求模型润色。直接保存已有文字不会触发润色。
- 润色时会发送视频标题和最多 21 条字幕（当前 1 条、前面最多 8 条、后面最多 12 条）。播放页按钮和 N 键共用每分钟最多 6 次的润色限制，超出时仍保存未润色的笔记。此限制不适用于侧边栏。YouTube 上只使用本机已有的字幕，详见「YouTube」一节。
- 使用「本窗口全部生成」或在速览中批量提炼结论时，你先确认数量。关闭侧边栏后，「本窗口全部生成」仍会继续。关闭所有相关速览页后，速览不再开始处理新条目，但已发出的请求仍可能完成。批量生成最多同时进行 6 个模型请求。
- 简幕要知道画面解释的模型能不能看图。认不出这个模型、服务拒收了画面，或者你在设置页点「检测能不能看图」时，会发一张 64×64 的红色小图问它是什么颜色（不是视频画面），答得出才算能看。
- **「打开时生成概览」默认关闭。开启后，即使你还没看视频，也可能发送内容并产生费用。** 你需要先同意数据说明。B 站和已启用的 YouTube 上，超过设定时长的视频会排队生成概览和核心结论，包括后台标签页和你开启开关时已经打开的标签页。简幕会把字幕、视频标题和时长、UP 主名或频道名及简介发送给你选择的模型服务。
- 时长门槛默认是 10 分钟，可设为 0 到 180 分钟。暂时无法判断时长时，简幕可能先读取字幕再判断。正在看的视频优先，同时最多自动生成 2 个视频的概览，10 分钟内最多 40 个。已有概览的视频会跳过，每个视频在一次浏览器会话中最多自动尝试一次。一个视频可能需要多次模型请求。外文字幕不会自动翻译。
- 额度用完、密钥被拒或本机服务拒绝扩展请求时，自动生成会暂停。你可以点「恢复」、关闭后重新开启开关，或手动成功生成一次概览来恢复。0.1.0 在密钥被拒后保存新密钥或地址也会恢复。**0.1.1 仅解锁或重新填写密钥不会解除暂停，也不会因此补发已打开的视频。** 暂停记录只在当前浏览器会话有效。重启浏览器、重新加载或更新扩展后，简幕会按当时的开关、授权及服务可用状态重新判断。

**不会发给模型服务的内容**包括 B 站的 Cookie、其他网站登录凭证和平台返回的字幕文件地址。

### 接收方

- 简幕只把模型请求发到你在设置页选择的服务地址。你可以选预设服务，也可以填自定义地址。简幕要求使用 HTTPS，只有本机地址（localhost、127.0.0.1）可以使用 HTTP。请求先到本机服务后，该服务是否继续转发，取决于它的配置和你选择的模型。
- 简幕没有接收这些请求的开发者服务器。模型请求不经过开发者。
- 带密钥的请求遇到跳转不会跟过去，免得密钥被转到别的地址。
- 服务商怎么保存、使用这些内容，比如会不会拿去训练模型、存多久，以它的隐私政策、服务条款和你账户里的设置为准。有的服务商在隐私政策里写明，通过 API 发来的内容另按 API 或商业服务条款处理，用之前值得一起看看。
- 用「自定义」地址时，请自己去看那家服务的隐私政策。

下列隐私政策按服务商英文名排列，方便查找。

- 阿里云百炼（通义千问）：<https://terms.aliyun.com/legal-agreement/terms/suit_bu1_ali_cloud/suit_bu1_ali_cloud202107091605_49213.html>
- Anthropic Claude：<https://www.anthropic.com/legal/privacy>
- DeepSeek：<https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html>
- Google Gemini：<https://policies.google.com/privacy>
- 月之暗面 Kimi：<https://platform.kimi.com/docs/agreement/userprivacy>
- Ollama（本机）：请求发到你这台电脑上的 Ollama。按 Ollama 的说明，用本机的模型时内容留在这台电脑上；选了 Ollama 的云端模型时，内容会交给 Ollama 处理：<https://ollama.com/privacy>
- OpenAI：<https://openai.com/policies/row-privacy-policy/>
- OpenRouter：<https://openrouter.ai/privacy>。OpenRouter 会把请求转给它背后的模型服务商，那些服务商的政策也适用。
- 硅基流动 SiliconFlow：<https://docs.siliconflow.cn/cn/legals/privacy-policy>
- 智谱 GLM：<https://docs.bigmodel.cn/cn/terms/privacy-policy>

### 本机存什么、存多久

简幕把资料保存在这台电脑的 Chrome 个人资料中，不通过浏览器账号同步。通行密钥提供方的同步方式见「API 密钥」。

**0.1.1 的本机加密**

- 简幕用 AES-256-GCM 自动加密笔记、概览、问答、译文、导入的字幕、频道模式、个人评分、视频缓存、稍后再看列表及其官方总结，也加密这些资料的检索索引。普通设置、模型能力记录和会话状态不在这套加密范围内。
- 在设置中保存自定义服务地址时，简幕用独立的本机密钥加密该地址。升级时仅在加密和读回成功后替换旧地址。模型能力与看图能力缓存使用地址相关的摘要值作为索引。浏览器仍会记录已授权的网站。
- 学习资料及其加密和校验密钥保存在同一份 Chrome 个人资料中。简幕生成的这两把密钥不可导出。你无需另设密码。能使用这份完整浏览器资料的人仍可能读到内容。锁定 API 密钥只限制模型服务，学习资料仍能打开。
- 0.1.0 没有给这些资料另加密。升级后简幕分批复制并加密旧记录，通常等下次启动浏览器复核后才清理已核对的旧副本。迁移期间旧副本可能仍是明文。如果个别旧记录无法解析，简幕会继续复制能核验的记录，保留原件并提示异常。部分导出会跳过无法完整还原的记录。可在设置页查看进度。若无法验证资料，请先保留当前浏览器资料，避免卸载、降级或清除数据。

- **长期保存，直到你删掉**：概览和核心结论、问答、笔记、译文、导入的字幕、按频道记住的模式、设置。
- **个人评分**只在你主动给视频打分后记录。简幕在本机保留最近评过的 500 个视频的星级、视频标识的摘要值，以及能识别出的频道标识摘要值和视频类型。同一视频改分会替换原记录。简幕用这些记录在本机按频道和类型调整后续推荐分，保留模型原分。评分记录不会上传，也不会发给模型服务。
- **缓存**：字幕、视频信息、B 站官方总结和 UP 主分段最多留 500 个视频，超过 90 天或超出条数的，在下次存新内容时删掉。速览读到的稍后再看列表和官方总结、各个模型能做什么（比如能不能看图）、画面解释的模型能不能看图的检测结果，过了有效期就不再使用，但要等重新读取或你清除缓存时才从存储里删掉。字幕文件的地址不存。
- **只留到浏览器关闭**：正在看的视频用哪个模式、播放了多久，「打开时生成概览」试过哪些视频，最近几次画面解释的文字（超过半小时就不再显示，下次打开侧边栏或解释画面时删掉），每项功能最近一次模型请求用了多少 token，以及本次使用或解锁后的 API 密钥（见「API 密钥」一节）。B 站限流以后要等多久，也只留到浏览器关闭。
- **不保留视频帧**。简幕仅在处理这次画面解释时使用截图，不把图片写进学习资料、缓存或备份。模型服务如何处理收到的图片，见「接收方」。

### 删除和备份

你可以在播放页卡片或侧边栏撤销单个视频的评分，也可以在设置页清空个人评分和推荐偏好。清除缓存会保留评分，清除全部数据会删除评分。个人评分不进备份。

- **清除缓存**（设置页）：删掉上面说的缓存，以及各项功能最近一次请求的用量。概览、问答、笔记、译文、导入的字幕、设置和密钥都留着。
- **删除全部笔记**会删除当前 Chrome 个人资料中所有视频的笔记，保留概览、问答、译文、导入的字幕、设置和密钥。需要保留的笔记请先导出。之后恢复旧备份，备份中的笔记会回来。
- **清除全部数据**完成后，当前 Chrome 个人资料中的学习记录、评分、缓存、设置、简幕保存的 API 密钥、启用确认和数据同意都会清除。重新使用时需要再次启用简幕，向模型发送内容前还要重新同意。0.1.1 若提示清除中断，请按设置页的提示处理，并确认清除已经完成。
- 清除后，B 站限流的等待时间和已打开侧边栏的窗口编号可留到会话结束。设置修订号会更新，外观恢复默认。后续访问可能为新的空数据库生成密钥。这些操作不会恢复旧资料。
- **清除范围仅限简幕管理的本机数据。** 浏览器已授予的网站权限、下载的文件、密码管理器里的通行密钥和第三方已收到的数据不会随之删除，服务商的 API 密钥也不会被撤销。若仍保留 YouTube 授权，重新启用简幕后即可继续在 YouTube 运行。你可以在 Chrome 扩展详情中关闭网站访问权限。
- **一条一条删**：笔记和问答可以在侧边栏里单独删。
- **卸载扩展**：Chrome 会删掉扩展存在这台电脑上的数据。
- 删除后，简幕不再通过正常功能提供这些记录。浏览器存储文件或系统备份可能仍留有旧内容，简幕无法保证从磁盘上彻底擦除。
- **导出备份**（设置页）：备份文件里有笔记、概览、问答，以及译文和整理后的字幕，没有 API 密钥、设置、缓存、导入的字幕和按频道记住的模式。文件由浏览器下载到你的电脑上，由你自己保管。里面有你的笔记和问答，分享前留意。恢复备份只在本机合并。
- 0.1.1 的本机加密不延伸到导出文件。JSON 备份、Markdown 笔记及字幕文件都是明文。导出可读资料时，请核对未导出的条数。原始字幕文件要单独保管。

### 权限

| 权限 | 用来做什么 |
| --- | --- |
| `sidePanel` | 显示侧边栏 |
| `storage` | 在本机保存资料和设置 |
| `scripting` | 启用后向已打开的匹配视频页添加扩展自带的脚本。你授权 YouTube 后，也用它注册 YouTube 脚本，详见末尾的 YouTube 一节。 |
| `contextMenus` | 在工具栏图标的右键菜单里加简幕自己的几项 |
| 访问 B 站的网页、接口和存放字幕文件的域名 | 在 B 站视频页放播放页卡片、笔记按钮和「解释当前画面」的图标，读播放状态，点那个图标时读视频当前的一帧；读视频信息、字幕、官方总结和稍后再看 |
| 可选的网站访问权限 | 为支持自定义模型服务，清单列出 `https://*/*`、`http://localhost/*` 和 `http://127.0.0.1/*`。保存设置或使用先保存再执行的功能时，简幕只会为所选服务地址申请访问权限。启用 YouTube 时单独申请该站权限。 |

换用其他模型服务并保存成功后，简幕会尝试收回旧服务地址的授权。浏览器拒绝收回、新旧授权范围重叠，或授权后保存设置失败时，可能保留额外的授权。简幕会在下次成功保存服务设置时再尝试清理。你可以在 Chrome 的扩展详情中检查和管理网站访问权限。

简幕不申请 `tabs`、`activeTab`、`cookies`、`downloads`、`debugger`、`tabCapture`、`desktopCapture` 或麦克风权限。它不会一次申请访问所有网站。标签页地址和标题的可见范围取决于浏览器授予的网站权限。

### API 密钥

**0.1.1**

- 默认只在当前浏览器会话使用。重启浏览器、停用、重新加载或更新扩展后，需要重新填写密钥或验证身份解锁。关闭单个窗口不一定结束会话。同一 Chrome 个人资料的普通窗口共用解锁状态。
- 选择「使用通行密钥加密保存」后，简幕通过浏览器请求身份验证。凭据提供方返回的伪随机函数（PRF）结果用于派生加密密钥。简幕用 AES-GCM 保护 API 密钥，本机保存密文、随机参数、服务绑定和凭据标识。简幕不取得指纹或人脸数据，不向开发者上传密钥、密文或凭据。
- 系统或密码管理器可能按账户设置同步通行密钥。简幕不会借此同步你的 API 密钥。若提供方不支持所需的加密功能，你仍可选择仅本次使用。创建通行密钥后才发现无法使用时，密码管理器中可能留有本次创建的凭据。你可以核对提示中的名称后自行删除它。
- 锁定会移除会话中的密钥、停止排队和重试，并尝试中止已发请求。已发送的内容无法撤回，已发请求仍可能计费。开启自动生成后，解锁或重填密钥不会补发当时已打开的视频。为此简幕会在会话内暂记标签页编号和已授权的视频标识。只解锁不会调用模型。点击明确包含提问或生成的解锁按钮时，在验证完成且原视频等条件未改变后才执行指定操作。
- 从 0.1.0 升级前，请确认能重新取得或换发密钥。升级会移除旧明文副本。删除密钥或清除全部数据会删除简幕保存的密文和会话密钥，不会撤销服务商的密钥，也不会删除密码管理器里的通行密钥。旧磁盘记录或备份仍可能残留，担心泄露时请在服务商处换发。无法解锁可用新 API 密钥重新配置。学习资料备份不含密钥或密文。

**0.1.0**

- 默认只存在本次浏览器会话里，不写入磁盘。重启浏览器，或者扩展停用、重新加载、更新以后，要重新填。
- 在设置页勾选「在这台电脑上记住密钥」并保存以后，密钥会存进这台电脑的扩展存储，重启浏览器后还能用。**这份本机副本没有加密。** 能读这台电脑浏览器数据的程序或人，可能拿到它，共用电脑上别开。简幕会先把这份存储限制成只有扩展自己的页面和后台能读，限制不成就不记住。这项限制只挡住简幕放在网页里运行的页面脚本，不等于加密。
- 取消勾选、点「清除密钥」或「清除全部数据」，简幕会删掉本机那份。但删掉以后，浏览器的存储文件里**仍可能残留旧密钥的明文**。卸载扩展时 Chrome 会删掉扩展的数据，这也不是安全擦除，系统备份里的副本也不受影响。担心泄露的话，请到服务商后台撤销这把密钥。
- 换服务商，或者把地址换到别的域名并保存，原来的密钥会被移除，记住的选项也会关掉。
- 不管哪种方式，密钥都不进网页、页面脚本、日志、报错和备份，不随浏览器同步，只随请求发到它绑定的服务商地址。

### 简幕不做的事

- 不投放广告，不做用户行为统计或崩溃上报，不加载远程代码。设置页显示的模型用量记录保存在本次浏览器会话中。
- 不在 B 站上替你改任何东西：不点赞、不评论、不改稍后再看列表。
- 简幕不出售你的资料。模型请求由扩展直接发给你选择的服务，开发者不经手。部分服务会把请求转发给其他模型提供方，详见「接收方」。

### Chrome 应用商店的用户数据政策

简幕对读到的内容的使用，遵守 [Chrome 应用商店的用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/limited-use)，包括其中的「有限使用」（Limited Use）要求：

- 只用来提供这份政策里写的功能。
- 简幕会向视频网站请求提供功能所需的资料。只有你同意数据说明后，简幕才会把模型功能需要的内容发往你选的服务地址。
- 不用于广告，不出售。
- 扩展不会把这些内容发给开发者。所选模型服务如何处理收到的资料，见「接收方」。

### 这份政策的变更

改动记录留在本仓库的提交历史里。发给模型服务的内容、用途、接收方或发送方式，超出你原来同意的范围时，简幕会在界面里列出新增的部分，等你重新同意以后才继续发送。读取的内容有实质变化时，也会请你重新确认启用。

### 联系方式

- 问题和建议：到本仓库的 [Issues](https://github.com/TIAN-TOM/jianmu/issues) 页面提。issue 是公开的，别在里面贴 API 密钥、Cookie 或其他个人信息。
- 邮箱：<tiantom.dev@gmail.com>
- 安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告。

### 存储明细

下表按用途列出 IndexedDB 数据库 `jianmu` 中的资料。0.1.0 以这些名称分表存储。0.1.1 将加密记录写进 `studyRows`，加密索引写进 `studyIndex`，密钥保存在 `studyKeys`，迁移进度、校验信息、清除任务和自定义地址密钥保存在 `studyState`。分项清除同时处理相关记录、索引和旧副本。清除全部数据会清掉这四张表中的资料和密钥。

| 名称 | 存什么 | 清除缓存 | 清除全部数据 | 进备份 |
| --- | --- | --- | --- | --- |
| `notes` | 笔记 | 留 | 删 | 是 |
| `overviews` | 概览和核心结论 | 留 | 删 | 是 |
| `qa` | 问答 | 留 | 删 | 是 |
| `translations` | 译文和整理后的字幕 | 留 | 删 | 是 |
| `imports` | 导入的字幕 | 留 | 删 | 否 |
| `channels` | 按频道记住的模式 | 留 | 删 | 否 |
| `cache` | 字幕、视频信息、官方总结和 UP 主分段的缓存 | 删 | 删 | 否 |

0.1.1 也将下表中的 `jianmu_triage` 和 `jianmu_ratings` 迁入加密数据库。本机的 `jianmu_study_installation` 是用于核对数据库的随机标识，清除全部数据时移除。`jianmu_study_clear` 是兼容旧清除任务的标记，任务完成时移除。这些内部记录不进备份。

扩展存储里的键，都不进备份。「本机」写在磁盘上；「会话」只在内存里，浏览器关闭，或者扩展停用、重新加载、更新时清空：

| 名称 | 存什么 | 在哪 | 清除缓存 | 清除全部数据 |
| --- | --- | --- | --- | --- |
| `jianmu_settings` | 设置，不含密钥；包括启用确认和数据同意 | 本机 | 留 | 删 |
| `jianmu_api_key` | 本次使用或解锁后的 API 密钥 | 会话 | 留 | 删 |
| `jianmu_api_key_encrypted_v1` | 0.1.1 的密钥密文和解密所需的公开参数 | 本机 | 留 | 删 |
| `jianmu_key_epoch` | 使旧请求失效的随机版本标识 | 本机 | 留 | 删 |
| `jianmu_auto_skipped_tabs` | 恢复密钥时跳过的标签页编号和视频标识 | 会话 | 留 | 删 |
| `jianmu_api_key_local` | 0.1.0 记住的明文密钥，0.1.1 升级时移除 | 本机 | 留 | 删 |
| `jianmu_triage` | 速览读到的稍后再看列表和官方总结 | 本机 | 删 | 删 |
| `jianmu_ratings` | 最近 500 个主动评分的视频的星级、视频和频道标识摘要值、识别到的视频类型 | 本机 | 留 | 删 |
| `jianmu_model_caps` | 各个模型能做什么 | 本机 | 删 | 删 |
| `jianmu_relaxed_params` | 模型服务不接受某些请求参数时的记录 | 会话 | 删 | 删 |
| `jianmu_usage` | 每项功能最近一次模型请求的用量：服务回报的输入、输出、思考和合计的 token 数，加上当时的模型名和推理档位，没有请求和回复的内容 | 会话 | 删 | 删 |
| `jianmu_image_probe` | 画面解释的模型能不能看图 | 本机 | 删 | 删 |
| `jianmu_frame_results` | 最近几次画面解释的文字，没有截图；超过半小时不再显示，下次用到时删掉 | 会话 | 删 | 删 |
| `jianmu_transcript_modes` | 最近 50 个手动选过字幕显示方式的视频编号和所选方式 | 会话 | 留 | 删 |
| `jianmu_watch_sessions` | 每个标签页正在看的视频，它的时长和频道、用哪个模式、播放了多久、卡片展开没有 | 会话 | 留 | 删 |
| `jianmu_auto_ledger` | 「打开时生成概览」试过哪些视频、最近几次的时间、暂停的原因，以及读到过的视频时长（最多 1000 个）、读不成的视频和要等到什么时候再读 | 会话 | 留 | 删 |
| `jianmu_settings_revision` | 设置的修订号，是个随机值，防止过时的设置页写回旧设置 | 本机 | 留 | 换成新值 |
| `jianmu_appearance` | 外观设置的副本，页面打开时先用它，免得闪一下 | 页面的本地存储 | 留 | 恢复默认 |
| `jianmu_site_backoff` | B 站限流以后要等多久，只有站点、到期时间和次数 | 会话 | 留 | 留 |
| `jianmu_open_panels` | 哪些窗口开着简幕的侧边栏，只有窗口编号；同一窗口里的播放页卡片据此让位收起 | 会话 | 留 | 留 |
| `jianmu_self_reload` | 覆盖新版以后简幕自己重新加载过几次，只有新版的构建标识、次数和时间，防止文件没换全时来回重载 | 本机 | 留 | 删 |

### YouTube

上面各节按 B 站写，简幕在 YouTube 上不同的地方是这些：

- **怎么启用**：装好以后简幕不碰 YouTube。你在侧边栏或设置页点「在 YouTube 上启用」，浏览器会问你是否允许简幕访问 `www.youtube.com`，允许以后简幕才在 YouTube 的页面上运行。设置页可以停用，停用就是收回这项授权，已经开着的 YouTube 页面里简幕会撤下，本机存的笔记和概览不删。
- **读什么**：启用以后，在 YouTube 观看页上读取视频和频道标识、标题、频道名、时长、简介和观看状态。字幕在你点「读取字幕」，或者卡片、侧边栏上的「生成概览」时读；启用「打开时生成概览」以后，打开超过设定时长的视频也会读；用「本窗口全部生成」时，确认以后逐个读本窗口里的 YouTube 视频。读的是页面上文字稿里已经显示的内容；页面上没有文字稿的视频，改读播放器自己取回来的那条字幕（见下面「没有文字稿时」）。为了标出是哪种语言、是不是自动生成的，同时读播放器在页面上已有的字幕轨列表（每条轨的语言、名字和是不是自动生成），用来认出读到的字幕是哪一条；认不出时标成「来源未确认」。本机还没有这个视频的字幕时，展开的播放页卡片也会看一眼这份列表，好告诉你视频有没有字幕，这一步不用你点，也不读字幕正文。两处都不读字幕的地址。
- **替你点开文字稿**：读字幕时文字稿面板没开的话，简幕替你点一下视频简介里打开文字稿的按钮；面板开着但停在章节那一页时，替你点文字稿那一页。只点这一下，点开以后字幕是页面自己取的。卡片和侧边栏上的「生成概览」、「打开时生成概览」和「本窗口全部生成」点开的，读完替你点收起按钮关上；你自己开着的不关。正在播广告、文字稿的搜索框里有字时不替你点开。
- **没有文字稿时**：有的视频播放器里有字幕，页面上却没有文字稿，这时简幕改用播放器自己取回来的字幕。页面里那一小段脚本看着播放器取字幕的请求，把最近取回的两份字幕留在这个页面的内存里，除了字幕正文只记下是哪个视频、哪种语言、是不是自动生成、是不是机器翻译和译成哪种语言；请求的地址和别的参数不存，也不自己发请求，页面关掉或刷新就没了。这段脚本只在你启用简幕以后才装进页面，装上以后页面一打开就开始留；清除全部数据以后，新打开的页面里不再装，已经开着的页面里由简幕的内容脚本叫它清掉、停下。只有页面上没有文字稿、要读字幕时，简幕才拿这个视频最近的那一份来用，用上的字幕和文字稿读到的一样进缓存。还没取回、字幕又关着时，简幕替你点一下播放器上的字幕按钮，等播放器取回来，读完再点一下关上；你自己开着的不关。正在播广告、播放器标着没有字幕时不点。简幕不选字幕语言，用的是播放器最近取回的那一条，播放器自己选了机器翻译的也照用，记下的语言按译成的那种。
- **解释当前画面**。你在前台视频页或侧边栏点击「解释当前画面」时，简幕会将当前视频帧、对应时间点和标题发送给选定的模型。如果本机已有可用字幕，还会附上附近几句。没有本机字幕时，不会为了这次解释去打开文字稿，标题可以取自标签页。简幕不保存截图。正在播广告、加密播放或视频页不在前台时不截取画面。
- **读取字幕时的限制**。简幕不自行向 YouTube 请求字幕，不读取 Cookie，不滚动页面或切换字幕语言。点击文字稿入口或切换字幕开关可能使 YouTube 播放器自行加载内容。没有文字稿时，如果播放器已选用机器翻译字幕，简幕可能使用播放器取回的这一份。
- **笔记和模型请求**。如果笔记没有现成的正文，简幕只查本机已缓存或暂存在内存中的字幕。找不到时只记时间点，不润色，也不会为了记笔记去点开文字稿或读取新字幕。直接保存已有文字不会触发润色。
- 你同意数据说明后，简幕才会按功能需要向所选模型服务发送字幕、相关时间点、视频标题和时长、频道名和简介、你的问题或选中文字。「打开时生成概览」也适用于后台标签页和开启时已打开的标签页，可能在你观看前产生费用。
- **存什么**：读到的字幕和视频信息和 B 站视频一样进缓存，你生成、保存的概览、问答、笔记和译文一样留在本机。
- **权限**：可选的主机权限 `https://www.youtube.com/*`，只在你点启用时申请；授权以后，简幕用 `scripting` 在 YouTube 页面上注册自己的页面脚本，另有一小段脚本跑在页面自己的环境里（启用简幕以后才注册），只用来读上面说的字幕轨列表，以及接住播放器取回的字幕（页面上没有文字稿、要读字幕时才拿来用）；撤销授权时两份一起注销，已经开着的页面里也停下、清掉留着的字幕。

## English

### Before you update from 0.1.0 to 0.1.1

- **Make sure you can retrieve or replace your API key.** If you asked 0.1.0 to remember it, the update removes the unencrypted copy without automatically converting it to encrypted storage. Backups exclude API keys. If you have already updated, enter the key again or obtain a replacement before using a service that requires one.
- Version 0.1.1 encrypts study material on your device automatically. You do not need another password. Avoid uninstalling the extension or clearing its data during migration. Old copies may remain in plain text until verification is complete.
- Consider exporting a backup before updating and keep your original subtitle files separately. **Exports are unencrypted. Keep them somewhere safe.**

This policy covers both versions. Check About in Jianmu’s settings to see which version you have installed.

### Summary

- Jianmu (简幕) is a Chrome extension. You do not need a Jianmu account. It has no ads, behavioural analytics or crash reporting. The developer runs no server that receives extension usage data and does not receive your viewing history, study material or API key through the extension.
- Data stays in the current Chrome profile on this device. Version 0.1.1 encrypts study material automatically, but anyone who can use the full profile may still be able to read it. Exported files are unencrypted.
- Enabling Jianmu and consenting to model requests are separate steps. Only after you agree to the data notice does Jianmu send the content a feature needs directly to your chosen service address. Some services forward requests to other providers.
- **Automatic polishing after you take a note may incur charges.** “Summarise on open” is off by default. Once enabled, it may generate overviews and incur charges for background tabs and tabs already open when you turn it on.
- YouTube support is off by default and requires separate permission. Some Bilibili features require you to sign in to Bilibili.
- You can withdraw consent, export a backup or clear local data in Settings. Backups exclude API keys, settings, original imported subtitle files and personal ratings.

### Where the data comes from

- **Bilibili.** Jianmu reads playback state from the watch page and requests video details, subtitles, official summaries and your Watch Later list from Bilibili. It checks your sign-in state before requesting subtitles, official summaries or Watch Later. When signed out, you can still use public video details, playback state, material already on your device and imported subtitles.
- If no subtitle track is available or subtitles cannot be read, Jianmu may use AI subtitles included in the official summary and label their source. Jianmu skips videos it identifies as paid or supporter-only. If it cannot tell, it may still read subtitles and video details. It does not download audio or video.
- **You**: the questions you type, text you select, notes you take, subtitle files and backups you import, your API key and your settings.
- **The model service**: the overviews, key takeaways, translations, answers and explanations the service sends back.

### What Jianmu reads on your computer

On first use, Jianmu explains what it reads in the side panel or Settings. It starts reading video data only after you select “Turn on Jianmu”. What it reads depends on the features you use.

- The current tab’s address and title where Chrome grants access, to identify the video and follow changes as you browse. Other video details include the uploader, duration, description, video ID and channel ID.
- Subtitles.
- Bilibili's official summary and the uploader's chapter markers.
- Playback state: playing, paused and total time played.
- Your Bilibili sign-in state: only whether you are signed in. See the next section.
- When you use "Generate all in this window": the address and title of each tab in the current window that is on a site Jianmu is allowed to access.
- With "Summarise on open" switched on: the address of each tab on a site Jianmu is allowed to access, so Jianmu can recognise the videos you open, including tabs opened in the background that you haven't looked at yet.
- When you click to read on the Watch Later overview page: your Bilibili Watch Later list and how far you have watched each video. While the page shows this list, it loads the cover images from Bilibili's image servers.
- When you click the "Explain this frame" icon on the player, or the button in the side panel: the current frame of the video. It captures only the video itself, never the whole page. It does not capture encrypted playback (anime series and films, for example), videos confirmed as paid, ads, or a video page that is not in the foreground. Videos whose payment status cannot be confirmed are captured.

This is used to show content in the side panel and in the card on the video page, to pick Skim or Study mode from the video's length, the channel and how you are watching, and as material for overviews and answers later on.

Turning on Jianmu allows it to retrieve data from video sites and process it on your device. Sending content to a model service requires your separate consent.

### Cookies and sign-in state

- **Jianmu does not read cookie values.** It does not request permission to read cookies. It uses the sign-in status returned by Bilibili and does not send Bilibili cookies to model services.
- **Chrome may include sign-in cookies in requests to Bilibili.** This applies to video details, subtitle lists, official summaries and Watch Later. Jianmu asks Chrome to omit these credentials when fetching subtitle files.

### When content is sent to a model service

You can agree in the AI service section of Settings or select “Agree and turn on” under “Summarise on open”. Until then, Jianmu does not contact a model service, even to fetch a list of models or test the connection. Withdrawing consent stops new model requests. Requests already sent may still complete and incur charges.

**What may be sent**, limited to what the current feature needs:

- Subtitle text, relevant timestamps and language information. This can include subtitles you import, AI subtitles supplied with an official summary and surrounding subtitles used to explain selected text.
- Text you selected
- Your questions
- Video title and duration
- Uploader name and video description
- Bilibili's official summary, used by "Get key points from the official summary" and when generating Watch Later takeaways
- When writing the key takeaway, the chapter titles, summaries and key quotes already generated for that video
- When you select “Explain this frame”, Jianmu sends the current video frame, its timestamp, the video title and any available nearby subtitles to the model you selected for this feature.
- If you have configured an API key for your chosen service, Jianmu sends it with requests to that service for authentication. If a local service does not require a key and you leave the field blank, Jianmu sends no key.

**What it is used for**: translation, tidying subtitles (adding punctuation and fixing obvious sound-alike mistakes), overviews, key takeaways, explaining selected text, tidying up notes, answering questions, writing key takeaways for Watch Later, and explaining the current frame.

**When it is sent**:

- When you generate an overview, ask a question or request an explanation of text or a video frame, Jianmu sends the content needed for that feature. Translation and subtitle tidy-up continue sending batches in the background after you close the side panel. They stop when the task finishes, you stop it, or the video tab closes or switches to another video.
- **Taking a note may trigger automatic polishing and incur charges.** If you click the note button on the watch page, press N or select “Save note” in the side panel without existing note text, Jianmu tries to create a note from the current subtitles. It may request polishing after saving only if you have agreed to the data notice, a model service is ready and subtitles are available. Saving existing text directly does not trigger polishing.
- Polishing sends the title and up to 21 subtitle entries (the current one, up to eight before it and up to twelve after it). The watch page button and N shortcut share a limit of six polishing attempts per minute. Further notes are still saved without polishing. This limit does not apply to the side panel. For YouTube, only subtitles already available on the device are used, as explained in the YouTube section.
- For “Generate all in this window” or a batch of Watch Later takeaways, you confirm the number of videos first. The window batch continues if you close the side panel. Closing all relevant Watch Later overview pages stops new items from starting, though requests already sent may complete. Up to six model requests can run at once for batch generation.
- Jianmu needs to know whether the frame-analysis model can read images. When it does not recognise the model, when the service rejects a frame, or when you click "Check image support" in Settings, it sends one 64×64 red image (not a frame from the video) and asks what colour it is. Only a correct answer counts.
- **“Summarise on open” is off by default. If you enable it, content may be sent and charges may apply before you watch a video.** You must first agree to the data notice. On Bilibili and on YouTube if you have enabled access, videos longer than the selected threshold are queued for an overview and key takeaway. This includes background tabs and tabs already open when you turn the setting on. Jianmu sends the subtitles, video title, duration, uploader or channel name and description to your chosen model service.
- The threshold defaults to 10 minutes and can be set from 0 to 180 minutes. If the duration is unknown, Jianmu may read subtitles before checking again. The video you are watching takes priority. Jianmu automatically processes up to two videos at once and up to 40 in any 10 minutes. It skips videos that already have an overview and makes at most one automatic attempt per video per browser session. One video may require several model requests. Foreign-language subtitles are not translated automatically.
- Automatic generation pauses if you run out of quota, your key is rejected or a local service refuses extension requests. Select “Resume”, turn the setting off and on again, or successfully generate an overview manually to resume. In 0.1.0, saving a new key or address after a key error also resumes generation. **In 0.1.1, unlocking or re-entering a key alone neither resumes paused work nor triggers requests for videos already open.** The pause lasts for the current browser session. After you restart Chrome or reload or update the extension, Jianmu checks the setting, permissions and service availability again.

**Jianmu does not send model services** your Bilibili cookies, other website sign-in credentials or subtitle file addresses returned by the platform.

### Who receives it

- Jianmu sends model requests only to the service address you choose in Settings. You can select a preset or enter a custom address. Jianmu requires HTTPS, except for local addresses (localhost and 127.0.0.1), which may use HTTP. A local service may forward requests depending on its configuration and the model you choose.
- The developer does not operate a server that receives or relays these requests.
- Requests that carry your key do not follow redirects, so the key cannot be passed on to another address.
- How the service stores and uses what it receives, for example whether it trains models on it and how long it keeps it, depends on its privacy policy, its terms and the settings in your account. Some services say in their privacy policy that content sent through the API falls under separate API or business terms instead, so those are worth reading too.
- If you use a custom address, please read that service's privacy policy yourself.

The privacy policies below are sorted by provider name.

- Alibaba Cloud Model Studio, Qwen (in Chinese): <https://terms.aliyun.com/legal-agreement/terms/suit_bu1_ali_cloud/suit_bu1_ali_cloud202107091605_49213.html>
- Anthropic Claude: <https://www.anthropic.com/legal/privacy>
- DeepSeek: <https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html>
- Google Gemini: <https://policies.google.com/privacy>
- Moonshot Kimi (in Chinese): <https://platform.kimi.com/docs/agreement/userprivacy>
- Ollama (on this computer): requests go to Ollama on your own computer. According to Ollama, content stays on your computer when you use a local model. If you choose one of Ollama's cloud models, the content is processed by Ollama: <https://ollama.com/privacy>
- OpenAI: <https://openai.com/policies/row-privacy-policy/>
- OpenRouter: <https://openrouter.ai/privacy>. OpenRouter passes requests on to the model providers behind it, and their policies apply as well.
- SiliconFlow (in Chinese): <https://docs.siliconflow.cn/cn/legals/privacy-policy>
- Zhipu GLM (in Chinese): <https://docs.bigmodel.cn/cn/terms/privacy-policy>

### What is stored on your computer, and for how long

Jianmu stores data in this Chrome profile on your computer. It does not sync that data through your browser account. Your passkey provider may sync your passkey as described under “API key”.

**Local encryption in 0.1.1**

- Jianmu automatically encrypts notes, overviews, Q&A, translations, imported subtitles, channel preferences, ratings, cached video data, the Watch Later list and its official summaries, and their lookup indexes with AES-256-GCM. This protection does not cover general settings, model capability records or session state.
- Jianmu encrypts custom service addresses in Settings with a separate local key. It replaces an old address only after successfully encrypting and reading it back. Model and image capability caches use hashed identifiers derived from the service address. Chrome still records which sites you have authorised.
- Chrome keeps the non-extractable encryption and verification keys in the same profile. No extra password is needed. Anyone who can use the full browser profile may still be able to read your data. Locking the API key restricts model access only. You can still open your study material.
- Version 0.1.0 did not separately encrypt this material. After an update, Jianmu copies and encrypts existing records in batches. It normally removes the old copies only after verifying them on a subsequent browser startup. Plaintext copies may remain during migration. If an old record cannot be parsed, Jianmu continues copying records it can verify, keeps the originals and reports the problem. Partial exports skip records that cannot be reproduced in full. Check progress in Settings. If verification fails, keep the current browser profile and avoid uninstalling, downgrading or clearing data.

- **Kept until you delete it**: overviews and key takeaways, Q&A, notes, translations, imported subtitles, the mode remembered for each channel, and settings.
- **Personal ratings** are recorded only when you choose a star rating. For the last 500 videos you rated, Jianmu keeps the star rating and a hash of the video ID on this device. It also keeps a hash of the channel ID and the video genre when available. Rating a video again replaces the previous entry. Jianmu uses these records locally to adjust future recommendations by channel and genre. It keeps the original model score. Your ratings are never uploaded or sent to a model provider.
- **Caches**: subtitles, video details, Bilibili official summaries and chapter markers are kept for up to 500 videos. Entries older than 90 days, or beyond that number, are deleted the next time something new is cached. The Watch Later list and official summaries read for Watch Later, what each model can do (for example whether it accepts images), and the result of checking whether the frame-analysis model accepts images, stop being used once they expire, but stay in storage until they are read again or you clear the cache. Subtitle file addresses are not stored.
- **Kept only until the browser closes**: which mode each video you are watching uses and how long it has played, which videos "Summarise on open" has already tried, the text of recent frame explanations (no longer shown after half an hour, and deleted the next time you open the side panel or explain a frame), how many tokens each feature's most recent model request used, and the API key you entered or unlocked for this session (see "API key"). How long to wait after Bilibili rate-limits requests is also kept only until the browser closes.
- **Captured frames.** Jianmu uses the image for the requested explanation and does not save it to study material, caches or backups. See “Who receives it” for how model services handle images.

### Deleting data and backups

You can remove a rating on the watch page or in the side panel. In Settings you can clear all your ratings and recommendation preferences. Clearing the cache keeps your ratings. Clearing all data deletes them. Backups exclude personal ratings.

- **Clear cache** (in Settings) deletes the caches above and the usage of each feature's most recent request. Overviews, Q&A, notes, translations, imported subtitles, settings and the key stay.
- **Delete all notes** removes notes for all videos in this Chrome profile. It keeps overviews, Q&A, translations, imported subtitles, settings and the API key. Export any notes you want to keep first. Restoring an older backup brings back the notes it contains.
- **Clear all data** removes study records, ratings, caches, settings, API keys held by Jianmu, activation and data consent from this Chrome profile once the operation completes. You will need to enable Jianmu again and agree again before sending content to a model. If version 0.1.1 reports an interruption, follow the instructions in Settings and check that clearing has finished.
- The Bilibili rate-limit delay and IDs of windows with an open side panel may remain until the session ends. The settings revision changes and the appearance returns to its default. Later access may create keys for a new empty database. This does not restore old data.
- **Clearing applies to local data managed by Jianmu.** It does not remove site permissions, downloaded files, passkeys in your password manager or data a third party has already received. It does not revoke API keys with your provider. If you keep YouTube access, Jianmu can run on YouTube again when you re-enable it. You can withdraw site access in Chrome’s extension details.
- **One at a time**: notes and Q&A entries can be deleted individually in the side panel.
- **Uninstalling**: Chrome deletes the data the extension kept on this computer.
- Deleted records are no longer available through Jianmu’s normal features. Old content may remain in browser storage files or system backups. Jianmu cannot guarantee physical erasure.
- **Export backup** (in Settings): the backup file holds your notes, overviews, Q&A, translations and tidied subtitles. It leaves out the API key, settings, caches, imported subtitles and per-channel modes. The browser downloads the file to your computer and it is yours to look after. It contains your notes and Q&A, so take care before sharing it. Restoring a backup only merges it into what is already on this computer.
- Local encryption in 0.1.1 does not cover exported files. JSON backups, Markdown notes and subtitle exports are plain text. If you export only readable records, check the number left out. Keep the original subtitle files separately.

### Permissions

| Permission | What it is for |
| --- | --- |
| `sidePanel` | Showing the side panel |
| `storage` | Keeping data and settings on your computer |
| `scripting` | Adds bundled scripts to matching video pages already open after activation. Registers scripts for YouTube if you grant access, as described in the YouTube section. |
| `contextMenus` | Adding a few of Jianmu's own items to the menu you get by right-clicking its toolbar icon |
| Access to Bilibili's web pages, its API and the domain where it keeps subtitle files | Placing the card, the note button and the "Explain this frame" icon on Bilibili video pages, reading playback state, and reading the current frame of the video when you click that icon; reading video details, subtitles, official summaries and Watch Later |
| Optional site access | The manifest lists `https://*/*`, `http://localhost/*` and `http://127.0.0.1/*` to support custom model services. When you save settings or use a feature that saves them first, Jianmu requests access only for your chosen service address. It requests YouTube access separately when you enable that site. |

After you save a different model service, Jianmu tries to withdraw access to the previous one. Extra permissions may remain if Chrome refuses the change, if host permissions overlap or if saving fails after you grant access. Jianmu tries again the next time you save the service settings successfully. You can check and manage site access in Chrome’s extension details.

Jianmu does not request `tabs`, `activeTab`, `cookies`, `downloads`, `debugger`, `tabCapture`, `desktopCapture` or microphone access. It does not request access to all sites at once. The site permissions granted by Chrome determine which tab addresses and titles it can see.

### API key

**0.1.1**

- By default your API key lasts for this browser session. After restarting Chrome or disabling, reloading or updating Jianmu, enter the key again or unlock it. Ordinary windows in the same Chrome profile share the unlocked session. Closing one window may leave the session running.
- If you choose “Encrypt and save with a passkey”, Jianmu asks the browser to verify your identity. It derives an encryption key from the passkey provider’s pseudorandom function (PRF) output and uses AES-GCM to protect your API key. The encrypted copy, random parameters, service binding and credential ID stay on your device. Jianmu receives no fingerprints or face data. It does not upload the key, ciphertext or credentials to the developer.
- Your operating system or password manager may sync the passkey according to your account settings. Jianmu does not use this to sync your API key. If the provider lacks the required encryption support, you can still use your API key for the session. If the problem is detected after a passkey is created, your password manager may retain that credential. Check its name against the message before removing it yourself.
- Locking removes the session key, stops queued work and retries, and attempts to cancel requests in flight. Data already sent cannot be recalled and charges may apply. When automatic generation is enabled, unlocking or re-entering your key skips videos already open. To do this, Jianmu keeps tab IDs and authorised video identifiers for the session. Unlocking on its own makes no model request. An explicit combined action such as unlocking and asking runs only after verification succeeds and only if the video and relevant context are unchanged.
- Before updating from 0.1.0, make sure you can retrieve or replace your key. The update removes the old unencrypted copy. Deleting the key or clearing all data removes the local ciphertext and session key. It does not revoke the API key or remove the passkey from your password manager. Old disk records and backups may retain data. Rotate the key with your provider if necessary. If you lose access to your passkey, you can enter a replacement API key. Study backups contain neither the key nor its ciphertext.

**0.1.0**

- By default the key lives only in the current browser session and never goes to disk. Restarting the browser, or turning off, reloading or updating the extension, clears it, and you have to enter it again.
- If you tick "Remember the key on this computer" in Settings and save, the key is written to the extension's storage on this computer and still works after a browser restart. **This copy is not encrypted.** Programs or people that can read this computer's browser data may be able to get it, so don't turn this on on a shared computer. Jianmu first limits that storage so only its own pages and background can read it, and won't remember the key if the limit can't be set. The limit only keeps out the page scripts Jianmu runs inside websites. It is not encryption.
- Unticking the box, clicking "Clear key" or clicking "Clear all data" deletes the copy on this computer. Even after that, **the old key may still be left in plain text in the browser's storage files**. Chrome deletes the extension's data when you uninstall it, but that is not a secure wipe either, and copies in system backups are not affected. If you are worried about a leak, revoke the key in your provider's dashboard.
- If you switch to another provider, or change the address to a different domain and save, the old key is removed and the remember option is switched off.
- Either way, the key never goes into web pages, page scripts, logs, error messages or backups, is not synced by the browser, and is only sent with requests to the service address it is bound to.

### What Jianmu does not do

- Jianmu has no ads, behavioural analytics or crash reporting and loads no remote code. The model usage figures shown in Settings are kept for this browser session.
- It changes nothing on Bilibili for you: no likes, no comments, no edits to your Watch Later list.
- Jianmu does not sell your data. Model requests go directly from the extension to your chosen service. The developer does not receive them. Some services forward requests to other model providers, as explained under “Who receives it”.

### Chrome Web Store User Data Policy

Jianmu's use of the content it reads complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including the Limited Use requirements:

- It is used only to provide the features described in this policy.
- Jianmu requests the information it needs from video sites. It sends content needed for model features to your chosen service address only after you agree to the data notice.
- It is not used for advertising and is not sold.
- The extension does not send this content to the developer. See “Who receives it” for how your chosen model service handles what it receives.

### Changes to this policy

Changes are recorded in this repository's commit history. If what is sent to a model service, what it is used for, who receives it or how sending is triggered goes beyond what you agreed to, Jianmu lists the new parts in the extension and waits for you to agree again before sending any more. If what it reads changes materially, it asks you to confirm enabling Jianmu again.

### Contact

- Questions and suggestions: open an issue on this repository's [Issues](https://github.com/TIAN-TOM/jianmu/issues) page. Issues are public, so please don't post API keys, cookies or other personal information there.
- Email: <tiantom.dev@gmail.com>
- Please report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

### Storage details

The following table lists data by purpose in the `jianmu` IndexedDB database. Version 0.1.0 used these names as separate object stores. In 0.1.1, `studyRows` holds encrypted records, `studyIndex` holds encrypted indexes, `studyKeys` holds the keys and `studyState` tracks migration, verification and pending deletions and holds the separate key for custom addresses. Clearing a category removes its records, index entries and old copies. Clearing all data removes the data and keys in these four stores.

| Name | What it holds | Clear cache | Clear all data | In backups |
| --- | --- | --- | --- | --- |
| `notes` | Notes | Kept | Deleted | Yes |
| `overviews` | Overviews and key takeaways | Kept | Deleted | Yes |
| `qa` | Q&A | Kept | Deleted | Yes |
| `translations` | Translations and tidied subtitles | Kept | Deleted | Yes |
| `imports` | Imported subtitles | Kept | Deleted | No |
| `channels` | The mode remembered for each channel | Kept | Deleted | No |
| `cache` | Cached subtitles, video details, official summaries and chapter markers | Deleted | Deleted | No |

Version 0.1.1 also migrates `jianmu_triage` and `jianmu_ratings` below into the encrypted database. The local `jianmu_study_installation` marker identifies the database and is removed when you clear all data. The legacy deletion marker `jianmu_study_clear` is removed on completion. These internal records are excluded from backups.

Keys in extension storage are excluded from backups. "Local" is written to disk. "Session" is held in memory only and is cleared by closing the browser, or by turning off, reloading or updating the extension:

| Name | What it holds | Where | Clear cache | Clear all data |
| --- | --- | --- | --- | --- |
| `jianmu_settings` | Settings, without the key; includes your enable confirmation and data consent | Local | Kept | Deleted |
| `jianmu_api_key` | Session or unlocked API key | Session | Kept | Deleted |
| `jianmu_api_key_encrypted_v1` | In 0.1.1, the encrypted API key and the public parameters needed to decrypt it | Local | Kept | Deleted |
| `jianmu_key_epoch` | Random version identifier to invalidate old requests | Local | Kept | Deleted |
| `jianmu_auto_skipped_tabs` | Tab and video IDs skipped on key recovery | Session | Kept | Deleted |
| `jianmu_api_key_local` | Unencrypted remembered key in 0.1.0, removed on upgrade to 0.1.1 | Local | Kept | Deleted |
| `jianmu_triage` | The Watch Later list and official summaries read for Watch Later | Local | Deleted | Deleted |
| `jianmu_ratings` | Star ratings, hashed video and channel IDs and detected genres for up to 500 videos you rated | Local | Kept | Deleted |
| `jianmu_model_caps` | What each model can do | Local | Deleted | Deleted |
| `jianmu_relaxed_params` | A note of request parameters a model service would not accept | Session | Deleted | Deleted |
| `jianmu_usage` | The usage of each feature's most recent model request: the input, output, reasoning and total token counts the service reported, plus the model name and reasoning level used, with nothing from the request or the reply | Session | Deleted | Deleted |
| `jianmu_image_probe` | Whether the frame-analysis model accepts images | Local | Deleted | Deleted |
| `jianmu_frame_results` | The text of recent frame explanations, without the frames; no longer shown after half an hour and deleted the next time it is used | Session | Deleted | Deleted |
| `jianmu_transcript_modes` | The video ID and subtitle display mode for the last 50 videos where you chose a mode | Session | Kept | Deleted |
| `jianmu_watch_sessions` | For each tab, the video being watched, its length and channel, the mode, how long it has played and whether the card is expanded | Session | Kept | Deleted |
| `jianmu_auto_ledger` | Which videos "Summarise on open" has tried, the times of recent attempts and why it is paused, plus the lengths of videos it has checked (up to 1,000), videos it could not read and when it may read again | Session | Kept | Deleted |
| `jianmu_settings_revision` | A random revision number for settings, so an out-of-date Settings page cannot write old settings back | Local | Kept | Replaced with a new value |
| `jianmu_appearance` | A copy of the appearance settings, used first when a page opens so it doesn't flicker | The page's local storage | Kept | Reset to default |
| `jianmu_site_backoff` | How long to wait after Bilibili rate-limits requests: only the site, an expiry time and a count | Session | Kept | Kept |
| `jianmu_open_panels` | Which windows have Jianmu's side panel open: window numbers only. The card on a watch page in the same window folds away while the panel is open | Session | Kept | Kept |
| `jianmu_self_reload` | How many times Jianmu has reloaded itself after you copied a new version over it: only the new build's identifier, a count and a time, so it doesn't keep reloading if the files were only partly replaced | Local | Kept | Deleted |

### YouTube

The sections above describe Bilibili. On YouTube, Jianmu differs in these ways:

- **How it is turned on**: after installation Jianmu leaves YouTube alone. When you click "Turn on for YouTube" in the side panel or in Settings, the browser asks whether Jianmu may access `www.youtube.com`. Only after you allow it does Jianmu run on YouTube pages. You can turn it off in Settings, which withdraws that access. Jianmu then removes itself from YouTube pages that are already open. Notes and overviews kept on your computer stay.
- **What it reads**: once turned on, it reads video and channel identifiers and details on a YouTube watch page (title, channel name, length, description) and the playback state. Subtitles are read when you click "Read subtitles", or "Generate overview" on the card or in the side panel. With "Summarise on open" switched on, they are also read when you open a video longer than the set length, and when you use "Generate all in this window", the YouTube videos in the window are read one by one after you confirm. Subtitles come from the transcript as it is already shown on the page. For a video whose page has no transcript, Jianmu reads the subtitles the player loads itself instead (see "When there is no transcript" below). To record which language it is and whether it was auto-generated, Jianmu also reads the list of subtitle tracks the player already has on the page (each track's language, name and whether it was auto-generated). It uses that list to work out which track the subtitles it read come from. When it cannot tell, it marks the source as unconfirmed. When your computer has no subtitles for the video yet, the expanded card on the video page also checks this list, so it can tell you whether the video has subtitles. This happens without a click and does not read any subtitle text. Jianmu does not read subtitle addresses in either case.
- **Opening the transcript for you**: when it reads subtitles and the transcript panel is not open, Jianmu clicks the button in the video description that opens the transcript. If the panel is open but showing chapters, it clicks the transcript tab. It clicks only that once, and the page itself then loads the subtitles. When "Generate overview" on the card or in the side panel, "Summarise on open" or "Generate all in this window" opened the panel, Jianmu clicks its close button once it has read it. A panel you opened yourself stays open. It does not open the transcript while an ad is playing or while there is text in the transcript's search box.
- **When there is no transcript**: some videos have subtitles in the player but no transcript on the page. For these, Jianmu uses the subtitles the player has loaded itself. The small script in the page watches the player's subtitle requests and keeps the two most recent subtitle responses in that page's memory. Apart from the subtitle text, it notes only which video they belong to, the language, whether they were auto-generated, and whether and into which language they were machine-translated. It does not keep the request address or any other parameters, sends no requests of its own, and the copies are gone when the page is closed or reloaded. Jianmu only adds this script to pages after you turn Jianmu on, and from then on it starts keeping subtitles as soon as a page opens. After you clear all data it is no longer added to new pages, and on pages already open Jianmu's content script tells it to clear what it holds and stop. Jianmu takes the latest copy for a video only when the page has no transcript and it is reading subtitles. Subtitles it uses go into the same cache as subtitles read from a transcript. If nothing has been loaded yet and subtitles are off, Jianmu clicks the player's subtitles button once, waits for the player to load them, then clicks again after reading to turn them off. If you turned subtitles on yourself, they stay on. It does not click while an ad is playing or when the player shows that the video has no subtitles. Jianmu does not choose the subtitle language. It uses the track the player loaded most recently, including a machine-translated one if the player picked it, and records the language it was translated into.
- **Explaining the current frame.** When you select “Explain this frame” on the active video page or in the side panel, Jianmu sends the video frame, timestamp and title to the selected model. It adds nearby subtitles if they are available locally. Otherwise it does not open the transcript for this request and may use the tab title. Jianmu does not save the image. It does not capture frames during ads or encrypted playback, or while the video tab is in the background.
- **Limits on reading subtitles.** Jianmu does not fetch subtitles directly from YouTube, read cookies, scroll the page or switch subtitle languages. Opening the transcript or using the subtitles control may cause YouTube to load content. If no transcript is available and the player has selected machine-translated subtitles, Jianmu may use the version the player retrieved.
- **Notes and model requests.** When a note has no existing text, Jianmu checks only the subtitle cache and memory on this device. If it finds no subtitles, it saves the timestamp alone. It does not request polishing, open the transcript or fetch new subtitles for that note. Saving existing text directly does not trigger polishing.
- After you agree to the data notice, Jianmu sends your chosen model service the subtitles, relevant timestamps, video title and duration, channel name and description, your question or selected text as needed. “Summarise on open” also covers background tabs and tabs already open when you enable it. You may incur charges before watching a video.
- **What it keeps**: subtitles and video details go into the same cache as Bilibili videos. Overviews, Q&A, notes and translations you create stay on your computer in the same way.
- **Permissions**: the optional host permission `https://www.youtube.com/*`, requested only when you click to turn it on. Once granted, Jianmu uses `scripting` to register its page script on YouTube pages, plus a small script that runs in the page's own environment (registered only after you turn Jianmu on), only to read the track list described above and to keep the subtitles the player loads (they are used only when the page has no transcript and Jianmu is reading subtitles). Both scripts are unregistered when access is withdrawn, and on pages that are already open Jianmu stops and clears any subtitles it was holding.

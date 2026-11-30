# 小红书 / 抖音免登录下载 Skill

给 Muse 和其他 Agent 使用：输入单条公开作品链接，保存**标题、原始发布文案、图片或视频**。无需登录小红书或抖音，无需 Cookie 或 API Key。

这是可放到云电脑运行的 Skill，不是服务器服务。JavaScript 仅使用 Node.js 内置模块，不需要 `npm install`，不依赖 Magpie。正文不包括图片 OCR、视频字幕或语音转写。

## 给 Muse 的任务

把下面这段话和仓库链接一起发给 Muse：

> 将此仓库完整下载到你的云电脑，读 SKILL.md，并按你的技能管理方式安装。检查 Node.js 20+ 和 curl，运行 scripts/doctor.mjs；ffprobe 可选。然后用 scripts/download.mjs 执行我提供的小红书或抖音单条作品链接，下载标题、正文和全部图片或视频。给我实际文件与保存位置，检查 metadata.json 的 status 和 warnings；只有 complete 才算全部下载完成。不要只返回操作说明，不要索要平台账号或 Cookie。

## 在云电脑安装

在有终端的 Linux / macOS 云电脑上：

```bash
git clone https://github.com/owenweng0101/social-content-download.git
cd social-content-download
node scripts/doctor.mjs
```

没有 git 时，下载仓库 ZIP 并解压。将**整个目录**交给 Agent 的 Skill 管理器，不能只复制 SKILL.md。各 Agent 的安装目录可能不同；如果它不支持自动发现 Skill，也可以读 SKILL.md 后直接执行脚本。

必需工具：

- **Node.js 20+**：`node --version`。云电脑已有符合版本要求的 Node.js 时直接复用；否则使用环境的运行时管理器或 [Node.js 官方安装入口](https://nodejs.org/en/download) 安装受支持版本。
- **curl**：`curl --version`。Ubuntu / Debian 缺少时可执行 `sudo apt-get update && sudo apt-get install -y curl ca-certificates`。没有 sudo 时使用该云电脑提供的安装工具，不应宣称已安装成功。
- **可选 ffprobe**：安装 FFmpeg 后提供，用于测量媒体尺寸和时长。Ubuntu / Debian 可执行 `sudo apt-get install -y ffmpeg`。缺少它不影响下载。

`doctor.mjs` 返回 `status=ready` 仅表示必需工具齐全，不表示网络或任意作品一定可访问。

## 下载

将示例中的占位文字换成真实作品分享链接。含 `&` 等参数的链接务必整体加引号；保留小红书完整分享参数。

```bash
node scripts/download.mjs --url '完整作品链接或整段分享文案' --out ./downloads
```

支持小红书 explore/item、官方短链；抖音 video/note、带 modal_id 的链接及官方短链。默认尝试可取得的最佳版本，不缩图、不转码。

每次生成独立目录：

```text
downloads/作品目录/
  content.md       标题、正文和媒体清单
  content.txt      标题与原始文案
  metadata.json    状态、作者、媒体结果、实际尺寸及校验信息
  provider.json    解析服务原始响应，供排查
  media/          实际图片或视频
```

其他选项：

```bash
# 只解析，不下载媒体
node scripts/download.mjs --url '完整作品链接' --metadata-only
# 用户接受较小视频时，尝试平台普通播放版本
node scripts/download.mjs --url '完整作品链接' --quality standard
# 默认单文件上限 1024 MiB；需要时提高
node scripts/download.mjs --url '完整作品链接' --max-mb 2048
```

stdout 是 JSON，stderr 是进度。视频可能很大，应继续等待同一进程，不重复启动。多条作品顺序执行。

| 结果 | 含义 |
| --- | --- |
| 退出 0 + complete | 全部预期媒体已下载并通过文件检查 |
| 退出 0 + metadata_only | 只获取文字和媒体地址，没有下载媒体 |
| 退出 2 + partial | 部分内容缺失，查看 metadata.json 中的失败原因 |
| 退出 1 + failed | 解析或运行失败，不应报告完成 |

## 已验证与限制

2026-11-30 本地真实验证：一条小红书图文保存了标题、正文和 8 张图片；一条抖音视频保存了文案及 2160×3840、约 334 秒视频，并通过 ffprobe 与片段解码检查。这是样本验证，不代表每条链接都可下载。测试素材、账号信息和输出档案不包含在此仓库中。

同日复测中，一条小红书短链接返回解析服务 HTTP 522，而原先完整作品链接仍可提取标题、正文和 8 张图片地址。优先保留完整分享链接；失败时应如实报告，不能把旧的成功样本当作当前服务可用的保证。

小红书通过 ToolPro 游客解析，抖音优先匿名详情接口，备用 BugPk。用户提供的作品链接会发送给对应解析服务。第三方服务、平台风控、地区网络和链接有效期都可能影响结果。遇到登录墙、验证码、限流时停止并报告，不请求账号或尝试绕过。私密、付费、已删除内容不在支持范围内。

抖音常把发布文案用作标题，没有独立标题时会注明 `title_source=description`。来源声称的“原图/原画”不等于实际文件分辨率；以测量值和 warnings 为准。输出档案可能包含有时效的媒体链接，勿直接提交到代码仓库。

## 验证与维护

```bash
node --test tests/*.test.mjs
node scripts/doctor.mjs
```

当前已通过本地 Node.js 24 的 8 项测试；Linux 云电脑尚未实机验证。测试覆盖分享链接解析、媒体遗漏、错误网页假冒文件、重复运行不覆盖、软链接执行和缺失环境工具；离线测试通过不等于第三方解析服务在线。

详情见 [SKILL.md](SKILL.md) 和 [providers.md](references/providers.md)。若当前电脑使用 Magpie Library，技能的安装和更新仍由 Library 统一管理；其他 Agent 可按自己的方式安装。

# 科研脉搏 · 最新论文与研究趋势

轻量论文网站，汇集 arXiv、APS 和 Nature 论文，提供论文检索、个人关键词排名、领域发文统计及按需趋势分析。可本机运行，也可用 Vercel 共享给朋友。

**网页趋势分析由每位访客填写自己的 API 地址、API Key 和模型。浏览论文、统计发文量与刷新数据不消耗模型额度；网页不会使用站长的模型密钥。** 人物网络功能已移除。

## 给朋友共享

当前优先方案是 **Vercel + GitHub 每日共享论文快照 + 各访客浏览器缓存**：你的电脑关机后仍能访问，不需要数据库，也不需要在部署环境中填写模型 API Key。参照 [Vercel 简明上线步骤](deploy/VERCEL.md) 导入你自己的 GitHub 仓库即可。

Vercel 版本按 arXiv 常规发布日由 GitHub Actions 抓取公开论文，所有访客共享这份数据；每个人的关键词排名和分析缓存在自己的浏览器。趋势分析由浏览器分步发起，每次 Vercel Function 只代为请求一次访客填写的模型 API。分析期间需保持页面打开，刷新/关闭后可复用已保存的逐篇结果。

独立服务器的 Docker/Caddy 方案仍保留，见 [独立服务器上线说明](deploy/README.md)。以下本机启动与后台服务说明适用于 Node.js / Docker 运行方式。

## Agent 接入

在网页顶部打开 **Agent接入**（直达路径 `/?view=agent`），选择研究领域、细分方向与近 1–7 天，复制提示词给能联网解析 JSON 的 Agent。选择「每日自动」可指定北京时间，默认 17:00。请让 Agent 确认已建立定时任务和下次执行时间。定时、已读记录和简报均由对方的 Agent 管理。网站不保存订阅，无需在趋势页填写模型密钥。

Vercel 和 Node/Docker 共用以下只读接口，允许跨域 GET，不写访客 Cookie。参数、示例、错误处理和分页流程见 [llms.txt](src/web/public/llms.txt)。

| 路径 | 用途 |
| --- | --- |
| `GET /api/v1/status` | 检查 lastRefreshAt 和数据完整性警告。相同查询上次成功后若未更新，可跳过下载 |
| `GET /api/v1/fields` | 查看大领域及子领域 ID |
| `GET /api/v1/papers?field=quantum&subfield=error-correction&days=7&limit=50` | 读取量子纠错方向的论文标题、原始摘要、日期和链接。也支持期刊、arXiv 分类和关键词筛选 |

公开快照在导出和构建时保留站点时区的今天及前六天。查询时再次按当前时间筛选、去重。定时任务建议用 7 天窗口，按 DOI 或去版本号的论文 ID 记录已读，避免遗漏晚到的条目。数据采集按 arXiv 常规发布日进行，可能延迟或不完整。历史 Git 提交仍保留旧版快照。

## 本机启动

建议使用 Node.js 22。首次运行：

```sh
npm ci
cp .env.example .env
npm start
```

Windows PowerShell 可用 `Copy-Item .env.example .env` 复制模板；已有 `.env` 时保留原文件。之后双击根目录的 **打开科研脉搏.cmd**，或访问已启动的 [本地网页](http://localhost:3100/)。开发时可使用 `npm run dev`。

| 页面 | 地址 | 功能 |
| --- | --- | --- |
| 最新论文 | `http://localhost:3100/` | 论文卡片、标题/作者/摘要搜索、期刊与时间筛选、个人关键词排名 |
| 趋势分析 | `http://localhost:3100/?view=overview` | 14 个大领域及子领域发文量、填写个人 API 后按需分析 |

旧地址 `/trends` 和 `/trends.html` 保留跳转到当前趋势页。论文列表最多展示筛选和排序后的 80 篇；趋势分析使用所选领域完整的近 7 天样本，不受此显示上限影响。

最新论文默认“全部期刊＋近 7 天”与趋势分析“全部领域”使用同一套日期筛选和去重规则：按站点时区计算今天及前 6 天，截止当前时间，排除未来及无有效日期的记录，按 DOI、版本编号和归一化标题去重。修改关键词权重只改变排名，不改变统计数量；切换期刊或时间窗口后，首页数量对应当前筛选范围。

默认只监听本机 `127.0.0.1:3100`。`HOST` 可修改监听地址，`PORT` 可修改端口；服务器部署还需配置实际 HTTPS 地址对应的 `PUBLIC_ORIGIN`。附带的 Docker/Caddy 配置已处理这些设置。

## 趋势分析：访客自行提供 API

先用规则统计领域发文量，选择领域后手动启动 AI。数学包括代数数论、几何拓扑、分析与微分方程、概率统计、组合与信息论、应用数值分析、数学物理、逻辑与基础。

在趋势页填写以下三项：

| 输入 | 说明 |
| --- | --- |
| API 地址（Base URL） | 服务商的公网 HTTPS OpenAI-compatible 地址，例如 `https://api.example.com/v1` |
| API Key | 访客自己的密钥 |
| 模型名称 | 服务商提供的实际模型 ID |

服务端请求 `${baseUrl}/chat/completions`。具体模型需支持此接口；不支持内网地址、HTTP 地址或额外的自定义认证方式。未填写时仍可浏览论文和领域统计。

API 地址、API Key 和模型名称自动保存在当前浏览器的本站 localStorage 中，刷新或重新打开页面后自动填入。点击“清除 API Key”会同时清空输入框并删除保存的密钥，保留 API 地址和模型名称；清除本站浏览器数据会删除全部配置。恢复配置不会自动调用模型。密钥不写入服务器数据文件或日志。公网部署时，密钥会通过 HTTPS 发送到本站服务器再请求模型提供商。Vercel 版本把个人排名和分析缓存保存在各访客自己的浏览器；本机 / Docker 版本使用浏览器 Cookie 隔离服务端任务与个人缓存。两种方式下，更换浏览器均不会同步原浏览器的个人设置与结果。

网页不读取旧版 `TREND_API_*` / `TREND_ANALYSIS_PROVIDER` 配置，也不会回退到站长的 `LLM_*` 或本机 Codex。旧 `.env` 无需删除，但部署到公开服务器不需要携带它。旧的单篇总结网页接口已关闭。

分析和缓存规则：

- 分析范围是应用时区今天及前 6 天，截止请求时；按 DOI、版本编号和归一化标题去重。
- 首次读取所选范围内全部未缓存论文的标题和摘要，不读取全文；不以10篇为分析上限。页面分别显示完整分析篇数和主要研究方向数量。
- 后续只重读新增或标题、摘要变化的论文，再用近 7 天的逐篇笔记分层汇总。
- 同一访客可复用逐篇结果与完整报告；模型、内容或提取版本变化会产生新缓存。重试保留已成功保存的逐篇结果。
- 基于跨论文的共同目标，通常归纳3–5个宽方向，最多5个；证据不足时可以更少，单篇不会独立成为趋势。每个方向比较共同动向、主要路径与差异、共同瓶颈，并附依据论文。
- 已分析但未归入主要方向的论文单独折叠展示。汇总不充分会明确提示，可复用已保存的逐篇分析重试；不将不完整汇总当作成功的完整报告缓存。
- 规则统计明确标记为非 AI 趋势归纳，AI 失败不会静默更换提供商。

发文量不等于研究人数，多标签分类可能重复计入或误分；抓取样本不代表全学界。研究趋势展示近7天样本中的主要方向与共同动向，没有比较前一周，不能据此认定热度上升。

## 论文来源与个人排名

- **arXiv**：默认 `ARXIV_CATEGORIES=quant-ph,math`，包括量子物理和全部 32 个数学子分类。数学独立分页，`ARXIV_MATH_MAX_PAGES=50` 控制上限。API 请求串行且间隔至少约 3 秒；quant-ph 可用官方网页兜底。抓取失败保留对应分类缓存，达到页数上限提示不完整，跨分类与版本按 arXiv ID 去重。
- **APS**：支持 PRL、PRA、PRB、PRD、PRE、PRX、PRX Quantum、Physical Review Applied、Research、Materials。官方 RSS 优先，网页补全为兜底；详情不可访问时保留已取得的元数据。
- **Nature**：配置 Nature Communications、Nature Physics、Nature Photonics 和 npj Quantum Information；实际记录取决于当期发文、筛选规则与抓取可用性。

Vercel 版本由 GitHub Actions 每日更新共享论文，网页刷新只读取已经发布的快照。在本机 / Docker 版本，服务启动、页面“刷新数据”和 `npm run refresh` 会抓取论文，没有每日自动抓取任务。两种方式均不在刷新时调用模型，首次抓取可能需要几分钟。

首页「关键词 Rank 设置」的每一行都是一个独立计分的关键词块。可直接输入短语或点击「填入示例」，也可将光标放入已有规则，再点击「或」「与」「非」或「分组」。

**总分 = Σ 规则权重 ×（标题命中 × 2 + 摘要命中 × 1）**

| 规则 | 计分条件 |
| --- | --- |
| `machine learning OR neural network` | 命中任一短语即可。同一字段出现两个短语也只计一次 |
| `machine learning AND quantum` | 两个短语都要出现，可以分别出现在标题和摘要里 |
| `(machine learning OR neural network) NOT survey` | 上述任一短语命中，且标题和摘要均不含 survey。被排除后该块得 0 分，其他块照常计分 |

权重为 5 时，同一块仅命中标题得 10 分，仅命中摘要得 5 分，两处均命中得 15 分。只有符合条件的分支贡献分数。不同块独立相加，合并同义词后应移除重复的单词块。卡片的「评分明细」列出每条规则的得分。

英文运算符请大写，也可用空格分隔的 `与`、`或`、`非`。优先级依次为 NOT、AND、OR，括号可改变顺序。排除条件可写成 `A NOT B` 或 `A AND NOT B`，不能只写排除词。忽略大小写，按完整词或短语匹配。含特殊符号的术语在组合中可用双引号包住，例如 `"SU(2)" OR qubit`。

每位访客最多保存 200 条规则，每条最多 300 个字符。权重范围为 0–100000，设为 0 可暂停。清空筛选不会修改权重，删空规则也会保存。更改仅影响个人排序，普通搜索框和公开接口的 `q` 仍按文本检索。

## 本机 Windows 后台服务

| 操作 | 命令或文件 |
| --- | --- |
| 安装 Windows 登录自启并启动 | `npm run service:install` / 启用开机自启.cmd |
| 恢复服务与已有自启 | `npm run service:start` |
| 查看状态 | `npm run service:status` |
| 停止服务并暂停自启 | `npm run service:stop` |
| 移除自启并停止服务 | `npm run service:uninstall` / 取消开机自启.cmd |

任务计划在 Windows 登录时静默启动一次；没有周期检查或异常自动重启。由任务计划启动后无需保持终端或 Codex 打开。异常停止后双击“打开科研脉搏.cmd”恢复。本机服务随电脑关机停止；供朋友长期访问使用独立服务器部署。

修改 `.env` 或服务端代码后需重启；修改前端静态文件后刷新网页即可。日志和进程记录位于 `.runtime/`。书签和 Chrome 扩展只负责打开网页，不启动 Node。不要直接打开 HTML，也不要移动已配置自启的项目目录。

## 数据保留与目录

每次抓取前自动执行 **30 天本地数据保留策略**，远程抓取失败也会清理。论文按论文日期清理，缺失日期时使用抓取时间或文件修改时间；本机分析缓存按论文或缓存时间清理。过期原始快照及 `archive/cleanup-*.zip` / `.json` 也会删除。个人排名设置、环境配置、源码和研究资料不参与论文数据清理。Vercel 版本的私人分析结果保存在浏览器，清除该网站的浏览器数据即可删除；它们不写入共享论文快照。

网页和 Agent 接口仅提供最近 1–7 天。30 天上限适用于本地缓存，不保证保存完整的 30 天历史论文库。普通浏览器刷新不触发清理。Docker 部署将整个 `data/` 持久化到数据卷。

| 路径 | 用途 |
| --- | --- |
| `src/` | 当前应用源码和测试 |
| `src/web/public/` | 网页静态资源 |
| `deploy/`、`Dockerfile`、`compose.yaml` | 独立服务器部署配置及说明 |
| `vercel.json`、`api/chat.js`、`src/browser/` | Vercel 配置、单次模型代理与浏览器分析程序 |
| `public-data/dashboard.json` | 可发布的论文元数据快照，不含私人分析和排名 |
| `.github/workflows/refresh-papers.yml` | 每日抓取、更新公开快照，触发 Vercel 重建 |
| `dist/` | `npm run build:vercel` 生成的静态网站 |
| `scripts/` | Windows 服务管理和验证脚本 |
| `.env`、`.runtime/` | 本机配置、日志与进程记录，不打包上传 |
| `data/papers.json` | 合并论文库 |
| `data/arxiv-papers.json`、`data/aps/`、`data/nature/` | 各来源缓存和原始抓取快照 |
| `data/cache/` | 刷新状态、个人排名设置 |
| `data/analysis/` | 规则统计、排名导出及按访客隔离的趋势缓存 |
| `data/raw/` | 原始抓取快照 |
| `data/summaries/` | 旧版单篇总结缓存 |
| `paper2task_materials/`、`archive/` | 独立研究资料和历史归档，不参与网页发布 |

## 维护与验证

`npm run lint` 检查启动入口语法。在 PowerShell 可只执行应用测试，避免操作 Windows 自启：

```powershell
$sourceTestFiles = @(rg --files src -g '*.test.js')
node --test @sourceTestFiles
```

`scripts/windows-service.test.js` 是 Windows 服务集成测试，会在隔离目录创建临时任务，日常前端修改无需运行。`npm run refresh:aps:accepted` 和 `npm run fetch:nature` 是独立抓取命令；轻量 Docker 镜像未安装浏览器，不能执行需要浏览器的兜底路径。

本机 / Docker 主要接口：`GET /api/health`、`GET /api/papers`、`GET /api/analysis`、`GET/PUT /api/scoring`、`POST /api/refresh`、`GET /api/trends/fields`、`GET/POST /api/trends/options`、`POST /api/trends/analyze`、`GET /api/trends/jobs/:id`。分析 POST 的 `api` 字段为 `{ baseUrl, apiKey, model }`，任务状态仅向所属访客返回。Vercel 版本在浏览器内实现这些状态操作，只读 `/api/v1/*` 和模型代理 `POST /api/chat` 使用 Vercel Functions，只有模型代理要求访客自带 API 配置。

部署相关本地检查：`npm run build:vercel` 构建可公开静态文件；`node --test scripts/chat-api.test.js` 验证请求限制、密钥隔离与快照脱敏。

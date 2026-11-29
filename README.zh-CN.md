<h1 align="center"><img src="web/public/icon-192.png" width="66" height="66" alt=""><br>aihubot</h1>

<p align="center"><strong>让 Bot 执行任务、交付文件和网站，并在原对话中继续修改。</strong></p>

<p align="center">简体中文 · <a href="README.md">English</a> · <a href="#快速开始">快速开始</a> · <a href="https://github.com/zhiruiai/aihubot/releases">下载客户端</a></p>

aihubot 是可以自托管的 Bot 工作空间。把资料交给单个 Bot 或工作组，在原对话打开成品、核对修改和下载。团队可以从任何一版继续协作。

## 真人与 Bot 同群协作 · 桌面开发版预览

人在环（HITL）的协作里，真人定规则、权衡取舍并确认结果。Bot 按分工核对草稿、标出风险，把修订文件发回群里。审查意见和最新版都留在原对话。

以下三组画面来自待发布的本地桌面开发版，使用示例项目和测试账户。

### 合同会审

销售指出尾款和验收条款有歧义。交付负责人确定逐店签收、同步成功率达到 99%，并约定验收单签署后 15 个工作日内支付 40% 尾款。Bot 据此修订合同，把可编辑的 Word 第二版发回群里。 [查看高清截图](docs/demo/hitl-contract.webp)

![真人与 Bot 在群里审阅合同，审查意见与修订稿发回原群](docs/demo/hitl-contract-flow.webp)

### 共拟实施方案

产品和交付同事确定 2 小时内首次分派工单的目标。Bot 对比全自动和人工复核试点，负责人选定试点后，Bot 交付包含验收项与回退条件的三周实施建议。 [查看操作过程](docs/demo/hitl-plan-flow.webp)

![真人同事与 Bot 在桌面客户端的同一群聊中评审实施方案](docs/demo/hitl-plan.webp)

### 七年级数学辅导

家长选择先试答、再提示。辅导老师把一元一次方程里漏乘的步骤发进群，探险教练提示分配律。老师修正展开过程，并用代入核对一道变式。 [查看操作过程](docs/demo/hitl-learning-flow.webp)

![家长、辅导老师与教练 Bot 在同一群里讨论七年级方程练习](docs/demo/hitl-learning.webp)

## 在同一个对话里交付、修改和复核

开场前主厅关闭，备用剧场 13:15 才能进场。项目协调员按新条件交付网站第二版和可导出的应急日历，六场活动全部保留，场地冲突从三处降到零。 [体验调度台](https://zhiruiai.github.io/aihubot/work/operations/) · [案例验收记录](docs/office-workflows.md)

![原对话与新版活动调度台并排，新版排期保留六场活动且无场地冲突](docs/demo/workspace-delivery-current.webp)

打开第一版或逐文件查看修订差异。点「修改此版本」即可在原对话接着改。

![网站交付的版本差异与原对话并排显示](docs/demo/workspace-diff-current.webp)

活动案例使用虚构业务资料与预设模型回复。

## 直接找系统 Bot

在 **Bot 广场** 打开招聘助理、找技能、创建技能或创建连接器，描述想办的事。招聘助理给出可编辑的 Bot 草案，技能助手交付可检查的包，连接器助手把授权入口或源码交回对话。再次打开会回到原会话。

![Bot 广场首页同时展示四位可直接开始对话的系统 Bot](docs/demo/bot-gallery-current.webp)

任务需要不同角色时，可以创建工作组。按名称或职责查找 Bot，确认已选成员后就能开始对话。

<p align="center"><img src="docs/demo/create-group-current.webp" width="540" alt="创建工作组时可查看已选 Bot，底部提供创建入口"></p>

## 审查技能包，再装到需要的 Bot

技能可以包含 `SKILL.md`、脚本、参考资料和模板。以「数据质量核对」为例，可以先展开检查清单，核对包内的 CSV 模板和 Python 脚本，再把完整技能包装到研究员。 [技能包与脚本执行](docs/bot-models-and-skills.md)

<p align="center"><img src="docs/demo/skill-package-current.webp" width="650" alt="数据质量核对已安装到研究员，界面展开了技能包文件和检查清单"></p>

## 连接应用并核对可用工具

**连接应用** 提供 22 项 MCP 预设。界面标明连接状态和登录方式，实际可用的工具取决于服务商及账号权限。图中 Exa 已连接，可在无登录分类查找公开资料工具。 [应用连接说明](docs/app-connections.md)

![应用目录显示实际连接的 Exa 与其他无需登录的公开资料工具](docs/demo/app-directory-current.webp)

## 在聊天里发送语音

一段录音可以先试听再发送，最长 60 秒。在原对话或回复线程中打开语音胶囊，就能继续播放。

![聊天中的语音胶囊显示播放控制、进度和时长](docs/demo/voice-recording-current.webp)

## 快速开始

**已有工作空间**可以通过管理员提供的地址登录。连接客户端支持 Apple 芯片 Mac 和 Windows x64，Windows 版请完整解压后启动。Linux x64 服务包支持自托管。电脑操作按执行端授权启用。 [下载版本](https://github.com/zhiruiai/aihubot/releases) · [桌面端安装说明](docs/desktop-client.md) · [Linux 部署](server/api/deployment/README.md#install-and-configure)

**从源码运行**需要 Rust、Node.js 22.19 或以上版本，以及 npm。

~~~sh
git clone https://github.com/zhiruiai/aihubot.git
cd aihubot
npm ci
npm run configure:local
npm run dev
~~~

打开终端显示的产品地址，进入 **设置 → 模型配置**。在服务商里选 **免费试用 · Kilo**，然后点 **保存并用于对话**。已配置过模型时，先保存试用配置，再按需点 **设为默认**。无需注册 Kilo 或填写 API Key。试用按 IP 限流，服务商可能保留输入和输出，请使用示例资料。 [Kilo 免费模型与数据说明](https://kilo.ai/docs/gateway/models-and-providers#kilo-autofree)

也可以用临时空间试用文件交付。 [开发预览](CONTRIBUTING.md#run-a-sample-task-locally)

## 架构与许可

Web 与 Electron 共用 React 界面。Rust 管理工作区数据、任务和权限。Pi 在独立 Worker 中调用所选模型，工具执行由 Rust 校验。可通过 MCP 连接外部工具，移动端提供 Flutter 源码。 [系统架构](docs/architecture.md) · [协议与能力范围](docs/capabilities-and-protocols.md)

项目原创代码采用 MIT 许可。随附的头像、技能和依赖保留各自许可。 [贡献指南](CONTRIBUTING.md) · [问题反馈](https://github.com/zhiruiai/aihubot/issues) · [安全反馈](SECURITY.md) · [许可证](LICENSE) · [第三方声明](THIRD_PARTY.md)

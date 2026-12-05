<h1 align="center"><img src="web/public/icon-192.png" width="66" height="66" alt=""><br>aihubot</h1>

<p align="center"><strong>让同事和各自的 Bot 在同一个群里审稿、定案、交付文件。</strong></p>

<p align="center">简体中文 · <a href="README.md">English</a> · <a href="#快速开始">快速开始</a> · <a href="https://github.com/zhiruiai/aihubot/releases">下载客户端</a></p>

销售希望尽快签约，交付负责人担心验收条款不清。把两个人、合同草稿和各自的 Bot 拉进同一个群，逐条确定付款条件和整改期限，再让合同主笔交付可编辑的 Word。下次有人问「这条是谁确认的」，群里就能找到决定、确认人和当时的文件。

![合同会审群中的 Word 第三版、已确认的整改期限，以及参与会审的同事和 Bot](docs/demo/hitl-contract-room.png)

## 真人与 Bot 在同一个群里工作

一个人可以直接用个人空间和 Bot 开工。需要同事参与时，在共享服务上建群并发出邀请。同事用自己的账号加入，可以 @ 负责人确认，也可以 @ Bot 改稿。群头像由最多九位成员的个人头像和 Bot 形象拼成。群详情里能看到每个 Bot 属于谁、谁负责确认跟进事项。

### 会审合同，交付可编辑的 Word 修订稿

销售指出初稿的付款与验收条款有歧义。交付负责人确认逐店签收、同步成功率达到 99%，并约定验收单签署后 15 个工作日内支付 40% 尾款。Bot 据此修订合同，把 Word 第二版发回群里。 [Word 交付截图](docs/demo/hitl-contract.webp)

复审时，Bot 在原群提醒指定同事。交付负责人确认 5 个工作日的整改期限后，Bot 把第三版 Word 发回群里，第二版仍可从对话中下载。

![同事在群里与 Bot 审阅合同并收到修订后的 Word 文件](docs/demo/hitl-contract-flow.webp)

### 共拟三周实施方案

产品和交付同事确定 2 小时内首次分派工单的目标。Bot 对比全自动和人工复核试点，负责人选定试点后，Bot 交付包含验收项和回退条件的三周实施建议。 [查看操作过程](docs/demo/hitl-plan-flow.webp)

![同事与 Bot 在同一个群聊里评审实施方案](docs/demo/hitl-plan.webp)

### 从小学一年级到高三，在年级群里找老师

打开 **Bot 广场 → 团队模板**，选小学、初中或高中，再选孩子的年级。一年级到高三的 12 套辅导组都可以先浏览，确认后才会在工作区创建所选群组和老师。给老师发题时使用空间配置的工作模型。升级已有空间会保留原来的群和学习记录。

广场里的老师共用你在设置中选定的 Bot 头像主题，各学科用颜色区分。群头像由成员的实际头像拼成，切换主题、修改老师的颜色或增减成员，拼图都会随之更新。点击群名可查看成员、分工和负责人。[七年级群聊实景](docs/demo/school-group-members.webp) · [对照群头像与六位老师](docs/demo/school-group-avatar-detail.webp)

![Bot 广场中的分年级辅导组，可查看各年级的学科老师和分工](docs/demo/school-grade-tutors.webp)

例如，在「七年级辅导组」@ 七年级数学老师，发一句「我把 3(x+2) 写成了 3x+2，先给我一个提示」。孩子可以把自己的修正过程发回同一个群，再请老师用一道变式检验。小学一年级的 6–10 加减法和七年级的一元一次方程另配有人教版对应单元的原创互动练习。家长可以问今晚陪练时该观察什么，也可以在群里约老师带一道新题回来。[学生与家长群聊实测](docs/demo/school-family-coaching.webp) · [辅导方法与复习安排](docs/education.md)

家长选择先试答、再提示。辅导老师把方程里漏乘的步骤发进群，探险教练提示分配律。老师修正展开过程，并用代入核对一道变式。 [查看操作过程](docs/demo/hitl-learning-flow.webp)

![家长、辅导老师与 Bot 在同一个群里讨论七年级方程练习](docs/demo/hitl-learning.webp)

### 与同事直接沟通

同事私聊、协作群和 Bot 对话共用同一套输入框。可以发送带波形的语音消息、插入表情，也可以从同事私聊发起一对一语音通话。挂断后可以在聊天记录里查看通话时长。

![同事私聊中的波形语音、表情回复和通话记录](docs/demo/hitl-private-chat.png)

以上画面在本地桌面开发版录制，使用示例项目和测试账号。当前下载与部署方式见[快速开始](#快速开始)。

## 让 Bot 按计划主动跟进

- **群内跟进。** 在群详情里可以查看每个 Bot 的归属。房主可以为一条具体消息安排 Bot、真人确认人和截止时间。到点后 Bot 在原群提醒，确认人可以标记完成，房主可以取消跟进。
- **每日主动跟进。** 在个人空间选择主 Bot，启用「每天主动跟进」。主 Bot 按你设定的时间，根据空间里已有的信息，在自己的对话里提出值得关注的进展和下一步。
- **例行任务。** 打开「例行任务」，或在聊天里说明要做什么。核对指令、频率、时区和负责人后保存。你可以立即试跑、暂停未来执行，也可以从运行历史打开原结果。 [在聊天里安排例行任务](docs/routine-chat.md)

## 交付、检查，再接着做

- **让辅导 Bot 把图和短片发到群里。** 在模型配置中启用图片和视频生成，然后在群里 @ 老师：「做一张上弦月讲解图和一段从上弦月到满月的短片，检查后一起发群。」老师核对图中的明暗方向，抽查短片里的月相变化，修正后重新检查成品。公共生成服务不可用时，老师可以按球面光照关系完成课件，群内对应附件会标明「天文模型示意图」或「天文模型动画」。[媒体模型设置](docs/bot-models-and-skills.md#generate-images-and-videos-in-chat)
- **在原对话打开成果。** Bot 交付的图片可以在消息里点开看大图，短片可以就地播放。对话里分享的网络图片和视频直链，点一下即可从来源加载。网站交付可以打开旧版、逐文件对比改动，再点「修改此版本」回到原对话继续改。 [月相图和动画的聊天实拍](docs/demo/chat-media-delivery.webp) · [文件预览与下载](docs/file-previews.md)
- **为任务找对 Bot。** 在 Bot 广场告诉招聘助理服务对象和交付要求，查看拟定的职责与专业技能包，确认后直接进入新 Bot 对话。已有 Bot 可以找技能助理补装技能，也可以审阅并安装来自 GitHub 的开源技能包。 [Bot 与团队模板](docs/bot-templates.md)
- **审过技能和连接工具再使用。** 先看技能包里的指令、脚本和配套文件，再启用。在「连接应用」通过 MCP 连接服务，并查看该连接可使用的工具。 [技能与模型](docs/bot-models-and-skills.md) · [应用连接](docs/app-connections.md)

<img src="docs/demo/chat-media-delivery.webp" width="500" alt="辅导老师在原群交付已核对的讲解图和可播放的天文模型动画，短片显示已抽查九帧。">

![网站交付的版本对比与原对话并排显示](docs/demo/workspace-diff-current.webp)

## 工作空间由你控制

- **在同一个群里使用各自的电脑。** 两位同事分别在桌面客户端选好工作文件夹，再把自己的 Bot 带入群。销售可以 @ 自己的 Bot 读报价，交付可以 @ 自己的 Bot 核对工期；群里的回复会标明是哪位成员的电脑完成了操作。[设置我的电脑](docs/computer.md#共享群里的我的电脑)
- **决定运行位置。** 自托管时，工作区数据和交付文件保存在你部署的服务器。macOS 本机个人空间预览可以直接启动内置服务，免注册使用。真人共享群使用成员都能访问的服务。 [桌面客户端](docs/desktop-client.md) · [自托管部署](server/api/deployment/README.md#install-and-configure)
- **选择模型并管理工具权限。** 在空间里保存自己的模型配置，也可以为个别 Bot 指定模型。模型请求发往你配置的服务商。连接应用和操作电脑按你授予的权限执行。 [配置模型](docs/bot-models-and-skills.md) · [电脑操作与授权](docs/computer.md)
- **给每个 Bot 一个专属形象。** 用取色器或 HEX 色值搭配身体和眼睛颜色，直接预览切面水晶、镜面铬等 12 种材质。在「设置 → Bot 形象」可预览社区角色工作时的两道环绕光带，为这台设备选择 Open Bot Avatar 原色或 OpenMausBot 多色彗尾。[查看形象设置实拍](docs/demo/bot-appearance-studio.webp)

| Open Bot Avatar · 环绕光带 | OpenMausBot · 彩色彗尾 |
| :---: | :---: |
| <img src="docs/demo/open-bot-avatar-ribbons.webp" width="96" alt="Open Bot Avatar · 环绕光带"> | <img src="docs/demo/openmausbot-comets.webp" width="96" alt="OpenMausBot · 彩色彗尾"> |

## 让一个 Bot 或一支团队开发软件

已有项目可以直接交给「编程助手」。需要独立评审时，从「Bot 广场 → 团队模板」创建「软件产品交付团队」，把项目位置和验收条件发给负责人。例如，让团队修复一个发布检查：没有运行任何测试时应阻止发布，所有测试都通过时仍可放行。

在 Bot 的回复里可以展开它实际查阅的工程技能，看到版本和方法文件。成员用工作区工具修改源码后，负责人会收到文件路径和版本哈希。QA 可以按这份交接核对源码，在已授权的电脑上运行回归，把失败用例退回给开发。 [软件团队的分工与交接](docs/software-product-team.md)

在本机实测中，两个 Bot 围绕这段发布检查做了三轮。第二轮支持逐条到达的检查结果后，审查 Bot 发现旧流水线传入 `None` 会报错。用户确认「没有检查结果就阻止发布」，开发 Bot 修复，审查 Bot 重新运行了全部 7 项回归测试。

<img src="docs/demo/engineering-review.webp" width="570" alt="桌面开发群第二轮审查，包含边界测试、兼容性发现和实际查阅的两份 Superpowers 方法文件">

## 快速开始

**在自己的 Mac 上开始。** 打开内置个人空间的 Apple 芯片版 DMG，把 aihubot 拖到「应用程序」，打开后选择 **在这台电脑开始**。首次进入个人空间会引导你连接工作模型。可以填自己的 API Key、连接本地兼容服务，或选择免密钥试用 Kilo。设置一次，各年级老师即可共用。你也可以先浏览群组，稍后从 **设置 → 模型配置** 继续。

要让更多老师一起备课，从侧栏的 **＋** 新建群聊，选择所需的 Bot，填写群名即可。已有辅导群也可以在群设置里继续添加成员，用 @ 指定回答的人。

**连接已有工作空间。** 在浏览器或桌面连接客户端中打开管理员提供的服务地址。发布页提供 Apple 芯片 Mac 和 Windows x64 连接客户端，以及用于自托管的 Linux x64 服务包。Windows 版请完整解压后启动。 [下载版本](https://github.com/zhiruiai/aihubot/releases) · [安装与连接](docs/desktop-client.md)

真人语音通话在共享服务上通过 WebRTC 建立。双方需要登录，并在 HTTPS 或本机地址授予麦克风权限。跨网络需要中继时，在 Rust 服务的私有配置中添加 `voiceIceServers`。每项填写 `urls` 数组，可按 TURN 服务要求填写 `username` 和 `credential`。已登录账号会收到所配置的 ICE 凭据，静态 TURN 凭据适用于用户均可信的部署。

**从源码运行。** 准备 Rust、Node.js 22.19 或以上版本，以及 npm。

```sh
git clone https://github.com/zhiruiai/aihubot.git
cd aihubot
npm ci
npm run configure:local
npm run dev
```

打开终端显示的地址，在 **设置 → 模型配置** 保存自己的模型并设为默认。第一次可以让 Bot 整理几行示例纪要，在对话里交付 Markdown 文件。 [运行本地样例](CONTRIBUTING.md#run-a-sample-task-locally)

## 架构与许可

Web 和 Electron 共用 React 界面。Rust 管理工作区数据、权限和调度。Pi 在独立进程里调用所选模型，工具请求由 Rust 核验。MCP 用于连接外部工具，移动端提供 Flutter 源码。 [系统架构](docs/architecture.md) · [能力与协议](docs/capabilities-and-protocols.md)

Windows 和 Linux 桌面客户端随附同一套中英文字体，离线也可使用。再次打开产品站或运营站时，浏览器可以复用带内容指纹的脚本、样式和字体。登录页、接口响应和私人文件都不进入这项长期缓存。

在 Chromium 中对同一生产构建实测，产品登录页的 4 个带指纹资源首次传输 11.13 MB，再次访问为 0 字节。运营登录页对应为 11.10 MB 和 0 字节。该数字只统计这 4 项，页面 HTML 和接口请求另计。

项目原创代码采用 MIT 许可。随附素材与依赖保留各自许可。 [许可证](LICENSE) · [第三方声明](THIRD_PARTY.md) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md)

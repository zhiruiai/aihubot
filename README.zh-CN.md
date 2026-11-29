<h1 align="center"><img src="web/public/icon-192.png" width="66" height="66" alt=""><br>aihubot</h1>

<p align="center"><strong>一个可以自托管的工作空间，支持独自用 Bot 做事，也支持与同事协作。</strong></p>

<p align="center">简体中文 · <a href="README.md">English</a> · <a href="#快速开始">快速开始</a> · <a href="https://github.com/zhiruiai/aihubot/releases">下载客户端</a></p>

把任务交给 Bot，在原对话打开文件或网站，核对结果后继续改。遇到每周整理资料、每天跟进进度这类重复工作，可以指定负责的 Bot、任务要求和运行时间，再回到对话查看结果。

## 真人与 Bot 在同一个群里工作

**桌面开发版预览。** 空间拥有者发出群聊邀请，同事使用各自的账号加入，访问该群的对话和共享文件。在群里可以互相 @，也可以 @ Bot 核对草稿或更新文件。人在环（HITL）的分工很明确。人定规则、做取舍、确认最终稿，Bot 核对依据、标出风险，把修订后的文件交回原群。

同事私聊、协作群和 Bot 对话使用同一套输入框。可以发送带波形的语音消息、插入表情，也可以在同事私聊中发起一对一语音通话。挂断后可以在聊天记录里查看通话和时长。

![同事私聊中的波形语音、表情回复和通话记录](docs/demo/hitl-private-chat.png)

### 会审合同，交付可编辑的 Word 修订稿

销售指出初稿的付款与验收条款有歧义。交付负责人确认逐店签收、同步成功率达到 99%，并约定验收单签署后 15 个工作日内支付 40% 尾款。Bot 据此修订合同，把 Word 第二版发回群里。 [群聊与成员](docs/demo/hitl-contract-room.png) · [Word 交付截图](docs/demo/hitl-contract.webp)

复审时，Bot 在原群提醒指定同事。交付负责人确认 5 个工作日的整改期限后，Bot 把第三版 Word 发回群里，第二版仍可从对话中下载。

![同事在群里与 Bot 审阅合同并收到修订后的 Word 文件](docs/demo/hitl-contract-flow.webp)

### 共拟三周实施方案

产品和交付同事确定 2 小时内首次分派工单的目标。Bot 对比全自动和人工复核试点，负责人选定试点后，Bot 交付包含验收项和回退条件的三周实施建议。 [查看操作过程](docs/demo/hitl-plan-flow.webp)

![同事与 Bot 在同一个群聊里评审实施方案](docs/demo/hitl-plan.webp)

### 家长和老师一起辅导七年级数学

家长选择先试答、再提示。辅导老师把方程里漏乘的步骤发进群，探险教练提示分配律。老师修正展开过程，并用代入核对一道变式。 [查看操作过程](docs/demo/hitl-learning-flow.webp)

![家长、辅导老师与 Bot 在同一个群里讨论七年级方程练习](docs/demo/hitl-learning.webp)

以上画面在本地桌面开发版录制，使用示例项目和测试账号。当前下载与部署方式见[快速开始](#快速开始)。

## 让 Bot 按计划主动跟进

- **群内跟进。** 在群详情里可以查看每个 Bot 的归属。房主可以为一条具体消息安排 Bot、真人确认人和截止时间。到点后 Bot 在原群提醒，确认人可以标记完成，房主可以取消跟进。
- **每日主动跟进。** 在个人空间选择主 Bot，启用「每天主动跟进」。主 Bot 按你设定的时间，根据空间里已有的信息，在自己的对话里提出值得关注的进展和下一步。
- **例行任务。** 打开「例行任务」，或在聊天里说明要做什么。核对指令、频率、时区和负责人后保存。你可以立即试跑、暂停未来执行，也可以从运行历史打开原结果。 [在聊天里安排例行任务](docs/routine-chat.md)

## 交付、检查，再接着做

- **在原对话打开成果。** 预览和下载文件。网站交付可以打开旧版、逐文件对比改动，再点「修改此版本」回到原对话继续改。 [文件预览与下载](docs/file-previews.md)
- **为任务找对 Bot。** 在 Bot 广场直接和招聘助理、找技能、创建技能或创建连接器聊天，也可以从团队模板开始，或选择几个 Bot 建工作组。 [Bot 与团队模板](docs/bot-templates.md)
- **审过技能和连接工具再使用。** 先看技能包里的指令、脚本和配套文件，再启用。在「连接应用」通过 MCP 连接服务，并查看该连接可使用的工具。 [技能与模型](docs/bot-models-and-skills.md) · [应用连接](docs/app-connections.md)

![网站交付的版本对比与原对话并排显示](docs/demo/workspace-diff-current.webp)

## 工作空间由你控制

- **决定运行位置。** 自托管时，工作区数据和交付文件保存在你部署的服务器。macOS 本机个人空间预览可以直接启动内置服务，免注册使用。真人共享群使用成员都能访问的服务。 [桌面客户端](docs/desktop-client.md) · [自托管部署](server/api/deployment/README.md#install-and-configure)
- **选择模型并管理工具权限。** 在空间里保存自己的模型配置，也可以为个别 Bot 指定模型。模型请求发往你配置的服务商。连接应用和操作电脑按你授予的权限执行。 [配置模型](docs/bot-models-and-skills.md) · [电脑操作与授权](docs/computer.md)

## 快速开始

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

项目原创代码采用 MIT 许可。随附素材与依赖保留各自许可。 [许可证](LICENSE) · [第三方声明](THIRD_PARTY.md) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md)

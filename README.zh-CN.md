# Ai-HuBot

[English](README.md) · [下载](https://github.com/zhiruiai/aihubot/releases) · [快速开始](#快速开始)

Ai-HuBot 是一个让同事和各自的 Bot 在同一个群里共同写稿、评审、交付文件的工作空间。一个人也可以直接使用个人空间，无需先建立通讯录。

![销售、交付、财务在群里和各自的 Bot 会审合同并接收 Word 修订稿](docs/demo/workspace-contract-review.png)

*桌面与网页截图来自演示工作空间，使用示例账号与合同。*

## 人和 Bot 怎样一起审一份合同

销售负责人今天要发出合同，交付负责人在群里指出了一个问题。草稿写着「验收后付尾款」，却没约定多家门店分别由谁签收。

1. **起草。** 销售把草稿发到群里，@ 自己的 Bot，找出所有涉及验收的条款。
2. **定案。** 交付确认每家门店分别签收，财务确认签署验收单后 15 个工作日内支付 40% 尾款。法务可以直接在群里复核改过的表述。
3. **交付与追踪。** 负责改稿的 Bot 把可编辑的 `.docx` 发回群里。对于还没定下的条款，群主可以指定 Bot 按时提醒具体的评审人。评审人在原对话里确认，前一版文件和促成修订的决定都能回看。

这就是人在环中的协作（HITL）。群里可以有多位真人负责人，成员列表能看到每个 Bot 属于谁。同事可以互相 @、发语音，也可以把定稿转发到另一个群。

## 从主 Bot 开始工作

点侧栏顶部带皇冠的头像，直接进入主 Bot 对话。点消息上方的头像和名字，可以查看它的资料、技能和记忆。进入 Bot 群后，同一位置显示成员组合头像和群名，点开就能查看群详情。

会话列表把名称和时间放在第一行，最新消息放在下一行。五人群显示三位成员的头像和「+2」。收起侧栏后，仍可通过同一组头像找到原来的群。[展开侧栏](docs/demo/sidebar-expanded.png) · [收起侧栏](docs/demo/sidebar-collapsed.png)

![侧栏中的主 Bot 头像入口和打开的聊天界面](docs/demo/workspace-primary-bot.png)

在 Bot 对话里输入 `/`，可以搜索当前可用的技能。输入 `@`，可以按名称选择 Bot 或技能。在共享群里，`@` 可以点名同事或 Bot。要在个人 Bot 对话中使用外部工具，先到「连接应用」完成连接，再点输入框旁的 **+** 选择。[技能与模型](docs/bot-models-and-skills.md) · [连接应用](docs/app-connections.md)

[查看 `/` 技能列表](docs/demo/workspace-skill-picker.png) · [查看 `@` 成员和技能列表](docs/demo/workspace-mention-picker.png)

### 试做第一个任务

从 **Bot 广场 → 团队模板** 选择孩子的年级。小学一年级到高三共 12 套辅导群，确认后，选中的老师和群才会出现在个人空间。可以先在七年级辅导群里发一句。

> 我把 3(x + 2) 展开成了 3x + 2。先给我一个提示，让我自己再试一次。

孩子说出订正的理由后，老师可以换一道题检验是否掌握。家长也可以约老师在原群里带孩子复习。需要做软件时，广场另有软件产品交付团队，可以让开发和测试 Bot 围绕同一条验收条件修改、复核。[分年级辅导与复习](docs/education.md) · [软件产品交付团队](docs/software-product-team.md)

![七年级数学辅导组的互动练习，学生在等式天平上找出漏乘的一步](docs/demo/grade-seven-equation.png)

## 快速开始

| 使用场景 | 入口 |
| --- | --- |
| 与同事一起工作 | 在浏览器打开团队的服务地址，或下载 Apple 芯片 Mac、Windows x64 的桌面连接客户端。登录后建共享群、邀请同事，从成员列表选择「带入我的 Bot」。自托管可使用 Linux x64 服务包。[下载](https://github.com/zhiruiai/aihubot/releases) · [部署指南](server/api/deployment/README.md#install-and-configure) |
| 在自己的 Mac 上工作 | 可以从源码构建内置个人空间的 Apple 芯片 Mac 开发预览版，打开后选择「在这台电脑开始」。发布页上的桌面 ZIP 用于连接已有服务。[桌面端安装说明](docs/desktop-client.md) |

**选好工作模型。** 在 **设置 → 模型配置** 填写服务商、模型名称和密钥，或使用兼容的本地模型地址。可以全空间共用一个默认模型，也可以把已保存的配置单独分配给某个 Bot。请求会发往选定的模型服务。

桌面端首次打开新的个人空间，可以连接模型，也可以稍后配置。选择想做的事，Bot 对话会准备一条可编辑的草稿，也可以直接跳过。通过 **+ → 创建 Bot** 给新 Bot 起名、选头像。创建后直接进入对话，按角色提供起步任务，确认草稿后再发送。

**选好工作文件夹。** 连接共享服务时，由服务端调用模型。每位同事可以在桌面客户端为自己的 Bot 授权一个本机文件夹。本人在群里明确 @ 自己的 Bot 执行受支持的文件操作时，由本人的客户端处理。带入 Bot 后，主人的私人应用凭据仍保存在原空间，群成员可以看到发到群里的回复。[执行位置与权限](docs/architecture.md#personal-folders-in-shared-groups)

### 从源码运行

准备稳定版 Rust、Node.js 22.19 或以上版本和 npm。克隆仓库后即可启动开发服务。

```sh
git clone https://github.com/zhiruiai/aihubot.git
cd aihubot
npm ci
npm run configure:local
npm run dev
```

打开终端输出的工作空间地址，配置模型即可使用。只想先试一次文件交付，也可以用脚本模型跑[本地示例](CONTRIBUTING.md#run-a-sample-task-locally)。

[系统架构](docs/architecture.md) · [文件预览](docs/file-previews.md) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY.md)

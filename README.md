# Ai-HuBot

[简体中文](README.zh-CN.md) · [Download](https://github.com/zhiruiai/aihubot/releases) · [Quick start](#quick-start)

Ai-HuBot is a shared workspace where colleagues and their own Bots can write, review, and deliver a file in one group chat. You can also work with a Bot on your own. A personal workspace needs no contacts list.

![A contract review in a shared group with sales, delivery, finance and their Bots](docs/demo/workspace-contract-review.png)

*The desktop and web screenshots use a demonstration workspace and sample content.*

## A contract review with people in the loop

The sales lead wants to send a contract today. Delivery spots a problem before it goes out. The draft says the final payment is due “after acceptance,” but never says who signs off when the rollout covers several stores.

1. **Draft.** Sales shares the draft and mentions their Bot to locate every clause that depends on acceptance.
2. **Decide.** Delivery confirms that each store signs separately. Finance confirms that the final 40% is due within 15 business days of sign-off. Legal can review the revised wording in the same group.
3. **Deliver and follow up.** The drafting Bot attaches the revised `.docx`. The group owner can assign a Bot to remind a named reviewer about an unresolved clause. The reviewer confirms in the original conversation, alongside the earlier file and the decision that changed it.

This is human-in-the-loop (HITL) collaboration. The group can have several human leads, and the member list identifies each Bot’s owner. A colleague can mention another person, reply by voice, or forward the agreed file to another group.

## Work with your Bot

The portrait with the crown at the top of the sidebar opens your primary Bot. Click its name above the messages to open its files, skills, and memory. In a Bot group, the same control shows the group’s member portraits and opens its details.

In the conversation list, the latest message appears below the name and time. A five-member group shows three member portraits and `+2`. Collapse the sidebar to keep those same portraits in a single column. [Expanded sidebar](docs/demo/sidebar-expanded.png) · [Collapsed sidebar](docs/demo/sidebar-collapsed.png)

![Primary Bot in the sidebar with its conversation open](docs/demo/workspace-primary-bot.png)

Type `/` to search the skills available in the current Bot conversation. Type `@` to choose a Bot or a skill by name. In shared groups, use `@` to address colleagues and Bots. To use an external tool in a personal Bot chat, connect it under **Connect apps**, then select it from **+** beside the message. [Skills and models](docs/bot-models-and-skills.md) · [App connections](docs/app-connections.md)

[See the `/` skill picker](docs/demo/workspace-skill-picker.png) · [See the `@` member and skill picker](docs/demo/workspace-mention-picker.png)

### Try your first task

Open **Bot Gallery → Team templates** and choose a tutoring group for the student’s grade, from grade 1 through grade 12. Confirm one template to add that team to your workspace. In the grade 7 group, send this to the math teacher.

> I expanded 3(x + 2) as 3x + 2. Give me one hint, then let me try again.

After the student explains their correction, the teacher can offer a new problem. A parent can schedule a follow-up in the same group. For software work, the gallery also includes a team with development and QA roles that can review changes against an agreed acceptance test. [Tutoring and follow-up](docs/education.md) · [Software product team](docs/software-product-team.md)

![The grade 7 tutoring group’s interactive balance exercise asks the student to spot the missed multiplication](docs/demo/grade-seven-equation.png)

## Quick start

| Where you want to work | How to start |
| --- | --- |
| With colleagues | Open your team’s service URL in a browser, or download the Apple silicon Mac or Windows x64 desktop connector. Sign in, create a shared group, invite a colleague, and use **Bring my Bot** in the member list. A Linux x64 service package is available for self-hosting. [Downloads](https://github.com/zhiruiai/aihubot/releases) · [Deployment](server/api/deployment/README.md#install-and-configure) |
| On your own Mac | In the Apple silicon desktop build that bundles the personal workspace, choose **Start on this computer**. You can build this personal workspace preview from source. The published desktop ZIPs connect to an existing service. [Desktop setup](docs/desktop-client.md) |

**Choose your model.** In **Settings → Models**, enter your provider, model name, and credentials or compatible local endpoint. Set a workspace default, or assign a saved profile to a particular Bot. Requests go to the provider you select.

When you first open a new personal workspace in the desktop client, you can connect a model or do it later. Choose a starting task to open your Bot chat with an editable draft, or skip directly to the conversation. To make another Bot, choose a name and an avatar from **+ → Create a Bot**. The new chat offers starting tasks based on its role. You can review each draft before sending it.

**Choose what to share.** On a shared service, the model runs through the service. In the desktop client, each colleague can grant their Bot access to one folder on their computer. When the owner explicitly mentions that Bot for a supported file operation, the client performs it in the selected folder. Bringing a Bot into a group keeps its owner’s private app credentials in their workspace. Other members can see the reply in the group. [Device routing and permissions](docs/architecture.md#personal-folders-in-shared-groups)

### Run from source

Install stable Rust, Node.js 22.19 or later, and npm. Clone the repository and start the development server.

```sh
git clone https://github.com/zhiruiai/aihubot.git
cd aihubot
npm ci
npm run configure:local
npm run dev
```

Open the workspace URL printed in the terminal and configure your model. To try a sample file delivery with a scripted model, follow the [local walkthrough](CONTRIBUTING.md#run-a-sample-task-locally).

[Architecture](docs/architecture.md) · [File previews](docs/file-previews.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)

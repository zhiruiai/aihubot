<h1 align="center"><img src="web/public/icon-192.png" width="66" height="66" alt=""><br>aihubot</h1>

<p align="center"><strong>People and Bots review the same draft, in the same group, until the file is ready to use.</strong></p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a> · <a href="#quick-start">Quick start</a> · <a href="https://github.com/zhiruiai/aihubot/releases">Download</a></p>

Sales and delivery disagree about when a customer should pay. In Ai-HuBot, they can bring the contract and their own Bots into one group, settle the terms, and download the revised Word file from the conversation. The group keeps the decision, the person who confirmed it, and the earlier draft together.

![The contract group after delivery, with its Word revision, confirmed follow-up, colleagues and their Bots](docs/demo/hitl-contract-room.png)

## Work with colleagues and Bots in one group

Start in a personal workspace with one Bot. When colleagues need to take part, invite them to a group on a shared service. Each person joins with their own account. Mention a colleague for a decision or a Bot for the next revision. The group picture combines the profile photos and Bot avatars of up to nine members. Group details show who owns each Bot and who is responsible for a follow-up.

### Review a contract and deliver the Word revision

Sales spots ambiguity in the draft. Delivery confirms a 99% sync threshold, sign-off for each store, and payment of the final 40% within 15 business days after the acceptance form is signed. The Bot returns an editable Word contract with those changes. [Word delivery](docs/demo/hitl-contract.webp)

For the next review, the Bot reminds the assigned colleague in the group. After the colleague confirms five business days for remediation, the Bot delivers a third Word revision. The prior file remains available in the conversation.

![Colleagues review the contract with Bots and receive the revised Word file in the group](docs/demo/hitl-contract-flow.webp)

### Agree on an implementation plan

Product and delivery set a two-hour target for assigning new tickets. A Bot compares automation options, the reviewer chooses a supervised pilot, and the Bot delivers a three-week plan with acceptance checks and rollback conditions. [Watch the workflow](docs/demo/hitl-plan-flow.webp)

![Colleagues and Bots review the implementation plan in a shared conversation](docs/demo/hitl-plan.webp)

### Work with teachers in a grade 1–12 tutoring group

Open **Bot Plaza → Team templates**, choose primary, middle or high school, then pick the student's grade. You can browse all 12 teams before connecting a model. Only the team you choose joins your workspace. When you ask a question, its teachers use your configured work model. Existing groups keep their conversations when you upgrade.

Every teacher in a starter team inherits your selected Bot avatar theme. Each subject has its own color. The group picture combines those member avatars and updates when you change the theme, edit a teacher’s color, or add or remove a member. Open the group title to see the roster, roles, and team lead. [See the grade 7 group](docs/demo/school-group-members.webp) · [Compare its picture with the six teachers](docs/demo/school-group-avatar-detail.webp)

![Choose a grade-specific teaching team in Bot Plaza](docs/demo/school-grade-tutors.webp)

For example, open the grade 7 group and ask its math teacher for a hint: “I expanded 3(x + 2) as 3x + 2. Where should I look?” The student can post a correction in the same chat and ask for a fresh equation to check their reasoning. The grade 1 unit on addition and subtraction with numbers 6–10 and the grade 7 unit on linear equations also include interactive exercises in Chinese, aligned with the corresponding PEP textbook units. Parents can ask what to observe while the student tries, then schedule the teacher to bring a fresh problem back to the same group. [See the student and parent conversation](docs/demo/school-family-coaching.webp) · [Tutoring and scheduled review](docs/education.md)

A parent asks for an attempt first, then a hint. The tutor shares an equation with a missed term in the expansion. The coaching Bot prompts the tutor to revisit distribution, and the tutor checks the corrected approach on another problem. [Watch the workflow](docs/demo/hitl-learning-flow.webp)

![Parent, tutor, and Bots discuss a grade 7 equation in a shared group](docs/demo/hitl-learning.webp)

### Talk to a colleague

Private chats, group conversations and Bot chats share a composer. Send a playable voice note, insert emoji, or start a one-to-one voice call from a colleague's chat. The conversation records the call duration.

![Private chat with a waveform voice note, an emoji reply, and call history](docs/demo/hitl-private-chat.png)

Recorded in a local desktop build using sample projects and test accounts. For current downloads and hosting instructions, see [Quick start](#quick-start).

## Set a schedule for Bot work

- **Group follow-up.** In the group details, the owner can assign a Bot to follow up on a specific message at a set time. The Bot reminds the named reviewer in the same group. The reviewer confirms completion, and the owner can cancel the follow-up. Bot ownership is shown beside each Bot in the group.
- **Daily check-in.** In your personal workspace, choose a primary Bot and turn on daily check-in. It uses available workspace context to suggest what to follow up on in its conversation, on the schedule you set.
- **Scheduled tasks.** Open **Routines** or describe the task to a Bot in chat. Review the instructions, frequency, time zone, and assigned Bot. You can run a test, pause the schedule, or open a previous result from its run history. [Schedule a task in chat](docs/routine-chat.md)

## Deliver, inspect, and revise

- **Ask a tutor for a diagram and a short film.** Enable image and video generation, then ask the tutor in a group for a first-quarter Moon diagram and a film showing the Moon waxing to full. The tutor checks the lighting in the diagram and samples the exported film. It fixes errors and posts both files together once they pass. If a public media service is unavailable, the tutor can draw the diagram or animate the Moon using a spherical lighting model. Each attachment identifies a scientific diagram or animation made this way. [Media model setup](docs/bot-models-and-skills.md#generate-images-and-videos-in-chat)
- **Open the result where the work happened.** Open an image or play a video right in the conversation, including media a Bot delivers as a workspace file. When a message links to public media, select the preview to load it from the source. For website deliveries, open an earlier version, compare file changes, and continue with **Revise this version**. [Image and video delivery](docs/demo/chat-media-delivery.webp) · [File previews](docs/file-previews.md)
- **Find the right Bot for the job.** Tell the Recruiter who the Bot will help and what it should deliver. Review its role and recommended skill packages, then create it and open the chat. The Skill Assistant can find, review and install a package for an existing Bot, including packages from GitHub. [Bot templates](docs/bot-templates.md)
- **Review tools before granting access.** Inspect a skill package's instructions, scripts, and supporting files before enabling it. Connect apps through MCP and review the tools each connection exposes. [Skills and models](docs/bot-models-and-skills.md) · [App connections](docs/app-connections.md)

<img src="docs/demo/chat-media-delivery.webp" width="500" alt="The tutoring Bot posts a checked diagram and a playable scientific animation. The video card shows nine checked frames.">

![The website delivery shows a version comparison beside the original conversation](docs/demo/workspace-diff-current.webp)

## Control your workspace

- **Use your own computer in a shared group.** Each colleague chooses a folder in the desktop client and brings their Bot into the group. Sales can ask their Bot to read a quote while delivery checks dates on their own device. The reply identifies whose computer completed the operation. [How device routing works](docs/architecture.md#personal-folders-in-shared-groups)
- **Choose where it runs.** On a self-hosted service, workspace data and delivered files are stored on the server you operate. The macOS personal workspace preview starts the bundled service on your computer without a separate sign-up. Shared groups use a service that all participants can reach. [Desktop client](docs/desktop-client.md) · [Deployment](server/api/deployment/README.md#install-and-configure)
- **Choose the model and its access.** Configure your provider and model in workspace settings, and assign a saved profile to a Bot when it needs a different model. Model requests go to your configured provider. Access to connected apps and computers follows the permissions you grant. [Model configuration](docs/bot-models-and-skills.md) · [Computer access](docs/computer.md)
- **Personalize each Bot.** Choose from 12 avatar materials, preview the finish, and set any body and eye color with the color picker or a hex value. In avatar settings, preview community characters with the original Open Bot Avatar ribbons or the multicolor OpenMausBot comets, then choose which plays on this device while a Bot works. [See the appearance settings](docs/demo/bot-appearance-studio.webp)

| Open Bot Avatar · working ribbons | OpenMausBot · multicolor comets |
| :---: | :---: |
| <img src="docs/demo/open-bot-avatar-ribbons.webp" width="96" alt="Open Bot Avatar · working ribbons"> | <img src="docs/demo/openmausbot-comets.webp" width="96" alt="OpenMausBot · multicolor comets"> |

## Develop with a Bot or a team

Give the **Coding Assistant** an existing project and a reproducible problem. For a change that needs independent review, open **Bot library → Team templates → Software Product Team** and give the lead the same project and acceptance criteria. For example, ask the team to fix a release check that approves a build when no tests ran, while keeping passing builds eligible.

The chat reply can show the engineering skill version and the method files the Bot actually opened. When a group member edits registered workspace files, its handoff gives the lead their paths and hashes. QA can reopen that version, run the regression on the authorized computer and send failures back before delivery. [Software team workflow and limits](docs/software-product-team.md)

In one local desktop run, the same two Bots took this check through three revisions. The reviewer caught a compatibility change: an older pipeline sent `None` when checks were unavailable. After the owner confirmed that behavior should still block a release, the developer fixed it and the reviewer reran all seven regression tests.

<img src="docs/demo/engineering-review.webp" width="570" alt="Second review in the desktop development group showing test results, the compatibility finding, and the two Superpowers method files actually read">

## Quick start

**Start on your Mac.** Open the Apple silicon DMG that includes the personal workspace, drag aihubot to Applications, then choose **Start on this computer**. On first launch, connect your own provider with an API key, point the app at a compatible local model, or try Kilo without a key. The grade tutors share this workspace default. You can also explore first and finish setup later in **Settings → Models**.

To bring more teachers together, use **+** in the sidebar, select the Bots you need and name the group. You can also add teachers to an existing tutoring group in its settings and mention the one you want to answer.

**Connect to an existing workspace.** Use your administrator's service URL in a browser or the desktop connector. The release page provides desktop connectors for Apple silicon macOS and Windows x64, and a Linux x64 service package. Extract the Windows ZIP before launching it. [Download](https://github.com/zhiruiai/aihubot/releases) · [Install and connect](docs/desktop-client.md)

One-to-one calls use WebRTC on the shared service. Both people must be signed in, with microphone access on HTTPS or localhost. For calls across networks that require a relay, add your STUN/TURN servers to `voiceIceServers` in the private Rust service config. Each entry accepts a `urls` array and optional TURN `username` and `credential`. Signed-in accounts receive the configured ICE credentials, so reserve static TURN credentials for deployments with trusted users.

**Run from source.** Install Rust, Node.js 22.19 or later, and npm.

```sh
git clone https://github.com/zhiruiai/aihubot.git
cd aihubot
npm ci
npm run configure:local
npm run dev
```

Open the URL printed in the terminal. In **Settings → Models**, save your model profile and set it as the default. Try asking a Bot to organize sample notes and attach the result as a Markdown file. [Run the sample workspace](CONTRIBUTING.md#run-a-sample-task-locally)

## Architecture and license

React powers the web and Electron interface. Rust manages workspace storage, permissions, and scheduling. Pi runs the selected model in an isolated worker, and Rust checks tool requests. MCP connects external tools. Flutter source is available for mobile. [Architecture](docs/architecture.md) · [Capabilities and protocols](docs/capabilities-and-protocols.md)

The desktop client uses the same typefaces on Windows and Linux, including when offline. On return visits, the product and operations sites can reuse fingerprinted scripts, styles and fonts. The Rust service keeps login pages, API responses and private files out of that long-lived cache.

In a Chromium check against the same production build, the four fingerprinted assets on the product sign-in page transferred 11.13 MB on the first visit and 0 bytes on the second. The operations sign-in page went from 11.10 MB to 0 bytes. HTML and API requests are counted separately.

Original code uses the MIT license. Bundled assets and dependencies retain their respective licenses. [License](LICENSE) · [Third-party notices](THIRD_PARTY.md) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

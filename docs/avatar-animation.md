# Avatar animation

The avatar theme in Settings applies to every generated Bot portrait in the workspace. The picker includes five original vector themes (Companions, Pandas, Dinosaurs, Chicks and Elephants), 22 Open Bot Avatar characters and 18 community GrokBot shapes. New workspaces start with Colorful. Each Bot keeps its role color when the workspace switches to another theme, including Classic. A Bot’s explicit body color takes precedence over its role color. Uploaded portraits display the original image.

Members created from a team template share the same base shape and have distinct role colors. The group portrait uses the current members’ own avatars, so changing a teacher’s color or replacing their photo also updates their tile in the group. Older stock teacher and team portraits adopt the workspace theme on upgrade while preserving individual color, photo and finish choices.

The Web and desktop clients render layered SVG artwork. Flutter uses the same character data with native drawing. A Bot moves through idle, thinking, working, waiting for approval, success and failure. Status text provides the same information when motion is disabled.

The browser and desktop clients draw the eyes in SVG. Flutter draws the matching eye layers over the same original artwork. Both consume the [shared geometry and task poses](../shared/avatar-face-motion.json). Recent task completions transition to their final expression. Historical results open with a static expression. Uploaded and shared images keep their original artwork, with gentle body motion while working in the browser and desktop clients; no eye layer is added.

Web pauses the eye animation clock when the artwork leaves the viewport or the page is hidden and respects `prefers-reduced-motion`. Flutter respects the platform animation setting, application lifecycle and `TickerMode`. Task text conveys the state at all sizes, including in a compact sidebar. [Web avatar](../web/src/components/Avatar.tsx) · [Flutter avatar](../mobile/lib/widgets/bot_avatar.dart)

Web and desktop keep a working Bot's eyes and gentle body movement active for the
duration of its task, including tool execution and result finalization after text
streaming ends. The sidebar, chat header and live message use that Bot's actual
activity. Historical messages remain still, and group avatars identify the member
doing the work. Continuous motion pauses offscreen and when the app is hidden;
reduced-motion preferences retain the status and expression without movement.

Community collections use their own eye geometry, clipped to their native body outlines. The [shared packs](../shared/avatar-packs/README.md) retain their source parameters and notices. Open Bot Avatar supplies three native moods, mapped to the task states; GrokBot supplies 25 expressions and 39 behavior records. aihubot adapts their timing to its existing lifecycle instead of loading a second animation runtime. The desktop and Web clients bundle the Open Bot Avatar state and frame renderer locally. They draw the two working ribbons in depth-zero mode over the existing vector artwork.

During a live task, two working ribbons pass behind the silhouette on the far side and in front on the near side. They follow a tilted hoop, with rounded ends, a narrower tail and a color gradient along each segment. At avatar sizes of 24 CSS pixels and up, the first sweep begins after 1.2–2.4 seconds and lasts 1.5 seconds. Later sweeps follow a 7.5-second cadence with up to 1.5 seconds of character-specific delay. The picker opens inside the first sweep when a character receives focus, hover or selection. Static group portraits, historical messages and reduced-motion mode keep the artwork still.

The desktop and Web clients use the public `computePose` and `avatarFrame` functions from `open-bot-avatar@0.5.2`. The upstream working state defines three to five lanes. aihubot shows the innermost two at chat sizes and preserves the source polygons, per-segment gradients and front/back ordering. The OpenMausBot option colors these same lanes with its character-seeded comet palette. Switching colors preserves the working clock. The state renderer also supplies the idle breathing, thinking tilt and working posture. The geometry packs continue to supply each character's silhouette and eyes. [Working-state timing and pose, MIT](https://github.com/DominikScholz/open-bot-avatar/blob/e10afe49d46da8ffcc6545f5d6e8ba1de4ea8c5d/packages/core/src/motion.ts) · [Ribbon geometry](https://github.com/DominikScholz/open-bot-avatar/blob/e10afe49d46da8ffcc6545f5d6e8ba1de4ea8c5d/packages/core/src/effects.ts) · [Color and paint ordering](https://github.com/DominikScholz/open-bot-avatar/blob/e10afe49d46da8ffcc6545f5d6e8ba1de4ea8c5d/packages/core/src/render.ts)

Community GrokBot's eyes rotate along a sphere and disappear on the far side. Bean, Tablet and Cloud also narrow during a turn. Entering the working state plays its 1.2-second head turn once. The face then looks forward for the rest of the task. [GrokBot spin controller](https://github.com/nasawz/GrokBot/blob/bb7b634b029a6c99121cb74954020ddfc8c07acf/lib/src/grokbot.dart) · [Eye projection](https://github.com/nasawz/GrokBot/blob/bb7b634b029a6c99121cb74954020ddfc8c07acf/lib/src/geometry.dart) · [Body and eye painter, BSD-3-Clause](https://github.com/nasawz/GrokBot/blob/bb7b634b029a6c99121cb74954020ddfc8c07acf/lib/src/grokbot_painter.dart)

## Design references

xAI describes using recognizable silhouettes and task expressions to communicate activity at sidebar sizes. Its public design article documents the interaction and artwork. Novra separately published an independent Rive concept with state transitions and pointer-driven gaze. [xAI design article](https://x.ai/news/designing-grok-bot#what-are-they-doing) · [Novra case study](https://www.novra.design/case-studies/grokbot)

The [grok-icon-study](https://github.com/blessonism/grok-icon-study) reference shows
how character state coordinates separate body poses, eye expressions, gaze and
blinking. aihubot applies that interaction principle to its existing artwork
and animation clock. Its work movement lasts as long as the task; completion
settles into a still expression. The study's extracted artwork and engine code
are not bundled.

| Project | Verified scope |
| --- | --- |
| BoopFace (MIT) | Browser component with its own robot shell, SVG eye poses and timed expression transitions. The public Web component does not expose a way to mount expressions on arbitrary SVG artwork. [Pinned source and license](https://github.com/CX-ArtLab/BoopFace/tree/24ee5f698e58fa4f131b5ae7827373814e191f4c) |
| Open Bot Avatar (MIT) | Validated JSON describes a single silhouette and its eyes. The repository provides browser animation and static SVG export. Its schema and rendering suit simple custom shapes. [Pinned source and license](https://github.com/DominikScholz/open-bot-avatar/tree/921907e614fb40e76c249bf8684d8619a8a3bf0f) |
| GrokBot Web and GrokBot Flutter (BSD-3-Clause) | Community implementations with eye-shape interpolation. The Web project ports the Flutter project's expressions to Canvas. [Web source](https://github.com/Coiggahou2002/grokbot-web/tree/616c1dd451f105a10a903e01eed8f82370968681) · [Flutter source](https://github.com/nasawz/GrokBot/tree/bb7b634b029a6c99121cb74954020ddfc8c07acf) |
| Rive (MIT runtimes) | Web and Flutter runtimes can play authored Rive assets and state machines. Using them would require new animation assets for the aihubot characters. [Web runtime](https://github.com/rive-app/rive-wasm) · [Flutter runtime](https://github.com/rive-app/rive-flutter) |

## BoopFace attribution

The panda prototype validated adapting eye-shape interpolation and gaze smoothing to the original aihubot eye layers. The production renderers apply the same approach across the five themes. Both renderers use normalized eye dimensions and lids for each pose, with the original silhouettes, palettes and other face details preserved. The adaptation carries the original MIT notice, copyright 2026 CX ART Lab. [Pose data and interpolation](https://github.com/CX-ArtLab/BoopFace/blob/24ee5f698e58fa4f131b5ae7827373814e191f4c/src/boopface-core.js) · [Gaze smoothing](https://github.com/CX-ArtLab/BoopFace/blob/24ee5f698e58fa4f131b5ae7827373814e191f4c/embedded/lib/BoopFace/src/BoopFaceGaze.h#L46-L54) · [MIT license](../legal/third-party/boopface-0.8.0/LICENSE)

The integration uses BoopFace’s small interpolation and smoothing routines with aihubot’s own artwork and renderers.

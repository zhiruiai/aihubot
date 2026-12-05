import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../core/api.dart';
import '../core/avatar_assets.dart';
import '../core/request_ids.dart';
import '../core/avatar_palette.dart';
import '../core/avatar_finish.dart';
import '../core/avatar_preferences.dart';
import '../core/byte_read.dart';
import '../core/classic_avatar.g.dart';
import '../core/community_avatar_catalog.g.dart';
import '../core/workspace_controller.dart';
import 'avatar_appearance.dart';
import 'avatar_face.dart';
import 'avatar_pack_face.dart';

// Base fills in the SVGs produced by scripts/export-avatars.ts.
const _exportedColors = {
  'orb': Color(0xff8b5cf6),
  'drop': Color(0xff4088f3),
  'leaf': Color(0xff24b78c),
  'arch': Color(0xfffb8742),
  'spark': Color(0xffe9ae38),
  'gem': Color(0xffed7299),
};

enum BotAvatarMotion {
  thinking,
  working,
  attention,
  done,
  error,
  preview;

  bool get running => this == thinking || this == working;
  bool get terminal => this == done || this == error;
}

class BotAvatar extends StatelessWidget {
  const BotAvatar({
    super.key,
    required this.bot,
    required this.family,
    this.size = 44,
    this.scope,
    this.onUnavailable,
    this.conversationId,
    this.previewTheme,
    this.useDeviceTheme = true,
    this.motion,
    this.sustainMotion = false,
    this.blinkWhenIdle = false,
  });
  final Json bot;
  final String family;
  final double size;
  final WorkspaceController? scope;
  final Widget Function(BuildContext context, Widget fallback)? onUnavailable;
  final String? conversationId;
  final GeneratedAvatarTheme? previewTheme;
  final bool useDeviceTheme;
  final BotAvatarMotion? motion;
  final bool sustainMotion;
  final bool blinkWhenIdle;
  @override
  Widget build(BuildContext context) {
    final candidate = bot['avatar'];
    final shape = candidate is String && _exportedColors.containsKey(candidate)
        ? candidate
        : 'orb';
    final session = AvatarAppearance.of(context);
    final appearance = useDeviceTheme ? session : null;
    final candidateTheme = bot['avatarTheme'];
    final memberTheme =
        candidateTheme is String && avatarThemes.contains(candidateTheme)
        ? candidateTheme
        : null;
    final generated =
        previewTheme ??
        (memberTheme == null && appearance?.useCustomAvatarTheme == true
            ? appearance?.customAvatarTheme
            : null);
    final theme =
        generated?.motif ??
        memberTheme ??
        validAvatarTheme(appearance?.avatarTheme ?? family);
    final classic = theme == classicAvatarTheme;
    final character = classic || theme == colorfulAvatarTheme;
    final renderedTheme = character ? classicAvatarShapes[shape]! : theme;
    final base = _exportedColors[shape]!;
    final hex = generated?.colorFor(shape) ?? bot['color'];
    final bodyOverride = exactAvatarColor(bot['avatarBodyColor']);
    final color =
        bodyOverride ??
        (classic
            ? const Color(classicAvatarColor)
            : avatarColorValue(
                displayAvatarColor(hex, fallback: avatarRoleColors[shape]!),
              ));
    final workspace = scope;
    final path = workspace == null
        ? null
        : botAvatarPath(workspace, bot, conversationId: conversationId);
    final community = communityAvatarThemes.contains(renderedTheme);
    final animate = path == null && bot['avatarImageId'] == null;
    final defaults = (session ?? scope?.session)?.avatarSelection.finish;
    final profile = readAvatarFinish(bot);
    final eyeColor = animate
        ? exactAvatarColor(profile.eyeColor ?? defaults?.eyeColor)
        : null;
    final finish = animate
        ? avatarMaterialGradient(profile.material ?? defaults?.material, color)
        : null;
    final asset = 'assets/avatars/$theme/$shape.svg';
    final mapper = AvatarColorMapper(color, baseColor: base);
    final original = SvgPicture.asset(
      asset,
      colorMapper: mapper,
      semanticsLabel: bot['name'] as String?,
    );
    final glyph = community
        ? AvatarPackFace(
            theme: renderedTheme,
            color: color,
            eyeColor: eyeColor,
            finish: finish,
            outlineColor:
                classic &&
                    bodyOverride == null &&
                    Theme.of(context).brightness == Brightness.dark
                ? const Color(0xff777777)
                : null,
            state: motion?.name ?? 'idle',
            sustain: animate && sustainMotion,
            blinkWhenIdle:
                animate && (blinkWhenIdle || character && motion == null),
            repeatIdleBlink: animate && character && blinkWhenIdle,
            label: bot['name'] as String?,
          )
        : path == null &&
              bot['avatarImageId'] == null &&
              (motion != null ||
                  blinkWhenIdle ||
                  eyeColor != null ||
                  finish != null)
        ? AvatarFace(
            key: ValueKey((asset, mapper)),
            asset: asset,
            theme: theme,
            shape: shape,
            colorMapper: mapper,
            baseColor: base,
            eyeColor: eyeColor,
            finish: finish,
            fallback: original,
            state: motion?.name ?? 'idle',
            sustain: sustainMotion,
            blinkWhenIdle: blinkWhenIdle,
            label: bot['name'] as String?,
          )
        : original;
    final artwork = generated == null
        ? glyph
        : GeneratedAvatarDecoration(
            theme: generated,
            color: color,
            child: glyph,
          );
    final fallback = SizedBox.square(dimension: size, child: artwork);
    if (workspace == null || path == null) return fallback;
    return _AvatarImage(
      key: ValueKey((workspace, path)),
      scope: workspace,
      path: path,
      size: size,
      label: bot['name'] as String?,
      fallback: fallback,
      onUnavailable: onUnavailable,
    );
  }
}

class _AvatarImage extends StatefulWidget {
  const _AvatarImage({
    super.key,
    required this.scope,
    required this.path,
    required this.size,
    required this.label,
    required this.fallback,
    this.onUnavailable,
  });

  final WorkspaceController scope;
  final String path;
  final double size;
  final String? label;
  final Widget fallback;
  final Widget Function(BuildContext context, Widget fallback)? onUnavailable;

  @override
  State<_AvatarImage> createState() => _AvatarImageState();
}

class _AvatarImageState extends State<_AvatarImage> {
  final cancellation = ByteReadCancellation();
  MemoryImage? image;
  bool failed = false;

  bool get current => mounted && widget.scope.active && !cancellation.cancelled;

  @override
  void initState() {
    super.initState();
    widget.scope.session.addListener(_identityChanged);
    unawaited(_load());
  }

  void _identityChanged() {
    if (widget.scope.active) return;
    cancellation.cancel();
    _evict();
    if (mounted) setState(() => failed = false);
  }

  Future<void> _load() async {
    if (!current) return;
    try {
      final data = await readAvatarImage(
        widget.scope,
        widget.path,
        current: () => current,
        cancellation: cancellation,
      );
      if (current) setState(() => image = MemoryImage(data));
    } catch (_) {
      if (current) setState(() => failed = true);
    }
  }

  void _evict() {
    final previous = image;
    image = null;
    if (previous != null) unawaited(previous.evict());
  }

  @override
  void dispose() {
    cancellation.cancel();
    _evict();
    widget.scope.session.removeListener(_identityChanged);
    super.dispose();
  }

  Widget _fallback(BuildContext context) =>
      widget.onUnavailable?.call(context, widget.fallback) ?? widget.fallback;

  @override
  Widget build(BuildContext context) {
    final value = current ? image : null;
    if (value == null) return failed ? _fallback(context) : widget.fallback;
    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.size * .28),
      child: Image(
        image: value,
        width: widget.size,
        height: widget.size,
        fit: BoxFit.cover,
        semanticLabel: widget.label,
        errorBuilder: (context, _, _) => _fallback(context),
      ),
    );
  }
}

class BotGroupAvatar extends StatelessWidget {
  const BotGroupAvatar({
    super.key,
    required this.bots,
    required this.scope,
    this.size = 44,
    this.people = const [],
    this.conversationId,
    this.activeBotId,
    this.motion,
  });

  final List<Json> bots, people;
  final WorkspaceController scope;
  final double size;
  final String? conversationId, activeBotId;
  final BotAvatarMotion? motion;

  @override
  Widget build(BuildContext context) {
    final members = <({bool person, Json profile})>[];
    // Interleave the actual members so a busy room still represents people and Bots.
    for (
      var i = 0;
      members.length < 9 && (i < bots.length || i < people.length);
      i++
    ) {
      if (i < people.length) members.add((person: true, profile: people[i]));
      if (i < bots.length && members.length < 9) {
        members.add((person: false, profile: bots[i]));
      }
    }
    final columns = members.length > 4
        ? 3
        : members.length > 1
        ? 2
        : 1;
    final gap = size * .035;
    final tile = (size - gap * (columns + 1)) / columns;
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(size * .21),
        ),
        child: members.isEmpty
            ? Icon(Icons.groups_outlined, size: size * .55)
            : Column(
                mainAxisSize: MainAxisSize.min,
                spacing: gap,
                children: [
                  for (var start = 0; start < members.length; start += columns)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: gap,
                      children: [
                        for (final member in members.skip(start).take(columns))
                          if (member.person)
                            GroupPersonAvatar(
                              profile: member.profile,
                              scope: scope,
                              size: tile,
                            )
                          else
                            BotAvatar(
                              key: member.profile['id'] is String
                                  ? ValueKey(member.profile['id'])
                                  : null,
                              bot: member.profile,
                              family: scope.session.avatarTheme,
                              scope: scope,
                              size: tile,
                              conversationId: conversationId,
                              motion: member.profile['id'] == activeBotId
                                  ? motion
                                  : null,
                              sustainMotion:
                                  activeBotId != null &&
                                  member.profile['id'] == activeBotId,
                            ),
                      ],
                    ),
                ],
              ),
      ),
    );
  }
}

class GroupPersonAvatar extends StatelessWidget {
  const GroupPersonAvatar({
    super.key,
    required this.profile,
    required this.scope,
    required this.size,
  });
  final Json profile;
  final WorkspaceController scope;
  final double size;

  @override
  Widget build(BuildContext context) {
    final name = (profile['name'] as String? ?? '').trim();
    final id = profile['id'], revision = profile['avatarVersion'];
    final seed = (id is String && id.isNotEmpty ? id : name).runes.fold(
      0,
      (hash, c) => (hash * 31 + c) & 0xffff,
    );
    const palettes = [
      Color(0xff486680),
      Color(0xff416f60),
      Color(0xff866174),
      Color(0xff776345),
    ];
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: palettes[seed % palettes.length],
        borderRadius: BorderRadius.circular(size * .2),
      ),
      child: name.isEmpty
          ? Icon(Icons.person_outline, size: size * .65, color: Colors.white)
          : Text(
              name.characters.first.toUpperCase(),
              maxLines: 1,
              textScaler: TextScaler.noScaling,
              style: TextStyle(
                fontSize: size * .53,
                height: 1,
                fontWeight: FontWeight.w600,
                color: Colors.white,
              ),
            ),
    );
    if (!isRequestId(id) || !isRequestId(revision)) return fallback;
    final path = '/api/account/avatars/$id/$revision';
    return _AvatarImage(
      key: ValueKey((scope, path)),
      scope: scope,
      path: path,
      size: size,
      label: name,
      fallback: fallback,
    );
  }
}

List<Json> groupMemberPeople(Json chat) {
  if (chat['isHumanDirect'] != true && chat['hasOtherPeople'] != true) {
    return [];
  }
  final members = (chat['avatarMembers'] as List? ?? [])
      .whereType<Json>()
      .toList();
  if (members.isNotEmpty) return members;
  return [
    for (final name
        in (chat['avatarPeople'] as List? ?? []).whereType<String>())
      {'name': name},
  ];
}

List<Json> groupMemberBots(WorkspaceController scope, Json conversation) {
  final projected = (conversation['avatarBots'] as List? ?? [])
      .whereType<Json>();
  final ids = conversation['agentIds'];
  if (ids is! List) return projected.toList();
  final byId = {
    for (final bot in projected)
      if (bot['id'] is String) bot['id']: bot,
  };
  return [
    for (final id in ids.whereType<String>())
      if ((scope.find('agents', id) ?? byId[id]) case final Json bot) bot,
  ];
}

class AvatarColorMapper extends ColorMapper {
  const AvatarColorMapper(
    this.color, {
    this.baseColor = const Color(0xff8b5cf6),
  });
  final Color color;
  final Color baseColor;
  @override
  Color substitute(
    String? id,
    String elementName,
    String attributeName,
    Color original,
  ) => original == baseColor ? color : original;
  @override
  bool operator ==(Object other) =>
      other is AvatarColorMapper &&
      other.color == color &&
      other.baseColor == baseColor;
  @override
  int get hashCode => Object.hash(color, baseColor);
}

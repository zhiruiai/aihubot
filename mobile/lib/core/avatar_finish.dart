import 'package:flutter/painting.dart';

import 'avatar_palette.dart';
import 'avatar_surface.dart';

const avatarMaterials = [
  'matte',
  'gloss',
  'glass',
  'metal',
  'ceramic',
  'pearl',
  'chrome',
  'crystal',
  'enamel',
  'obsidian',
  'satin',
  'holographic',
];
typedef AvatarFinish = ({
  String? material,
  String? eyeColor,
  String? bodyColor,
});
const AvatarFinish themeFinish = (
  material: null,
  eyeColor: null,
  bodyColor: null,
);
final _hexColor = RegExp(r'^#[0-9a-fA-F]{6}$');

String? validAvatarColor(Object? value) =>
    value is String && _hexColor.hasMatch(value) ? value.toLowerCase() : null;
Color? exactAvatarColor(Object? value) {
  final hex = validAvatarColor(value);
  return hex == null ? null : avatarColorValue(hex);
}

AvatarFinish readAvatarFinish(Map<String, dynamic> data) => (
  material: avatarMaterials.contains(data['avatarMaterial'])
      ? data['avatarMaterial'] as String
      : null,
  eyeColor: validAvatarColor(data['avatarEyeColor']),
  bodyColor: validAvatarColor(data['avatarBodyColor']),
);

Map<String, String> avatarFinishData(AvatarFinish value) => {
  if (value.material case final String material) 'avatarMaterial': material,
  if (value.bodyColor case final String bodyColor) 'avatarBodyColor': bodyColor,
  if (value.eyeColor case final String eyeColor) 'avatarEyeColor': eyeColor,
};

/// Seed a new draft once, preserving the caller's explicit selection or reset.
Map<String, dynamic> seedNewAvatarBody(
  Map<String, dynamic> profile,
  String? color,
) => color == null || profile.containsKey('avatarBodyColor')
    ? profile
    : {...profile, 'color': color, 'avatarBodyColor': color};

/// Percentages and direction match the desktop vector finish.
Gradient? avatarMaterialGradient(Object? material, Color base) {
  Color tint(double amount) => Color.lerp(
    base,
    amount < 0 ? const Color(0xff000000) : const Color(0xffffffff),
    amount.abs(),
  )!;
  return switch (material) {
    'matte' => RadialGradient(
      center: const Alignment(-.42, -.56),
      radius: .86,
      colors: [tint(.22), base, tint(-.18)],
      stops: const [0, .60, 1],
    ),
    'gloss' => LinearGradient(
      begin: Alignment.topLeft,
      end: Alignment.bottomRight,
      colors: [tint(.66), tint(.16), base, tint(-.14), tint(-.34)],
      stops: const [0, .34, .48, .52, 1],
    ),
    'glass' => LinearGradient(
      begin: Alignment.topLeft,
      end: Alignment.bottomRight,
      colors: [
        tint(.76),
        tint(.25),
        base.withValues(alpha: .82),
        tint(-.12).withValues(alpha: .94),
        tint(.48),
      ],
      stops: const [0, .35, .60, .80, 1],
    ),
    'metal' => LinearGradient(
      begin: Alignment.topCenter,
      end: Alignment.bottomCenter,
      stops: const [0, .25, .44, .49, .55, .78, 1],
      colors: [
        tint(.54),
        tint(-.28),
        tint(.22),
        tint(.86),
        tint(-.14),
        tint(-.42),
        tint(.38),
      ],
    ),
    'ceramic' => RadialGradient(
      center: const Alignment(-.42, -.56),
      radius: .86,
      stops: const [0, .075, .16, .45, .80, 1],
      colors: [
        tint(.96),
        tint(.90),
        tint(.34),
        tint(.15),
        tint(-.06),
        tint(-.28),
      ],
    ),
    'pearl' => LinearGradient(
      begin: Alignment.bottomLeft,
      end: Alignment.topRight,
      stops: const [0, .23, .46, .69, .87, 1],
      colors: [
        tint(-.20),
        Color.lerp(base, const Color(0xffe6c7f8), .54)!,
        Color.lerp(base, const Color(0xfffff3dc), .78)!,
        Color.lerp(base, const Color(0xffa5e6e5), .48)!,
        tint(.12),
        tint(-.12),
      ],
    ),
    'chrome' => AvatarSurface(
      'chrome',
      stops: const [0, 0.27, 0.57, 0.8, 1],
      colors: [tint(0.91), tint(0.29), tint(-0.16), tint(-0.62), tint(0.21)],
    ),
    'crystal' => AvatarSurface(
      'crystal',
      stops: const [0, 0.35, 0.62, 0.87, 1],
      colors: [tint(0.78), tint(0.05), tint(-0.21), tint(-0.48), tint(0.44)],
    ),
    'enamel' => AvatarSurface(
      'enamel',
      stops: const [0, 0.26, 0.56, 0.84, 0.95, 1],
      colors: [
        tint(0.49),
        tint(0.15),
        tint(-0.03),
        tint(-0.48),
        tint(-0.6),
        tint(0.12),
      ],
    ),
    'obsidian' => AvatarSurface(
      'obsidian',
      stops: const [0, 0.22, 0.53, 0.75, 0.94, 1],
      colors: [
        Color.lerp(base, const Color(0xffa8afd4), 0.32)!,
        tint(-0.51),
        tint(-0.82),
        tint(-0.9),
        tint(-0.59),
        Color.lerp(base, const Color(0xffc8c0d7), 0.13)!,
      ],
    ),
    'satin' => AvatarSurface(
      'satin',
      stops: const [0, 0.19, 0.35, 0.49, 0.65, 0.83, 1],
      colors: [
        tint(-0.2),
        tint(0.26),
        Color.lerp(base, const Color(0xfffff1e3), 0.74)!,
        tint(0.13),
        tint(-0.22),
        tint(-0.47),
        tint(0.24),
      ],
    ),
    'holographic' => AvatarSurface(
      'holographic',
      stops: const [0, 0.22, 0.43, 0.59, 0.75, 0.93, 1],
      colors: [
        Color.lerp(base, const Color(0xffc0fcfa), 0.78)!,
        Color.lerp(base, const Color(0xffbd8aef), 0.4)!,
        tint(0.08),
        Color.lerp(base, const Color(0xffffe2ae), 0.67)!,
        Color.lerp(base, const Color(0xff96e9e4), 0.61)!,
        tint(-0.42),
        tint(0.43),
      ],
    ),
    _ => null,
  };
}

String _rgb(Color color) =>
    (color.toARGB32() & 0xffffff).toRadixString(16).padLeft(6, '0');

/// Only the base fills in the bundled illustrations receive the material.
String applyAvatarMaterial(String svg, Gradient? finish, Color? baseColor) {
  if (finish == null || baseColor == null) return svg;
  final gradient = finish is RadialGradient
      ? 'radialGradient'
      : 'linearGradient';
  final direction = switch (finish) {
    AvatarSurface() => 'cx="33%" cy="28%" r="76%"',
    RadialGradient() => 'cx="29%" cy="22%" r="86%"',
    LinearGradient(begin: Alignment.topCenter) =>
      'x1="50%" y1="0%" x2="50%" y2="100%"',
    LinearGradient(begin: Alignment.bottomLeft) =>
      'x1="0%" y1="100%" x2="100%" y2="0%"',
    _ => 'x1="0%" y1="0%" x2="100%" y2="100%"',
  };
  final stops = StringBuffer();
  for (final (i, color) in finish.colors.indexed) {
    stops.write(
      '<stop offset="${finish.stops![i]}" stop-color="#${_rgb(color)}" stop-opacity="${color.a}"/>',
    );
  }
  final surface = finish is AvatarSurface
      ? finish.decorateSvg(svg, _rgb(baseColor))
      : svg;
  return surface
      .replaceAll('fill="#${_rgb(baseColor)}"', 'fill="url(#bot-material)"')
      .replaceFirst(
        '>',
        '><defs><$gradient id="bot-material" $direction>$stops</$gradient></defs>',
      );
}

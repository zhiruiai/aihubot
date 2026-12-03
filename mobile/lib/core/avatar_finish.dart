import 'package:flutter/painting.dart';

import 'avatar_palette.dart';

const avatarMaterials = [
  'matte',
  'gloss',
  'glass',
  'metal',
  'ceramic',
  'pearl',
];
typedef AvatarFinish = ({String? material, String? eyeColor});
const AvatarFinish themeFinish = (material: null, eyeColor: null);
final _hexColor = RegExp(r'^#[0-9a-fA-F]{6}$');

String? validEyeColor(Object? value) =>
    value is String && _hexColor.hasMatch(value) ? value.toLowerCase() : null;
Color? botEyeColor(Object? value) {
  final hex = validEyeColor(value);
  return hex == null ? null : avatarColorValue(hex);
}

AvatarFinish readAvatarFinish(Map<String, dynamic> data) => (
  material: avatarMaterials.contains(data['avatarMaterial'])
      ? data['avatarMaterial'] as String
      : null,
  eyeColor: validEyeColor(data['avatarEyeColor']),
);

Map<String, String> avatarFinishData(AvatarFinish value) => {
  if (value.material case final String material) 'avatarMaterial': material,
  if (value.eyeColor case final String eyeColor) 'avatarEyeColor': eyeColor,
};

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
  return svg
      .replaceAll('fill="#${_rgb(baseColor)}"', 'fill="url(#bot-material)"')
      .replaceFirst(
        '>',
        '><defs><$gradient id="bot-material" $direction>$stops</$gradient></defs>',
      );
}

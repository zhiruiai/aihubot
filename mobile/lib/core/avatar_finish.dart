import 'package:flutter/painting.dart';

import 'avatar_palette.dart';

const avatarMaterials = ['matte', 'gloss', 'glass'];
final _hexColor = RegExp(r'^#[0-9a-fA-F]{6}$');

Color? botEyeColor(Object? value) =>
    value is String && _hexColor.hasMatch(value)
    ? avatarColorValue(value)
    : null;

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
  final direction = finish is RadialGradient
      ? 'cx="29%" cy="22%" r="86%"'
      : 'x1="0%" y1="0%" x2="100%" y2="100%"';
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

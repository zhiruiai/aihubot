import 'package:flutter/material.dart';

import '../core/avatar_finish.dart';
import '../core/avatar_palette.dart';
import '../core/avatar_surface.dart';
import '../l10n/strings.dart';
import 'avatar_color_card.dart';

class AvatarFinishFields extends StatelessWidget {
  const AvatarFinishFields({
    super.key,
    required this.finish,
    this.defaults = false,
    this.profileColor,
    required this.enabled,
    required this.onChanged,
  });

  final AvatarFinish finish;
  final String? profileColor;
  final bool defaults, enabled;
  final ValueChanged<AvatarFinish> onChanged;

  @override
  Widget build(BuildContext context) {
    final inherited = context.tr(
      defaults ? 'avatarThemeOriginal' : 'avatarInheritTheme',
    );
    final base = avatarColorValue(
      profileColor ?? finish.bodyColor ?? defaultAvatarColor,
    );
    final options = <String, String>{
      '': inherited,
      for (final m in avatarMaterials)
        m: context.tr('avatarMaterial${m[0].toUpperCase()}${m.substring(1)}'),
    };
    final material = InputDecorator(
      decoration: InputDecoration(
        labelText: context.tr('avatarMaterial'),
        isDense: true,
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<String>(
          key: const ValueKey('avatarMaterial'),
          isDense: true,
          isExpanded: true,
          value: finish.material ?? '',
          menuMaxHeight: 360,
          items: options.entries
              .map(
                (option) => DropdownMenuItem(
                  value: option.key,
                  child: Row(
                    children: [
                      CustomPaint(
                        size: const Size.square(22),
                        painter: _MaterialSwatch(
                          base,
                          avatarMaterialGradient(option.key, base),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          option.value,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                ),
              )
              .toList(),
          onChanged: enabled
              ? (m) => onChanged((
                  material: m == '' ? null : m,
                  eyeColor: finish.eyeColor,
                  bodyColor: finish.bodyColor,
                ))
              : null,
        ),
      ),
    );
    final eyes = AvatarColorCard(
      label: context.tr('avatarCustomEyes'),
      value: finish.eyeColor,
      fallback: '#202936',
      inheritLabel: inherited,
      presets: const ['#202936', '#F3F7FF', '#E9AA46'],
      onChanged: enabled
          ? (v) => onChanged((
              material: finish.material,
              eyeColor: v,
              bodyColor: finish.bodyColor,
            ))
          : null,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (defaults) ...[
          AvatarColorCard(
            label: context.tr('avatarNewBodyColor'),
            value: finish.bodyColor,
            fallback: defaultAvatarColor,
            inheritLabel: inherited,
            presets: avatarColors,
            onChanged: enabled
                ? (v) => onChanged((
                    material: finish.material,
                    eyeColor: finish.eyeColor,
                    bodyColor: v,
                  ))
                : null,
          ),
          const SizedBox(height: 12),
        ],
        LayoutBuilder(
          builder: (context, c) => c.maxWidth < 280
              ? Column(children: [material, const SizedBox(height: 8), eyes])
              : Row(
                  children: [
                    Expanded(child: material),
                    const SizedBox(width: 8),
                    Expanded(child: eyes),
                  ],
                ),
        ),
      ],
    );
  }
}

class _MaterialSwatch extends CustomPainter {
  const _MaterialSwatch(this.color, this.finish);
  final Color color;
  final Gradient? finish;
  @override
  void paint(Canvas canvas, Size size) {
    final b = Offset.zero & size;
    final shape = Path()..addOval(b);
    canvas.drawPath(
      shape,
      Paint()
        ..color = color
        ..shader = finish?.createShader(b),
    );
    if (finish case final AvatarSurface material) {
      material.paintReflections(canvas, shape);
    }
  }

  @override
  bool shouldRepaint(_MaterialSwatch old) =>
      old.color != color || old.finish != finish;
}

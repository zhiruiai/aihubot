import 'package:flutter/material.dart';

import '../core/avatar_finish.dart';
import '../core/avatar_palette.dart';
import '../l10n/strings.dart';

/// A compact trigger and a full-gamut selector shared by body and eye colors.
class AvatarColorCard extends StatelessWidget {
  const AvatarColorCard({
    super.key,
    required this.label,
    required this.inheritLabel,
    required this.value,
    required this.fallback,
    required this.presets,
    required this.onChanged,
  });

  final String label, inheritLabel, fallback;
  final String? value;
  final List<String> presets;
  final ValueChanged<String?>? onChanged;

  Future<void> _open(BuildContext context) async {
    final result = await showDialog<String>(
      context: context,
      builder: (_) => _ColorDialog(field: this),
    );
    if (!context.mounted || result == null) return;
    (context.widget as AvatarColorCard).onChanged?.call(
      result.isEmpty ? null : result,
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Tooltip(
      message: label,
      child: OutlinedButton(
        onPressed: onChanged == null ? null : () => _open(context),
        style: OutlinedButton.styleFrom(
          alignment: AlignmentDirectional.centerStart,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
        child: Row(
          children: [
            DecoratedBox(
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: avatarColorValue(value ?? fallback),
                border: Border.all(color: colors.outlineVariant),
              ),
              child: const SizedBox.square(dimension: 22),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: Theme.of(context).textTheme.labelMedium),
                  Text(
                    value?.toUpperCase() ?? inheritLabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ColorDialog extends StatefulWidget {
  const _ColorDialog({required this.field});
  final AvatarColorCard field;
  @override
  State<_ColorDialog> createState() => _ColorDialogState();
}

class _ColorDialogState extends State<_ColorDialog> {
  late final text = TextEditingController(
    text: widget.field.value ?? widget.field.fallback,
  );
  late HSVColor hsv = HSVColor.fromColor(avatarColorValue(text.text));
  String? get hex {
    final value = text.text.trim();
    return validAvatarColor(value.startsWith('#') ? value : '#$value');
  }

  void select(HSVColor next) {
    final rgb = next.toColor().toARGB32() & 0xffffff;
    setState(() {
      hsv = next;
      text.text = '#${rgb.toRadixString(16).padLeft(6, '0').toUpperCase()}';
    });
  }

  @override
  void dispose() {
    text.dispose();
    super.dispose();
  }

  Widget _palette(BuildContext context) {
    final hue = hsv.withSaturation(1).withValue(1).toColor();
    return Builder(
      builder: (context) {
        const height = 106.0;
        void pick(Offset p) => select(
          hsv
              .withSaturation((p.dx / context.size!.width).clamp(0.0, 1.0))
              .withValue(1 - (p.dy / height).clamp(0.0, 1.0)),
        );
        return GestureDetector(
          key: const ValueKey('avatar-shade-area'),
          onTapDown: (e) => pick(e.localPosition),
          onPanUpdate: (e) => pick(e.localPosition),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: Container(
              width: double.infinity,
              height: height,
              decoration: BoxDecoration(
                gradient: LinearGradient(colors: [Colors.white, hue]),
              ),
              child: DecoratedBox(
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Colors.transparent, Colors.black],
                  ),
                ),
                child: Align(
                  alignment: Alignment(
                    2 * hsv.saturation - 1,
                    1 - 2 * hsv.value,
                  ),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 2),
                      boxShadow: const [
                        BoxShadow(color: Colors.black54, blurRadius: 2),
                      ],
                    ),
                    child: const SizedBox.square(dimension: 14),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final field = widget.field;
    return AlertDialog(
      title: Text(field.label),
      scrollable: true,
      content: SizedBox(
        width: 300,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _palette(context),
            Semantics(
              label: context.tr('avatarHue'),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Container(
                      height: 6,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(3),
                        gradient: const LinearGradient(
                          colors: [
                            Color(0xffff0000),
                            Color(0xffffff00),
                            Color(0xff00ff00),
                            Color(0xff00ffff),
                            Color(0xff0000ff),
                            Color(0xffff00ff),
                            Color(0xffff0000),
                          ],
                        ),
                      ),
                    ),
                  ),
                  Slider(
                    max: 360,
                    value: hsv.hue,
                    activeColor: Colors.transparent,
                    inactiveColor: Colors.transparent,
                    thumbColor: hsv.withSaturation(1).withValue(.8).toColor(),
                    onChanged: (v) => select(hsv.withHue(v)),
                  ),
                ],
              ),
            ),
            Wrap(
              spacing: 2,
              runSpacing: 2,
              children: [
                for (final color in field.presets)
                  IconButton(
                    tooltip: color,
                    iconSize: 24,
                    constraints: const BoxConstraints(
                      minWidth: 42,
                      minHeight: 44,
                    ),
                    onPressed: () =>
                        select(HSVColor.fromColor(avatarColorValue(color))),
                    icon: DecoratedBox(
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: avatarColorValue(color),
                        border: Border.all(
                          color: Theme.of(context).colorScheme.outlineVariant,
                        ),
                      ),
                      child: const SizedBox.square(dimension: 23),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            TextFormField(
              controller: text,
              autocorrect: false,
              enableSuggestions: false,
              decoration: InputDecoration(
                labelText: context.tr('avatarHexColor'),
                suffixIcon: Icon(
                  Icons.circle,
                  color: exactAvatarColor(hex) ?? Colors.transparent,
                ),
              ),
              onChanged: (_) => setState(() {
                final valid = hex;
                if (valid != null) {
                  hsv = HSVColor.fromColor(avatarColorValue(valid));
                }
              }),
              onFieldSubmitted: (_) {
                if (hex != null) Navigator.pop(context, hex);
              },
            ),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton(
                onPressed: () => Navigator.pop(context, ''),
                child: Text(field.inheritLabel),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(context.tr('cancel')),
        ),
        FilledButton(
          onPressed: hex == null ? null : () => Navigator.pop(context, hex),
          child: Text(context.tr('done')),
        ),
      ],
    );
  }
}

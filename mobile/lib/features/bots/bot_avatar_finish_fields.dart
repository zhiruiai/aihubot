import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/avatar_finish.dart';
import '../../l10n/strings.dart';

class BotAvatarFinishFields extends StatelessWidget {
  const BotAvatarFinishFields({
    super.key,
    required this.draft,
    required this.enabled,
    required this.onChanged,
  });

  final Json draft;
  final bool enabled;
  final void Function(String key, Object? value) onChanged;

  @override
  Widget build(BuildContext context) {
    final eye = draft['avatarEyeColor'];
    final eyeValue = eye is String && botEyeColor(eye) != null
        ? eye.toUpperCase()
        : '';
    final material = draft['avatarMaterial'];
    final inherited = context.tr('avatarInheritTheme');
    Widget choice(String key, String selected, Map<String, String> options) =>
        InputDecorator(
          decoration: InputDecoration(labelText: context.tr(key)),
          child: DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              isDense: true,
              isExpanded: true,
              value: selected,
              items: options.entries
                  .map(
                    (option) => DropdownMenuItem(
                      value: option.key,
                      child: Text(
                        option.value,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  )
                  .toList(),
              onChanged: enabled
                  ? (value) => onChanged(key, value == '' ? null : value)
                  : null,
            ),
          ),
        );
    final eyeColors = {
      '': inherited,
      '#202936': context.tr('avatarEyeInk'),
      '#F3F7FF': context.tr('avatarEyeSnow'),
      '#E9AA46': context.tr('avatarEyeAmber'),
    };
    if (eyeValue.isNotEmpty) eyeColors.putIfAbsent(eyeValue, () => eyeValue);
    return Column(
      children: [
        choice(
          'avatarMaterial',
          avatarMaterials.contains(material) ? material as String : '',
          {
            '': inherited,
            'matte': context.tr('avatarMaterialMatte'),
            'gloss': context.tr('avatarMaterialGloss'),
            'glass': context.tr('avatarMaterialGlass'),
          },
        ),
        const SizedBox(height: 12),
        choice('avatarEyeColor', eyeValue, eyeColors),
      ],
    );
  }
}

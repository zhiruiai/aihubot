import 'package:flutter/material.dart';

import '../core/avatar_finish.dart';
import '../l10n/strings.dart';

class AvatarFinishFields extends StatelessWidget {
  const AvatarFinishFields({
    super.key,
    required this.finish,
    this.defaults = false,
    required this.enabled,
    required this.onChanged,
  });

  final AvatarFinish finish;
  final bool defaults;
  final bool enabled;
  final ValueChanged<AvatarFinish> onChanged;

  Future<void> _customColor(BuildContext context) async {
    final result = await showDialog<String>(
      context: context,
      builder: (_) => _EyeColorDialog(initial: finish.eyeColor),
    );
    if (result == null || !context.mounted) return;
    final current = context.widget as AvatarFinishFields;
    if (current.enabled) {
      current.onChanged((material: current.finish.material, eyeColor: result));
    }
  }

  @override
  Widget build(BuildContext context) {
    final eyeValue = finish.eyeColor?.toUpperCase() ?? '';
    final inherited = context.tr(
      defaults ? 'avatarThemeOriginal' : 'avatarInheritTheme',
    );
    Widget choice(
      String key,
      String selected,
      Map<String, String> options,
      ValueChanged<String?> update,
    ) => InputDecorator(
      decoration: InputDecoration(labelText: context.tr(key)),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<String>(
          isDense: true,
          isExpanded: true,
          key: ValueKey(key),
          value: selected,
          items: options.entries
              .map(
                (option) => DropdownMenuItem<String>(
                  value: option.key,
                  child: Text(option.value, overflow: TextOverflow.ellipsis),
                ),
              )
              .toList(),
          onChanged: enabled
              ? (value) => update(value == '' ? null : value)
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
    final materialChoice = choice(
      'avatarMaterial',
      finish.material ?? '',
      {
        '': inherited,
        'matte': context.tr('avatarMaterialMatte'),
        'gloss': context.tr('avatarMaterialGloss'),
        'glass': context.tr('avatarMaterialGlass'),
        'metal': context.tr('avatarMaterialMetal'),
        'ceramic': context.tr('avatarMaterialCeramic'),
        'pearl': context.tr('avatarMaterialPearl'),
      },
      (material) => onChanged((material: material, eyeColor: finish.eyeColor)),
    );
    final eyeChoice = Row(
      children: [
        Expanded(
          child: choice(
            'avatarEyeColor',
            eyeValue,
            eyeColors,
            (eyeColor) => onChanged((
              material: finish.material,
              eyeColor: eyeColor?.toLowerCase(),
            )),
          ),
        ),
        IconButton(
          tooltip: context.tr('avatarCustomEyes'),
          onPressed: enabled ? () => _customColor(context) : null,
          icon: const Icon(Icons.colorize_outlined),
        ),
      ],
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 280) {
          return Column(
            children: [materialChoice, const SizedBox(height: 12), eyeChoice],
          );
        }
        return Row(
          children: [
            Expanded(child: materialChoice),
            const SizedBox(width: 12),
            Expanded(child: eyeChoice),
          ],
        );
      },
    );
  }
}

class _EyeColorDialog extends StatefulWidget {
  const _EyeColorDialog({required this.initial});
  final String? initial;

  @override
  State<_EyeColorDialog> createState() => _EyeColorDialogState();
}

class _EyeColorDialogState extends State<_EyeColorDialog> {
  late String value = widget.initial ?? '#202936';
  String? get hex => validEyeColor(value.startsWith('#') ? value : '#$value');

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(context.tr('avatarCustomEyes')),
    content: TextFormField(
      autofocus: true,
      autocorrect: false,
      initialValue: value,
      onChanged: (text) => setState(() => value = text.trim()),
      decoration: InputDecoration(
        labelText: context.tr('avatarHexColor'),
        hintText: '#E9AA46',
        suffixIcon: Icon(
          Icons.circle,
          color: botEyeColor(hex) ?? Colors.transparent,
        ),
      ),
      onFieldSubmitted: (_) {
        if (hex != null) Navigator.pop(context, hex);
      },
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

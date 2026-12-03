import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openbot_mobile/core/avatar_finish.dart';
import 'package:openbot_mobile/features/bots/bot_avatar_finish_fields.dart';
import 'package:openbot_mobile/widgets/avatar_pack_face.dart';
import 'package:openbot_mobile/widgets/bot_avatar.dart';

import 'widgets_test.dart' show testApp;

void main() {
  test(
    'the material colors only the original body, retaining ink and paper',
    () {
      const art = '<svg><path fill="#1084fe"/><path fill="#ffffff"/></svg>';
      const base = Color(0xff1084fe);
      expect(applyAvatarMaterial(art, null, base), art);
      for (final material in avatarMaterials) {
        final svg = applyAvatarMaterial(
          art,
          avatarMaterialGradient(material, base),
          base,
        );
        expect(svg, contains('fill="url(#bot-material)"'));
        expect(svg, contains('fill="#ffffff"'));
        expect(svg, contains('<stop '));
      }
      expect(botEyeColor('#76568d'), const Color(0xff76568d));
      expect(botEyeColor('invalid'), isNull);
    },
  );

  testWidgets('each Bot uses its own finish and eye color', (tester) async {
    await tester.pumpWidget(
      testApp(
        const Row(
          children: [
            BotAvatar(
              bot: {'avatarMaterial': 'glass', 'avatarEyeColor': '#E9AA46'},
              family: 'classic',
            ),
            BotAvatar(bot: {}, family: 'classic'),
          ],
        ),
      ),
    );
    final avatars = tester
        .widgetList<AvatarPackFace>(find.byType(AvatarPackFace))
        .toList();
    expect(avatars[0].eyeColor, const Color(0xffe9aa46));
    expect(avatars[0].finish, isA<LinearGradient>());
    expect(avatars[1].eyeColor, isNull);
    expect(avatars[1].finish, isNull);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('resetting eye color preserves the selected material', (
    tester,
  ) async {
    final draft = <String, dynamic>{
      'avatarMaterial': 'glass',
      'avatarEyeColor': '#C692FF',
    };
    await tester.pumpWidget(
      testApp(
        Scaffold(
          body: StatefulBuilder(
            builder: (_, update) => BotAvatarFinishFields(
              draft: draft,
              enabled: true,
              onChanged: (key, value) => update(() => draft[key] = value),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('#C692FF'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Use theme').last);
    await tester.pumpAndSettle();
    expect(draft, {'avatarMaterial': 'glass', 'avatarEyeColor': null});
  });
}

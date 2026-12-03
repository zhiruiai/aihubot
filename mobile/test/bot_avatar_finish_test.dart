import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openbot_mobile/core/avatar_finish.dart';
import 'package:openbot_mobile/features/settings/device_settings.dart';
import 'package:openbot_mobile/widgets/avatar_appearance.dart';
import 'support.dart';
import 'package:openbot_mobile/widgets/avatar_finish_fields.dart';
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

  testWidgets(
    'settings previews and persists default materials and custom eyes',
    (tester) async {
      final f = await fixture((_) async => jsonResponse({}));
      await tester.pumpWidget(
        testApp(
          AvatarAppearance(
            session: f.session,
            child: DeviceSettings(session: f.session),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final materialField = find.byKey(const ValueKey('avatarMaterial'));
      await tester.ensureVisible(materialField);
      await tester.tap(materialField);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Pearl').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Custom eye color'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'B449DC');
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(f.session.avatarSelection.finish, (
        material: 'pearl',
        eyeColor: '#b449dc',
      ));
      final previews = tester.widgetList<AvatarPackFace>(
        find.byType(AvatarPackFace),
      );
      expect(previews, isNotEmpty);
      expect(
        previews.every(
          (p) =>
              p.eyeColor == const Color(0xffb449dc) &&
              p.finish is LinearGradient,
        ),
        isTrue,
      );
      final reopened = await fixture(
        (_) async => jsonResponse({}),
        secrets: f.secrets,
      );
      await reopened.session.initialize();
      expect(
        reopened.session.avatarSelection.finish,
        f.session.avatarSelection.finish,
      );

      await tester.pumpWidget(
        testApp(
          AvatarAppearance(
            session: reopened.session,
            child: const Row(
              children: [
                BotAvatar(
                  bot: {'avatarMaterial': 'ceramic'},
                  family: 'colorful',
                ),
                BotAvatar(
                  bot: {'avatarEyeColor': '#ee4411'},
                  family: 'colorful',
                ),
                BotAvatar(bot: {'avatarImageId': 'photo'}, family: 'colorful'),
              ],
            ),
          ),
        ),
      );
      final avatars = tester
          .widgetList<AvatarPackFace>(find.byType(AvatarPackFace))
          .toList();
      expect(avatars[0].finish, isA<RadialGradient>());
      expect(avatars[0].eyeColor, const Color(0xffb449dc));
      expect(avatars[1].finish, isA<LinearGradient>());
      expect(avatars[1].eyeColor, const Color(0xffee4411));
      expect(avatars[2].finish, isNull);
      expect(avatars[2].eyeColor, isNull);
      await tester.pumpWidget(const SizedBox());
      f.scope.dispose();
      f.session.dispose();
      reopened.scope.dispose();
      reopened.session.dispose();
    },
  );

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
            builder: (_, update) => AvatarFinishFields(
              finish: readAvatarFinish(draft),
              enabled: true,
              onChanged: (next) => update(() {
                draft['avatarMaterial'] = next.material;
                draft['avatarEyeColor'] = next.eyeColor;
              }),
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

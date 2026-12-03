import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:openbot_mobile/core/avatar_finish.dart';
import 'package:openbot_mobile/features/settings/device_settings.dart';
import 'package:openbot_mobile/widgets/avatar_appearance.dart';
import 'support.dart';
import 'package:openbot_mobile/widgets/avatar_finish_fields.dart';
import 'package:openbot_mobile/widgets/avatar_color_card.dart';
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
      expect(exactAvatarColor('#76568d'), const Color(0xff76568d));
      expect(exactAvatarColor('invalid'), isNull);
    },
  );

  testWidgets(
    'dimensional materials compile with reflections on each bundled silhouette',
    (tester) async {
      final original = await rootBundle.loadString(
        'assets/avatars/pandas/orb.svg',
      );
      const exported = Color(0xff8b5cf6);
      for (final name in [
        'chrome',
        'crystal',
        'enamel',
        'obsidian',
        'satin',
        'holographic',
      ]) {
        final svg = applyAvatarMaterial(
          original,
          avatarMaterialGradient(name, const Color(0xff772cee)),
          exported,
        );
        expect(svg, contains('clip-path="url(#surface-0)"'));
        expect(svg, contains('fill="#fffdf7"'));
        final image = await vg.loadPicture(SvgStringLoader(svg), null);
        expect(image.size.width, greaterThan(0));
        image.picture.dispose();
      }
    },
  );

  test(
    'new profile seeds body without overwriting an explicit color or theme reset',
    () {
      expect(seedNewAvatarBody({'color': '#1084FE'}, '#8b5cf6'), {
        'color': '#8b5cf6',
        'avatarBodyColor': '#8b5cf6',
      });
      for (final existing in [null, '#000000']) {
        final profile = {'color': '#888888', 'avatarBodyColor': existing};
        expect(seedNewAvatarBody(profile, '#8b5cf6'), same(profile));
      }
    },
  );

  testWidgets(
    'narrow custom color card picks spectrum colors and validates hex',
    (tester) async {
      tester.view
        ..devicePixelRatio = 1
        ..physicalSize = const Size(320, 568);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      String? chosen;
      await tester.pumpWidget(
        testApp(
          Scaffold(
            body: AvatarColorCard(
              label: 'Body color',
              inheritLabel: 'Use theme',
              value: null,
              fallback: '#ee1122',
              presets: const ['#ffffff'],
              onChanged: (v) => chosen = v,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Body color'));
      await tester.pumpAndSettle();
      final slider = find.byType(Slider);
      await tester.tapAt(tester.getRect(slider).center);
      await tester.pumpAndSettle();
      final field = tester.widget<TextFormField>(find.byType(TextFormField));
      expect(field.controller!.text.toLowerCase(), isNot('#ee1122'));
      final shade = find.byKey(const ValueKey('avatar-shade-area'));
      await tester.tapAt(tester.getRect(shade).center);
      await tester.pumpAndSettle();
      final sample = field.controller!.text;
      expect(chosen, isNull);
      await tester.enterText(find.byType(TextFormField), '#12');
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<FilledButton>(find.widgetWithText(FilledButton, 'Done'))
            .onPressed,
        isNull,
      );
      await tester.enterText(find.byType(TextFormField), sample);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(chosen, sample.toLowerCase());
      expect(tester.takeException(), isNull);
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
      await tester.tap(find.text('Bot appearance'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Default body color for new Bots'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), '#9C42D4');
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      final materialField = find.byKey(const ValueKey('avatarMaterial'));
      await tester.ensureVisible(materialField);
      await tester.tap(materialField);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Pearl').last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byTooltip('Custom eye color'));
      await tester.tap(find.byTooltip('Custom eye color'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'B449DC');
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(f.session.avatarSelection.finish, (
        material: 'pearl',
        bodyColor: '#9c42d4',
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
                BotAvatar(
                  bot: {'avatarBodyColor': '#8b5cf6'},
                  family: 'classic',
                ),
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
      expect(avatars[0].color, isNot(const Color(0xff9c42d4)));
      expect(avatars[3].color, const Color(0xff8b5cf6));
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
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Use theme'),
      ),
    );
    await tester.pumpAndSettle();
    expect(draft, {'avatarMaterial': 'glass', 'avatarEyeColor': null});
  });
}

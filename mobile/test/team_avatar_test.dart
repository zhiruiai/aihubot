import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:openbot_mobile/core/avatar_assets.dart';
import 'package:openbot_mobile/widgets/bot_avatar.dart';
import 'package:openbot_mobile/features/bots/bot_form.dart';
import 'package:openbot_mobile/features/collaboration/team_avatar.dart';
import 'collaboration_support.dart';
import 'support.dart';
import 'widgets_test.dart' show testApp, waitFor;

void main() {
  test(
    'reviewed avatars use only the target asset or exact shared grant path',
    () async {
      final f = await fixture((_) async => jsonResponse({}));
      expect(
        botAvatarPath(f.scope, {'avatarImageId': planId}),
        '/api/workspaces/space-a/bot-avatars/$planId',
      );
      final path = '/api/shared-bots/$planId/avatar?revision=${'a' * 64}';
      expect(
        botAvatarPath(f.scope, {
          'avatarImageId': originalRequest,
          'sharedBot': {'shareId': planId, 'avatarPath': path},
        }),
        path,
      );
      for (final bad in [
        'https://untrusted.example.test$path',
        '$path&token=x',
        '$path#fragment',
        '/api/workspaces/other/bot-avatars/$planId',
      ]) {
        expect(
          botAvatarPath(f.scope, {
            'avatarImageId': originalRequest,
            'sharedBot': {'shareId': planId, 'avatarPath': bad},
          }),
          isNull,
        );
      }
      f.scope.dispose();
      f.session.dispose();
    },
  );
  testWidgets(
    'member mosaics preserve projected order, mix real people, and bind room images',
    (tester) async {
      final paths = <String>[];
      final f = await fixture((request) async {
        paths.add(request.url.toString());
        expect(request.headers['X-OpenBot-Expected-User'], 'user-a');
        return http.Response('', 404);
      });
      final bots = [
        {
          'id': planId,
          'avatarTheme': 'dinosaurs',
          'avatar': 'drop',
          'hasAvatarImage': true,
          'avatarRevision': 'abcdef0123456789',
        },
        {'avatar': 'leaf', 'color': '#466153', 'avatarTheme': 'pandas'},
        {'avatar': 'gem', 'color': '#040506'},
      ];
      final chat = {
        'id': 'grade-seven',
        'hasOtherPeople': true,
        'avatarBots': bots,
        'avatarMembers': [
          {'id': planId, 'name': 'Lin', 'avatarVersion': originalRequest},
        ],
      };
      final projected = groupMemberBots(f.scope, chat);
      expect(projected, bots);
      expect(
        botAvatarPath(f.scope, bots.first, conversationId: '../escape'),
        isNull,
      );
      await tester.pumpWidget(
        testApp(
          Scaffold(
            body: BotGroupAvatar(
              scope: f.scope,
              bots: projected,
              people: groupMemberPeople(chat),
              conversationId: 'grade-seven',
            ),
          ),
        ),
      );
      await waitFor(tester, () => paths.length == 2);
      expect(
        paths.any(
          (path) => path.endsWith(
            '/api/workspaces/space-a/conversations/grade-seven/bot-avatars/$planId?v=abcdef0123456789',
          ),
        ),
        isTrue,
      );
      expect(
        paths.any(
          (path) =>
              path.endsWith('/api/account/avatars/$planId/$originalRequest'),
        ),
        isTrue,
      );
      expect(find.byType(BotAvatar), findsNWidgets(3));
      expect(find.byType(GroupPersonAvatar), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      f.scope.dispose();
      f.session.dispose();
    },
  );
  testWidgets(
    'editing another field retains the member theme, which can also be changed or reset',
    (tester) async {
      Map<String, dynamic>? changed;
      await tester.pumpWidget(
        testApp(
          Scaffold(
            body: SingleChildScrollView(
              child: BotForm(
                initial: {
                  'name': 'Ada',
                  'role': 'Tutor',
                  'avatarTheme': 'dinosaurs',
                },
                family: 'companions',
                enabled: true,
                existingBot: true,
                onChanged: (value) => changed = value,
              ),
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(TextFormField).first, 'Lina');
      expect(changed?['avatarTheme'], 'dinosaurs');
      final picker = find.byKey(const ValueKey('botAvatarTheme'));
      await tester.ensureVisible(picker);
      await tester.tap(picker);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Pandas').last);
      await tester.pumpAndSettle();
      expect(changed?['avatarTheme'], 'pandas');
      await tester.tap(picker);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Use theme').last);
      await tester.pumpAndSettle();
      expect(changed!.containsKey('avatarTheme'), isTrue);
      expect(changed?['avatarTheme'], isNull);
    },
  );
  testWidgets('late avatar bytes cannot render after account change', (
    tester,
  ) async {
    final gate = Completer<http.Response>();
    var calls = 0;
    final f = await fixture((request) {
      calls++;
      expect(request.method, 'GET');
      expect(request.url.path, '/api/workspaces/space-a/bot-avatars/$planId');
      expect(request.headers['X-OpenBot-Expected-User'], 'user-a');
      return gate.future;
    });
    await tester.pumpWidget(
      testApp(
        Scaffold(
          body: TeamAvatar(
            scope: f.scope,
            profile: {...profile('bot-a'), 'avatarImageId': planId},
          ),
        ),
      ),
    );
    await waitFor(tester, () => calls == 1);
    f.session.user = {'id': 'user-b'};
    f.session.notifyListeners();
    gate.complete(
      http.Response.bytes(
        [0, 1, 2],
        200,
        headers: {'content-type': 'image/webp'},
      ),
    );
    await tester.runAsync(() => gate.future);
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsNothing);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    f.scope.dispose();
    f.session.dispose();
  });
}

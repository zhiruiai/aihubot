import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openbot_mobile/core/api.dart';
import 'package:openbot_mobile/core/byte_read.dart';
import 'package:openbot_mobile/core/chat_media_type.dart';
import 'package:openbot_mobile/core/message_links.dart';
import 'package:openbot_mobile/features/chat/chat_message.dart';
import 'package:openbot_mobile/features/chat/file_preview_data.dart';
import 'package:openbot_mobile/features/chat/media_surface.dart';
import 'package:openbot_mobile/features/chat/message_media_card.dart';

import 'file_export_support.dart';
import 'support.dart';
import 'widgets_test.dart' show testApp, waitFor;

Future<Uint8List> _largePng() async {
  const width = 1280, height = 960;
  final pixels = Uint8List(width * height * 4);
  final noise = Random(104);
  for (var offset = 0; offset < pixels.length; offset += 4) {
    final color = noise.nextInt(1 << 24);
    pixels[offset] = color >> 16;
    pixels[offset + 1] = color >> 8;
    pixels[offset + 2] = color;
    pixels[offset + 3] = 255;
  }
  final buffer = await ui.ImmutableBuffer.fromUint8List(pixels);
  final descriptor = ui.ImageDescriptor.raw(
    buffer,
    width: width,
    height: height,
    pixelFormat: ui.PixelFormat.rgba8888,
  );
  final codec = await descriptor.instantiateCodec();
  final image = (await codec.getNextFrame()).image;
  try {
    return (await image.toByteData(
      format: ui.ImageByteFormat.png,
    ))!.buffer.asUint8List();
  } finally {
    image.dispose();
    codec.dispose();
    descriptor.dispose();
    buffer.dispose();
  }
}

void main() {
  test(
    'media are deduplicated in reading order and exclude private, code and page links',
    () {
      const source = 'https://cdn.example.org/cat.png?v=1#image';
      final message = {
        'role': 'assistant',
        'content':
            '''
![]($source)
[duplicate]($source) [trailer](https://cdn.example.org/trailer.mp4#t=4)
`https://cdn.example.org/inline.gif`
~~~
https://cdn.example.org/code.png
~~~
![Drawing](https://images.example.org/render?x=1&y=2)
https://docs.example.org/guide
https://im.local/home.gif https://a.localhost.com/no.png
https://127.0.0.1/a.png https://u@cdn.example.org/a.png
https://cdn.example.org:9443/p.png
![SVG](https://cdn.example.org/vector.svg)
''',
      };
      final results = messageMedia(message);
      expect(results.map((item) => item.kind), [
        ChatMediaKind.image,
        ChatMediaKind.video,
        ChatMediaKind.image,
      ]);
      expect(results.map((item) => item.uri.toString()), [
        source,
        'https://cdn.example.org/trailer.mp4#t=4',
        'https://images.example.org/render?x=1&y=2',
      ]);
      message['content'] = List.generate(
        9,
        (index) => 'https://cdn.example.org/$index.jpg',
      ).join(' ');
      expect(messageMedia(message), hasLength(6));
      expect(messageLinks(message), hasLength(9));
      expect(messageMedia({...message, 'status': 'running'}), isEmpty);
    },
  );

  test(
    'video MIME, file extension, registered size and magic bytes must agree',
    () {
      final file = ChatFile.fromWorkspace({
        'id': 'asset',
        'name': 'clip.webm',
        'size': 5,
        'type': 'video/webm',
      })!;
      expect(file.video, isTrue);
      expect(
        validatedMedia(
          FileBytes(
            Uint8List.fromList([26, 69, 223, 163, 1]),
            'application/octet-stream',
          ),
          file,
        ).mimeType,
        'video/webm',
      );
      expect(
        () => validatedMedia(
          FileBytes(Uint8List.fromList([1, 2, 3, 4, 5]), 'video/webm'),
          file,
        ),
        throwsA(isA<ApiException>()),
      );
      expect(
        () => validatedMedia(
          FileBytes(Uint8List.fromList([26, 69, 223, 163]), 'video/webm'),
          file,
        ),
        throwsA(isA<ApiException>()),
      );
      expect(chatMediaMime('clip.webm', 'image/png'), isNull);
    },
  );

  testWidgets(
    'both senders get media cards; external requests wait for a tap',
    (tester) async {
      final f = await fixture(
        (_) async => fail('workspace API received a public URL'),
      );
      for (final role in ['user', 'assistant']) {
        await tester.pumpWidget(
          testApp(
            Scaffold(
              body: ListView(
                children: [
                  ChatMessage(
                    scope: f.scope,
                    message: {
                      'id': role,
                      'role': role,
                      'conversationId': 'chat-a',
                      'content':
                          '![Sketch](https://cdn.example.org/sketch.png)',
                    },
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(MessageMediaCard), findsOneWidget);
        expect(find.text('Sketch'), findsOneWidget);
        expect(find.byType(ChatMediaSurface), findsNothing);
        await tester.tap(find.text('Sketch'));
        await tester.pumpAndSettle();
        expect(find.byType(ChatMediaSurface), findsOneWidget);
      }
      await tester.pumpWidget(const SizedBox());
      f.scope.dispose();
      f.session.dispose();
    },
  );

  testWidgets(
    'generated image chat delivery reads authorized bytes and displays its thumbnail',
    (tester) async {
      final png = await tester.runAsync(_largePng);
      expect(
        png!.length,
        inInclusiveRange(2 * 1024 * 1024 + 1, 10 * 1024 * 1024),
      );
      final server = ExportServer(
        name: 'diagram.png',
        mimeType: 'image/png',
        content: png,
      );
      final f = await fixture(server.handle);
      f.scope.data = server.data;
      await tester.pumpWidget(
        testApp(
          Scaffold(
            body: ListView(
              children: [
                ChatMessage(
                  scope: f.scope,
                  message: const {
                    'role': 'assistant',
                    'kind': 'file',
                    'conversationId': 'chat-a',
                    'metadata': {'fileId': 'file-a'},
                  },
                ),
              ],
            ),
          ),
        ),
      );
      await waitFor(tester, () => find.byType(RawImage).evaluate().isNotEmpty);
      expect(tester.widget<RawImage>(find.byType(RawImage)).image?.width, 640);
      await tester.tap(find.text('diagram.png'));
      await waitFor(
        tester,
        () => find
            .byWidgetPredicate((w) => w is RawImage && w.image?.width == 1280)
            .evaluate()
            .isNotEmpty,
      );
      expect(server.requests, hasLength(2));
      expect(server.requests.last.headers['X-OpenBot-Expected-User'], 'user-a');
      expect(
        server.requests.last.url.path,
        '/api/workspaces/space-a/files/file-a/download',
      );
      await tester.pumpWidget(const SizedBox());
      f.scope.dispose();
      f.session.dispose();
    },
  );
}

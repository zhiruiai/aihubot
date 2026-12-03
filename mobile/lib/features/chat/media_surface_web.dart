import 'dart:js_interop';
import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;

import '../../core/byte_read.dart';
import '../../core/chat_media_type.dart';
import '../../l10n/strings.dart';

class ChatMediaSurface extends StatefulWidget {
  const ChatMediaSurface({super.key, required this.kind, this.uri, this.data})
    : assert((uri == null) != (data == null));
  final ChatMediaKind kind;
  final Uri? uri;
  final FileBytes? data;
  @override
  State<ChatMediaSurface> createState() => _ChatMediaSurfaceState();
}

class _ChatMediaSurfaceState extends State<ChatMediaSurface> {
  String? objectUrl;
  bool failed = false;

  @override
  void dispose() {
    if (objectUrl case final url?) web.URL.revokeObjectURL(url);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (failed) {
      return Center(child: Text(context.tr('mobileMediaUnavailable')));
    }
    final video = widget.kind == ChatMediaKind.video;
    return HtmlElementView.fromTagName(
      tagName: video ? 'video' : 'img',
      onElementCreated: (element) {
        final node = element as web.HTMLElement;
        final data = widget.data;
        final source =
            widget.uri?.toString() ??
            (objectUrl ??= web.URL.createObjectURL(
              web.Blob(
                [data!.bytes.toJS].toJS,
                web.BlobPropertyBag(type: data.mimeType),
              ),
            ));
        node.style
          ..width = '100%'
          ..height = '100%'
          ..objectFit = 'contain';
        node.addEventListener(
          'error',
          ((web.Event _) {
            if (mounted) setState(() => failed = true);
          }).toJS,
        );
        if (video) {
          final player = element as web.HTMLVideoElement;
          player
            ..controls = true
            ..playsInline = true
            ..preload = 'metadata'
            ..crossOrigin = 'anonymous'
            ..src = source;
        } else {
          final image = element as web.HTMLImageElement;
          image
            ..referrerPolicy = 'no-referrer'
            ..crossOrigin = 'anonymous'
            ..src = source;
        }
      },
    );
  }
}

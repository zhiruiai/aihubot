import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../core/byte_read.dart';
import '../../core/chat_media_type.dart';
import '../../l10n/strings.dart';
import 'media_document.dart';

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
  WebViewController? controller;
  bool failed = false, started = false, attached = false;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (started) return;
    started = true;
    if (const {
      TargetPlatform.android,
      TargetPlatform.iOS,
      TargetPlatform.macOS,
    }.contains(defaultTargetPlatform)) {
      unawaited(_open(context.tr('mobileMediaUnavailable')));
    } else {
      failed = true;
    }
  }

  Future<void> _open(String error) async {
    try {
      final view = WebViewController();
      final data = widget.data;
      await view.setJavaScriptMode(JavaScriptMode.unrestricted);
      await view.setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (request) =>
              request.url == 'about:blank' ||
                  request.url.startsWith('data:text/html')
              ? NavigationDecision.navigate
              : NavigationDecision.prevent,
          onPageFinished: (_) async {
            if (data == null || attached || !mounted) return;
            attached = true;
            try {
              await view.runJavaScript('window.parts=[]');
              for (
                var offset = 0;
                offset < data.bytes.length;
                offset += 48 * 1024
              ) {
                if (!mounted) return;
                final chunk = Uint8List.sublistView(
                  data.bytes,
                  offset,
                  math.min(data.bytes.length, offset + 48 * 1024),
                );
                await view.runJavaScript(
                  'parts.push(Uint8Array.from(atob("${base64Encode(chunk)}"), c=>c.charCodeAt(0)))',
                );
              }
              if (!mounted) return;
              await view.runJavaScript(
                'document.getElementById("media").src=URL.createObjectURL(new Blob(parts,{type:${jsonEncode(data.mimeType)}}));window.parts=[]',
              );
            } catch (_) {
              _fail();
            }
          },
          onWebResourceError: (event) {
            if (event.isForMainFrame == true) _fail();
          },
        ),
      );
      if (!mounted) return;
      setState(() => controller = view);
      await view.loadHtmlString(
        mediaDocument(
          widget.kind,
          widget.uri?.toString() ?? '',
          error,
          remote: widget.uri,
        ),
      );
    } catch (_) {
      _fail();
    }
  }

  void _fail() {
    if (mounted) setState(() => failed = true);
  }

  @override
  Widget build(BuildContext context) => failed
      ? Center(child: Text(context.tr('mobileMediaUnavailable')))
      : controller == null
      ? const Center(child: CircularProgressIndicator())
      : WebViewWidget(controller: controller!);
}

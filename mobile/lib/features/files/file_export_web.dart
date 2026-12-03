import 'dart:async';
import 'dart:js_interop';
import 'dart:ui';

import 'package:web/web.dart' as web;

import '../../core/byte_read.dart';
import 'file_export_controller.dart';

FileExportDestination defaultFileExportDestination() => _BrowserFileExport();

class _BrowserFileExport implements FileExportDestination {
  @override
  bool get supported => true;

  @override
  Future<FileExportResult> export(
    FileBytes data,
    String name,
    Rect origin, {
    required Future<void> Function() authorize,
    required void Function() guard,
  }) async {
    await authorize();
    guard();
    final url = web.URL.createObjectURL(
      web.Blob(
        [data.bytes.toJS].toJS,
        web.BlobPropertyBag(type: data.mimeType),
      ),
    );
    final link = web.HTMLAnchorElement()
      ..href = url
      ..download = name;
    try {
      web.document.body?.append(link);
      link.click();
    } finally {
      link.remove();
      Timer(const Duration(seconds: 30), () => web.URL.revokeObjectURL(url));
    }
    return FileExportResult.unknown;
  }
}

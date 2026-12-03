import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../core/api.dart';
import '../../core/byte_read.dart';
import '../../core/workspace_controller.dart';
import 'file_preview_data.dart';

class WorkspaceImageThumbnail extends StatefulWidget {
  const WorkspaceImageThumbnail({
    super.key,
    required this.scope,
    required this.file,
    required this.isCurrent,
    required this.onOpen,
  });
  final WorkspaceController scope;
  final ChatFile file;
  final bool Function() isCurrent;
  final VoidCallback onOpen;
  @override
  State<WorkspaceImageThumbnail> createState() =>
      _WorkspaceImageThumbnailState();
}

class _WorkspaceImageThumbnailState extends State<WorkspaceImageThumbnail> {
  final cancellation = ByteReadCancellation();
  ui.Image? thumbnail;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  bool get current => mounted && !cancellation.cancelled && widget.isCurrent();

  Future<void> _load() async {
    try {
      final scope = widget.scope;
      final bytes = await scope.session.api.downloadWorkspaceFile(
        scope.workspaceId,
        widget.file.id,
        expectedUser: scope.userId,
        isCurrent: () => current,
        cancellation: cancellation,
      );
      void check() {
        if (!current) throw const ApiException('STALE_SCOPE', 'scopeChanged');
      }

      check();
      final image = await previewImage(
        validatedMedia(bytes, widget.file),
        check,
        target: 640,
      );
      if (!current) {
        image.dispose();
        return;
      }
      setState(() => thumbnail = image);
    } catch (_) {
      // The attachment's file row remains available for retry, export and diagnostics.
    }
  }

  @override
  void dispose() {
    cancellation.cancel();
    thumbnail?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (thumbnail == null || !current) return const SizedBox.shrink();
    return Semantics(
      button: true,
      label: widget.file.name,
      child: InkWell(
        onTap: () {
          if (current) widget.onOpen();
        },
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 220, maxWidth: 420),
          child: RawImage(image: thumbnail, fit: BoxFit.contain),
        ),
      ),
    );
  }
}

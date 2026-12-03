import 'dart:convert';
import 'dart:ui' as ui;
import 'dart:typed_data';

import '../../core/api.dart';
import '../../core/byte_read.dart';
import '../../core/chat_media_type.dart';
import '../../core/workspace_controller.dart';

bool isWorkspaceScopedFile(Json file) =>
    file['conversationId'] == null || file['conversationId'] == '';

class ChatFile {
  const ChatFile(this.id, this.name, this.size, [this.contentType]);
  final String? contentType;
  final String id, name;
  final int size;
  String get extension => name.split('.').last.toLowerCase();
  String? get mediaMime => chatMediaMime(name, contentType);
  bool get image => chatMediaKind(mediaMime) == ChatMediaKind.image;
  bool get video => chatMediaKind(mediaMime) == ChatMediaKind.video;
  bool get html => ['html', 'htm'].contains(extension);
  bool get markdown => ['md', 'markdown'].contains(extension);
  bool get supported =>
      image ||
      video ||
      html ||
      markdown ||
      ['txt', 'csv', 'json', 'log', 'xml'].contains(extension);
  static ChatFile? fromMessage(WorkspaceController scope, Json message) {
    if (message['kind'] != 'file' || message['metadata'] is! Map) return null;
    final id = message['metadata']['fileId'];
    if (id is! String) return null;
    final file = scope.find('files', id);
    if (file == null ||
        (!isWorkspaceScopedFile(file) &&
            file['conversationId'] != message['conversationId'])) {
      return null;
    }
    return fromWorkspace(file);
  }

  static ChatFile? fromWorkspace(Json file) {
    final id = file['id'], name = file['name'], size = file['size'];
    if (id is! String ||
        !RegExp(r'^[A-Za-z0-9_-]{1,128}$').hasMatch(id) ||
        name is! String ||
        size is! int ||
        size < 0) {
      return null;
    }
    final basename = name.split(RegExp(r'[/\\]')).last;
    return basename.trim().isEmpty
        ? null
        : ChatFile(
            id,
            basename,
            size,
            file['type'] is String ? file['type'] as String : null,
          );
  }
}

String previewText(FileBytes data, ChatFile file) {
  final allowed =
      data.mimeType.startsWith('text/') ||
      [
        'application/json',
        'application/xml',
        'application/octet-stream',
      ].contains(data.mimeType);
  if (!allowed || file.image || file.video || !file.supported) {
    throw const ApiException('FILE_FORMAT', 'mobileChatFileUnsupported');
  }
  try {
    final value = utf8.decode(data.bytes);
    if (value.contains('\u0000')) throw const FormatException();
    return value;
  } on FormatException {
    throw const ApiException('FILE_FORMAT', 'mobileChatFileUnsupported');
  }
}

Future<ui.Image> previewImage(
  FileBytes data,
  void Function() check, {
  int target = 2048,
}) async {
  final b = data.bytes;
  bool prefix(List<int> signature) =>
      b.length >= signature.length &&
      List.generate(
        signature.length,
        (i) => b[i] == signature[i],
      ).every((v) => v);
  final valid = switch (data.mimeType) {
    'image/png' => prefix([137, 80, 78, 71, 13, 10, 26, 10]),
    'image/jpeg' => prefix([255, 216, 255]),
    'image/gif' =>
      prefix(ascii.encode('GIF87a')) || prefix(ascii.encode('GIF89a')),
    'image/webp' =>
      prefix([82, 73, 70, 70]) &&
          b.length >= 12 &&
          ascii.decode(b.sublist(8, 12), allowInvalid: true) == 'WEBP',
    _ => false,
  };
  if (!valid) {
    throw const ApiException('FILE_FORMAT', 'mobileChatFileUnsupported');
  }
  check();
  final buffer = await ui.ImmutableBuffer.fromUint8List(b);
  ui.ImageDescriptor? descriptor;
  ui.Codec? codec;
  ui.Image? image;
  try {
    check();
    descriptor = await ui.ImageDescriptor.encoded(buffer);
    check();
    if (descriptor.width < 1 ||
        descriptor.height < 1 ||
        descriptor.width * descriptor.height > 32 * 1024 * 1024) {
      throw const ApiException('IMAGE_TOO_LARGE', 'mobileChatImageTooLarge');
    }
    final scale =
        target /
        (descriptor.width > descriptor.height
            ? descriptor.width
            : descriptor.height);
    codec = await descriptor.instantiateCodec(
      targetWidth: scale < 1
          ? (descriptor.width * scale).round().clamp(1, target)
          : descriptor.width,
      targetHeight: scale < 1
          ? (descriptor.height * scale).round().clamp(1, target)
          : descriptor.height,
    );
    check();
    image = (await codec.getNextFrame()).image;
    check();
    final result = image;
    image = null;
    return result;
  } finally {
    image?.dispose();
    codec?.dispose();
    descriptor?.dispose();
    buffer.dispose();
  }
}

FileBytes validatedMedia(FileBytes data, ChatFile file) {
  final mime = chatMediaMime(file.name, data.mimeType);
  if (mime == null ||
      mime != file.mediaMime ||
      data.bytes.length != file.size) {
    throw const ApiException('FILE_FORMAT', 'mobileChatFileUnsupported');
  }
  final bytes = data.bytes;
  bool starts(int offset, List<int> signature) =>
      bytes.length >= offset + signature.length &&
      signature.indexed.every((entry) => bytes[offset + entry.$1] == entry.$2);
  final valid = switch (mime) {
    'video/mp4' =>
      bytes.length >= 16 &&
          starts(4, ascii.encode('ftyp')) &&
          ByteData.sublistView(bytes).getUint32(0) >= 16,
    'video/webm' => starts(0, const [0x1a, 0x45, 0xdf, 0xa3]),
    'video/ogg' => starts(0, const [79, 103, 103, 83, 0]),
    _ => file.image,
  };
  if (!valid) {
    throw const ApiException('FILE_FORMAT', 'mobileChatFileUnsupported');
  }
  return FileBytes(bytes, mime);
}

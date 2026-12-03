import 'safe_http_uri.dart';

const maxChatMediaLinks = 6;
typedef MessageMedia = ({Uri uri, String label, ChatMediaKind kind});

enum ChatMediaKind { image, video }

const _mediaTypes = {
  'png': 'image/png',
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'webp': 'image/webp',
  'gif': 'image/gif',
  'mp4': 'video/mp4',
  'webm': 'video/webm',
  'ogv': 'video/ogg',
};

String? chatMediaMime(String name, [String? contentType]) {
  final dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  final expected = _mediaTypes[name.substring(dot + 1).toLowerCase()];
  final mime = contentType?.split(';').first.trim().toLowerCase();
  return mime == null ||
          mime.isEmpty ||
          mime == expected ||
          mime == 'application/octet-stream' ||
          (expected == 'video/ogg' && mime == 'application/ogg')
      ? expected
      : null;
}

ChatMediaKind? chatMediaKind(String? mime) => mime == null
    ? null
    : mime.startsWith('image/')
    ? ChatMediaKind.image
    : ChatMediaKind.video;

ChatMediaKind? chatMediaLinkKind(Uri uri, {bool image = false}) {
  if (!isPublicMediaUri(uri)) return null;
  final name = uri.pathSegments.lastOrNull ?? '';
  return chatMediaKind(chatMediaMime(name)) ??
      (RegExp(r'\.(?:apng|avif)$', caseSensitive: false).hasMatch(name) ||
              (image && !name.contains('.'))
          ? ChatMediaKind.image
          : null);
}

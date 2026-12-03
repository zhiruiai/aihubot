final _unsafeLinkCharacters = RegExp(r'[\s\x00-\x1f\x7f\\]');

Uri? safeHttpUri(String? value) {
  if (value == null || _unsafeLinkCharacters.hasMatch(value)) return null;
  final uri = Uri.tryParse(value);
  if (uri == null ||
      (uri.scheme != 'https' && uri.scheme != 'http') ||
      !uri.hasAuthority ||
      uri.host.isEmpty ||
      uri.authority.contains('@') ||
      (uri.hasPort && (uri.port < 1 || uri.port > 65535))) {
    return null;
  }
  return uri;
}

final _publicHostLabel = RegExp(r'^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$');
final _publicTopLevel = RegExp(r'^(?:[a-z]+|xn--[a-z0-9-]+)$');

bool isPublicMediaUri(Uri uri) {
  if (uri.scheme != 'https' || uri.hasPort) return false;
  final host = uri.host.replaceFirst(RegExp(r'\.+$'), '').toLowerCase();
  final labels = host.split('.');
  if (host.length > 253 ||
      labels.length < 2 ||
      !_publicTopLevel.hasMatch(labels.last) ||
      labels.any(
        (label) =>
            !_publicHostLabel.hasMatch(label) ||
            label == 'localhost' ||
            label == 'localdomain',
      ) ||
      const {
        'local',
        'internal',
        'test',
        'invalid',
        'onion',
        'lan',
        'home',
        'arpa',
        'intranet',
        'corp',
        'example',
        'alt',
      }.contains(labels.last)) {
    return false;
  }
  return true;
}

import 'package:markdown/markdown.dart' as md;

import 'api.dart';
import 'chat_media_type.dart';
import 'safe_http_uri.dart';

typedef MessageLink = ({Uri uri, String label});
final _linkText = RegExp(r'https?://|www\.', caseSensitive: false);
final _whitespace = RegExp(r'\s+');
typedef _Parsed = ({List<MessageLink> links, List<MessageMedia> media});
final _indexed = Expando<({String content, _Parsed result})>();
const _empty = (links: <MessageLink>[], media: <MessageMedia>[]);

List<MessageLink> messageLinks(Json message) => _parse(message).links;
List<MessageMedia> messageMedia(Json message) => _parse(message).media;

_Parsed _parse(Json message) {
  final kind = message['kind'];
  final content = message['content'];
  if ((message['role'] != 'user' && message['role'] != 'assistant') ||
      (kind != null && kind != 'text') ||
      message['status'] == 'running' ||
      content is! String ||
      content.isEmpty) {
    return _empty;
  }
  final cached = _indexed[message];
  if (cached != null && cached.content == content) return cached.result;
  final text = content.length > 32768 ? content.substring(0, 32768) : content;
  if (!_linkText.hasMatch(text)) return _empty;
  final nodes = md.Document(
    extensionSet: md.ExtensionSet.gitHubFlavored,
    encodeHtml: false,
  ).parse(text);
  final seen = <Uri>{};
  final links = <MessageLink>[];
  final media = <MessageMedia>[];
  final seenMedia = <Uri>{};
  for (final element in _destinations(nodes)) {
    final image = element.tag == 'img';
    final href = element.attributes[image ? 'src' : 'href'];
    if (href == null || href.length > 2048) continue;
    final uri = safeHttpUri(href);
    if (uri == null) continue;
    final title = image ? element.attributes['alt'] ?? '' : element.textContent;
    final label = title.replaceAll(_whitespace, ' ').trim();
    if (!image && links.length < 64 && seen.add(uri)) {
      links.add((uri: uri, label: label.isEmpty ? uri.toString() : label));
    }
    if (media.length >= maxChatMediaLinks) continue;
    final kind = chatMediaLinkKind(uri, image: image);
    if (kind != null && seenMedia.add(uri)) {
      media.add((uri: uri, label: label == href ? '' : label, kind: kind));
    }
  }
  final result = (
    links: List<MessageLink>.unmodifiable(links),
    media: List<MessageMedia>.unmodifiable(media),
  );
  _indexed[message] = (content: content, result: result);
  return result;
}

Iterable<md.Element> _destinations(Iterable<md.Node> nodes) sync* {
  final pending = nodes.toList().reversed.toList();
  while (pending.isNotEmpty) {
    final node = pending.removeLast();
    if (node is! md.Element || node.tag == 'pre' || node.tag == 'code') {
      continue;
    }
    if (node.tag == 'a' || node.tag == 'img') yield node;
    pending.addAll(node.children?.reversed ?? const []);
  }
}

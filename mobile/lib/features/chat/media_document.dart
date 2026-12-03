import 'dart:convert';

import '../../core/chat_media_type.dart';

String mediaDocument(
  ChatMediaKind kind,
  String source,
  String errorLabel, {
  Uri? remote,
}) {
  const escape = HtmlEscape();
  final origin = remote == null ? 'blob:' : escape.convert(remote.origin);
  final url = escape.convert(source);
  final element = kind == ChatMediaKind.video
      ? '<video controls playsinline preload="metadata"'
      : '<img alt=""';
  final src = source.isEmpty ? '' : 'data-src="$url"';
  return '''<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src $origin; img-src $origin; style-src 'unsafe-inline'; script-src 'nonce-media'; base-uri 'none'">
<style>*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0}body{background:#15191c;color:#fff;display:grid;place-items:center;font:14px system-ui;text-align:center}img,video{width:100%;height:100%;object-fit:contain;grid-area:1/1}[hidden]{display:none}p{margin:1rem;grid-area:1/1}</style>
</head><body><p hidden>${escape.convert(errorLabel)}</p>$element id="media" crossorigin="anonymous" $src>${kind == ChatMediaKind.video ? '</video>' : ''}<script nonce="media">
const media=document.getElementById('media');
media.addEventListener('error',()=>{media.hidden=true;document.querySelector('p').hidden=false});
if(media.dataset.src)media.src=media.dataset.src;
</script></body></html>''';
}

import 'package:flutter/material.dart';

import '../../core/chat_media_type.dart';
import '../../l10n/strings.dart';
import 'chat_link_launcher.dart';
import 'media_surface.dart';

class MessageMediaCard extends StatefulWidget {
  const MessageMediaCard({
    super.key,
    required this.media,
    required this.isCurrent,
  });
  final MessageMedia media;
  final bool Function() isCurrent;
  @override
  State<MessageMediaCard> createState() => _MessageMediaCardState();
}

class _MessageMediaCardState extends State<MessageMediaCard> {
  bool show = false;
  @override
  Widget build(BuildContext context) {
    final item = widget.media;
    final theme = Theme.of(context);
    final video = item.kind == ChatMediaKind.video;
    final action = context.tr(video ? 'mobileMediaPlay' : 'mobileMediaView');
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 384),
      child: Card(
        margin: const EdgeInsets.only(top: 6),
        clipBehavior: Clip.antiAlias,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (show && widget.isCurrent())
              AspectRatio(
                aspectRatio: 16 / 9,
                child: ChatMediaSurface(
                  key: ValueKey(item.uri),
                  kind: item.kind,
                  uri: item.uri,
                ),
              ),
            ListTile(
              dense: true,
              leading: Icon(
                video ? Icons.play_circle_outline : Icons.image_outlined,
                color: theme.colorScheme.primary,
              ),
              title: Text(
                item.label.isEmpty ? action : item.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(
                item.uri.host,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              onTap: () {
                if (widget.isCurrent()) setState(() => show = !show);
              },
              trailing: IconButton(
                tooltip: context.tr('mobileChatLibraryOpenLink'),
                icon: const Icon(Icons.open_in_new, size: 18),
                onPressed: () => openChatLink(
                  context,
                  item.uri.toString(),
                  isCurrent: widget.isCurrent,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

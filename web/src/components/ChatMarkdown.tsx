import type { Element, Nodes, Root } from 'hast';
import type { Components } from 'react-markdown';
import {
  classifyChatMediaUrl,
  MAX_CHAT_MEDIA_LINKS,
  type ChatMediaLink,
} from '../../../shared/chat-media';
import { publicWebUrl } from '../../../shared/public-web-url';
import { uiText } from '../i18n';
import { workspaceApiUrl } from '../workspace-scope';
import { RemoteChatMedia } from './ChatMedia';
import { Markdown } from './Markdown';

const overflowImages = new WeakMap<Element, string>();
const mediaNodes = new WeakMap<Element, { media: ChatMediaLink; source?: string }>();

function label(node: Nodes): string {
  if (node.type === 'text') return node.value;
  if (node.type === 'element' && node.tagName === 'img') return String(node.properties.alt || '');
  return 'children' in node ? node.children.map(label).join('') : '';
}

// Inspect the rendered Markdown tree so quoted code, escaped markup, link
// definitions and GFM autolinks follow the transcript's actual semantics.
function markMedia() {
  return (root: Root) => {
    const seen = new Set<string>();
    function visit(node: Nodes) {
      if (node.type === 'element' && (node.tagName === 'a' || node.tagName === 'img')) {
        const image = node.tagName === 'img';
        const url = String((image ? node.properties.src : node.properties.href) || '');
        const linked = node.children.length === 1 ? node.children[0] : undefined;
        const wrappedImage = !image && linked?.type === 'element' && linked.tagName === 'img';
        const source = wrappedImage ? publicWebUrl(url)?.href : undefined;
        const media =
          source && wrappedImage
            ? classifyChatMediaUrl(String(linked.properties.src || ''), {
                image: true,
                label: label(linked),
              })
            : classifyChatMediaUrl(url, { image, label: label(node) });
        if (media && seen.size < MAX_CHAT_MEDIA_LINKS && !seen.has(media.url)) {
          seen.add(media.url);
          mediaNodes.set(node, { media, source });
        } else if (media && image) overflowImages.set(node, media.url);
        // A Markdown link wrapping an image stays one accessible link.
        return;
      }
      if ('children' in node) node.children.forEach(visit);
    }
    visit(root);
  };
}
const plugins = [markMedia];
const components: Components = {
  a: ({ children, href, node }) => {
    const media = node && mediaNodes.get(node);
    return media ? (
      <RemoteChatMedia key={media.media.url} {...media} />
    ) : (
      <a
        href={href ? workspaceApiUrl(href) : undefined}
        target={href?.startsWith('/api/') ? undefined : '_blank'}
        rel="noopener noreferrer"
      >
        {children}
      </a>
    );
  },
  img: ({ alt, node }) => {
    const media = node && mediaNodes.get(node);
    if (media) return <RemoteChatMedia key={media.media.url} {...media} />;
    const fallback = alt || uiText('workspace:filePreviewMarkdownImage');
    const href = node && overflowImages.get(node);
    return href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {fallback}
      </a>
    ) : (
      <span>{fallback}</span>
    );
  },
};

export function ChatMarkdown({ text }: { text: string }) {
  return <Markdown text={text} components={components} rehypePlugins={plugins} />;
}

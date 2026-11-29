import { createContext, useCallback, useContext, type ComponentProps } from 'react';
import type { GroupAccess } from '../groupCollaboration';

export function sharedConversationRoute(path: string): GroupAccess | undefined {
  const match = /^\/group\/([a-f0-9-]{36})\/([a-f0-9-]{36})\/?$/.exec(path);
  if (match) return { workspaceId: match[1], conversationId: match[2] };
}

export function isConversationRoute(path: string) {
  return !!sharedConversationRoute(path) || /^\/w\/[a-f0-9-]{36}\/?$/.test(path);
}

type NavigateConversation = (href: string, replace?: boolean) => boolean;
export const ConversationRouteContext = createContext<NavigateConversation | null>(null);

export function useOpenConversationRoute() {
  const navigate = useContext(ConversationRouteContext);
  return useCallback(
    (href: string, replace = false) => {
      if (navigate?.(href, replace)) return;
      if (replace) window.location.replace(href);
      else window.location.assign(href);
    },
    [navigate],
  );
}

export function ConversationRouteLink({
  href,
  onNavigate,
  ...props
}: Omit<ComponentProps<'a'>, 'href' | 'onClick'> & { href: string; onNavigate?: () => void }) {
  const navigate = useContext(ConversationRouteContext);
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          props.target ||
          props.download !== undefined
        )
          return;
        if (navigate?.(href)) {
          event.preventDefault();
          onNavigate?.();
        }
      }}
    />
  );
}

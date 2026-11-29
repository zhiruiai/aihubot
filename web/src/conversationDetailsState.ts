import { useCallback, useState } from 'react';

export function useConversationDetailsState(userId?: string) {
  const key = `aihubot:conversation-details:${userId ?? 'local'}`;
  const [open, setOpen] = useState(() => {
    if (window.innerWidth <= 760) return false;
    try {
      const saved = sessionStorage.getItem(key);
      if (saved !== null) return saved === 'open';
    } catch {
      // The current view can still open details when storage is disabled.
    }
    return window.innerWidth > 1150;
  });
  const setDetails = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (window.innerWidth <= 760) return;
      try {
        sessionStorage.setItem(key, next ? 'open' : 'closed');
      } catch {
        // The preference remains available for the current view.
      }
    },
    [key],
  );
  return [open, setDetails] as const;
}

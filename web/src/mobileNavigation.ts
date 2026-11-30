export type MobilePage = { view: 'home' | 'chat' | 'details'; conversationId?: string };

const field = 'openbotMobileNavigation';
type Entry = MobilePage & { scope: string; session?: string; depth: 0 | 1 | 2; routed?: boolean };

export function routedChatHistoryState(
  previous: Record<string, unknown> | null,
  scope: string,
  conversationId: string,
) {
  return {
    ...previous,
    [field]: { scope, view: 'chat', conversationId, depth: 1, routed: true } satisfies Entry,
  };
}
export function routedConversationId(state: Record<string, unknown> | null, scope: string) {
  const page = state?.[field] as Entry | undefined;
  return page?.scope === scope && page.routed && page.view !== 'home'
    ? page.conversationId
    : undefined;
}

type BrowserHistory = Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;

/** Own only same-document mobile entries; never change a workspace URL or other history state. */
export function createMobileNavigation({
  history,
  scope,
  isCurrentScope,
  onChange,
}: {
  history: BrowserHistory;
  scope: string;
  isCurrentScope: () => boolean;
  onChange: (page: MobilePage) => void;
}) {
  const session = globalThis.crypto.randomUUID();
  let enabled = false;
  let waiting = false;
  let afterBack: MobilePage | undefined;
  const entries = new Map<number, Entry>();

  function current(): Entry | undefined {
    const entry = history.state?.[field] as Entry | undefined;
    return entry?.scope === scope && entry.session === session && entries.has(entry.depth)
      ? entry
      : undefined;
  }
  function write(page: MobilePage, depth: Entry['depth'], push = false) {
    const previous = history.state;
    const prior = previous?.[field] as Entry | undefined;
    const entry: Entry = {
      ...page,
      depth,
      scope,
      session,
      ...(prior?.scope === scope && prior.routed ? { routed: true } : {}),
    };
    const state = {
      ...(previous && typeof previous === 'object' ? previous : {}),
      [field]: entry,
    };
    // Omitting the URL intentionally preserves deep-link parameters and hash fragments.
    if (push) history.pushState(state, '');
    else history.replaceState(state, '');
    entries.set(depth, entry);
    return entry;
  }
  function move(page: MobilePage): boolean {
    if (!isCurrentScope()) return false;
    if (!enabled) {
      const prior = history.state?.[field] as Entry | undefined;
      if (page.view === 'chat' && prior?.scope === scope && prior.routed) write(page, 1);
      return false;
    }
    if (waiting) {
      afterBack = page;
      return true;
    }
    let entry = current();
    if (!entry) entry = write({ view: 'home' }, 0);
    const depth = page.view === 'home' ? 0 : page.view === 'chat' ? 1 : 2;
    if (depth < entry.depth) {
      // Only entries created by this controller may be traversed programmatically.
      if (entries.has(depth)) {
        waiting = true;
        afterBack = page;
        history.go(depth - entry.depth);
        return true;
      }
    }
    if (depth === 2 && entry.depth === 0) {
      entry = write({ view: 'chat', conversationId: page.conversationId }, 1, true);
    }
    if (depth > entry.depth) {
      for (const key of entries.keys()) if (key > entry.depth) entries.delete(key);
    }
    write(page, depth, depth > entry.depth);
    onChange(page);
    return true;
  }
  return {
    activate(page: MobilePage) {
      enabled = true;
      const routed = history.state?.[field] as Entry | undefined;
      if (routed?.scope === scope && routed.routed && isCurrentScope()) {
        // The conversation router already pushed this destination. Keep Back one step from the room.
        if (!current()) entries.clear();
        onChange(write({ view: routed.view, conversationId: routed.conversationId }, routed.depth));
      } else move(page);
    },
    deactivate() {
      enabled = false;
      afterBack = undefined;
    },
    move,
    pop() {
      waiting = false;
      if (!enabled || !isCurrentScope()) {
        afterBack = undefined;
        return;
      }
      const entry = current();
      const page = afterBack;
      afterBack = undefined;
      if (!entry) {
        // A foreign/previous workspace entry is not a reason to add another history entry.
        onChange({ view: 'home' });
        return;
      }
      if (page) move(page);
      else onChange(entry);
    },
  };
}

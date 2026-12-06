import { useState } from 'react';
import { LayoutList, MessagesSquare, Orbit, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { uiText } from '../i18n';
import type { ConversationSidebarView } from '../sidebarRoster';
import { SidebarRailMenu } from './SidebarRailMenu';
import './ConversationSidebarFilters.css';
import './ConversationSidebar.css';

export type { ConversationSidebarView } from '../sidebarRoster';

const views = [
  ['bots', 'collaboration:sidebarBots', Orbit],
  ['collaboration', 'collaboration:sidebarCollaboration', MessagesSquare],
  ['all', 'collaboration:sidebarAll', LayoutList],
] as const;

function storedView(key: string): ConversationSidebarView {
  try {
    const value = sessionStorage.getItem(key);
    if (value === 'collaboration' || value === 'all') return value;
  } catch {
    // The filter remains usable when storage is unavailable.
  }
  return 'bots';
}

export function useConversationSidebarView(userId?: string) {
  const key = `aihubot:conversation-view:${userId ? `user:${userId}` : 'local'}`;
  const [saved, setSaved] = useState(() => ({ key, value: storedView(key) }));
  const value = saved.key === key ? saved.value : storedView(key);
  function setValue(next: ConversationSidebarView) {
    setSaved({ key, value: next });
    try {
      sessionStorage.setItem(key, next);
    } catch {
      // Changing the visible filter does not require storage.
    }
  }
  return [value, setValue] as const;
}

function storedCollapsed(key: string, fallback: boolean) {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return value === 'true';
  } catch {
    // The initial layout still works when storage is unavailable.
  }
  return fallback;
}

export function useConversationSidebarCollapsed(userId?: string, fallback = false) {
  const key = `aihubot:conversation-sidebar-collapsed:${userId ? `user:${userId}` : 'local'}`;
  const [saved, setSaved] = useState(() => ({ key, value: storedCollapsed(key, fallback) }));
  const value = saved.key === key ? saved.value : storedCollapsed(key, fallback);
  function setValue(next: boolean) {
    setSaved({ key, value: next });
    try {
      localStorage.setItem(key, String(next));
    } catch {
      // The current sidebar still changes when storage is unavailable.
    }
  }
  return [value, setValue] as const;
}

export function ConversationSidebarToggle({
  collapsed,
  onChange,
}: {
  collapsed: boolean;
  onChange: (next: boolean) => void;
}) {
  const label = uiText(collapsed ? 'collaboration:sidebarExpand' : 'collaboration:sidebarCollapse');
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button
      type="button"
      className="icon-button sidebar-collapse-toggle"
      aria-label={label}
      title={label}
      aria-expanded={!collapsed}
      onClick={() => onChange(!collapsed)}
    >
      <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
    </button>
  );
}

export function ConversationSidebarFilters({
  value,
  onChange,
}: {
  value: ConversationSidebarView;
  onChange: (view: ConversationSidebarView) => void;
}) {
  const activeIcon = views.find(([view]) => view === value)?.[2] ?? Orbit;
  return (
    <>
      <div
        className="conversation-sidebar-filters"
        role="group"
        aria-label={uiText('collaboration:sidebarFilterLabel')}
      >
        {views.map(([view, label]) => (
          <button
            key={view}
            type="button"
            aria-label={uiText(label)}
            title={uiText(label)}
            aria-pressed={value === view}
            onClick={() => onChange(view)}
          >
            <span>{uiText(label)}</span>
          </button>
        ))}
      </div>
      <SidebarRailMenu
        className="sidebar-filter-menu"
        label={uiText('collaboration:sidebarFilterLabel')}
        icon={activeIcon}
        items={views.map(([view, label, icon]) => ({
          label: uiText(label),
          icon,
          action: () => onChange(view),
          selected: view === value,
        }))}
      />
    </>
  );
}

const emptyLabels = {
  all: 'common:text_6c5e17bc9823',
  collaboration: 'collaboration:sidebarEmptyCollaboration',
  bots: 'collaboration:sidebarEmptyBots',
} as const;

export function ConversationSidebarEmpty({
  view,
  query,
}: {
  view: ConversationSidebarView;
  query: string;
}) {
  return (
    <p className="conversation-sidebar-empty" role="status">
      {uiText(query.trim() ? 'common:text_d73cc8cbcd38' : emptyLabels[view])}
    </p>
  );
}

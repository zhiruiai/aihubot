import { EllipsisVertical, type LucideIcon } from 'lucide-react';
import { useId, useRef, useState, type CSSProperties } from 'react';
import { uiText } from '../i18n';

export type SidebarRailItem = {
  label: string;
  icon: LucideIcon;
  action: () => void;
  selected?: boolean;
};

export function SidebarRailMenu({
  label,
  icon: Icon,
  items,
  alignBottom = false,
  className,
}: {
  label: string;
  icon: LucideIcon;
  items: readonly SidebarRailItem[];
  alignBottom?: boolean;
  className?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>();
  const selected = items.find((item) => item.selected);
  return (
    <div className={`sidebar-rail-launcher${className ? ` ${className}` : ''}`}>
      <button
        ref={trigger}
        type="button"
        className="icon-button sidebar-rail-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        title={selected ? `${label} · ${selected.label}` : label}
        popoverTarget={id}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setPosition({
            left: rect.right + 12,
            ...(alignBottom ? { bottom: window.innerHeight - rect.bottom } : { top: rect.top }),
          });
        }}
      >
        <Icon size={18} aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={menu}
        className="sidebar-rail-popover"
        popover="auto"
        role="menu"
        aria-label={label}
        style={position}
        onToggle={(event) => {
          const visible = event.newState === 'open';
          setOpen(visible);
          if (visible)
            (
              event.currentTarget.querySelector<HTMLButtonElement>('[aria-checked="true"]') ??
              event.currentTarget.querySelector<HTMLButtonElement>('button')
            )?.focus({ preventScroll: true });
        }}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const target =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? buttons.length - 1
                : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) %
                  buttons.length;
          buttons[target]?.focus();
        }}
      >
        {items.map(({ label: text, icon: ItemIcon, action, selected: checked }) => (
          <button
            type="button"
            role={checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={checked}
            key={text}
            onClick={() => {
              menu.current?.hidePopover();
              trigger.current?.focus({ preventScroll: true });
              action();
            }}
          >
            <ItemIcon size={16} aria-hidden="true" />
            <span>{text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ConversationSidebarShortcuts({ items }: { items: readonly SidebarRailItem[] }) {
  return (
    <SidebarRailMenu
      label={uiText('collaboration:sidebarShortcuts')}
      icon={EllipsisVertical}
      items={items}
      alignBottom
    />
  );
}

import { ArrowLeft, ChevronDown, ShieldCheck, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { uiText } from '../i18n';
import { IconButton } from './UI';
import './ConversationHeader.css';

export function ConversationHeader({
  title,
  avatar,
  subtitle,
  working,
  group,
  floating,
  expanded,
  onToggle,
  onBack,
  actions,
  menu,
}: {
  title?: string;
  avatar?: ReactNode;
  subtitle?: ReactNode;
  working?: boolean;
  group?: boolean;
  floating?: boolean;
  expanded: boolean;
  onToggle: () => void;
  onBack: () => void;
  actions?: ReactNode;
  menu?: ReactNode;
}) {
  return (
    <header
      className="chat-header"
      data-group={group || undefined}
      data-floating={floating || undefined}
    >
      <IconButton
        label={uiText('workspace:text_acd04aa66912')}
        className="mobile-back"
        onClick={onBack}
      >
        <ArrowLeft size={20} />
      </IconButton>
      {title && (
        <>
          <h1 className="chat-title-heading" aria-label={title}>
            <button
              type="button"
              className="chat-title"
              aria-expanded={expanded}
              title={floating && typeof subtitle === 'string' ? `${title} · ${subtitle}` : title}
              onClick={onToggle}
            >
              {avatar}
              <span className="chat-title-copy">
                <strong>{title}</strong>
                {(!floating || working) && (
                  <small className={working ? 'chat-title-working' : undefined}>{subtitle}</small>
                )}
              </span>
              <ChevronDown size={13} aria-hidden="true" />
            </button>
          </h1>
          <div className="chat-header-actions">
            {actions}
            {(!floating || !menu) && (
              <IconButton
                label={uiText(
                  expanded ? 'workspace:text_2e1b7da4ea20' : 'workspace:text_448d5d3878d0',
                )}
                onClick={onToggle}
              >
                <span className="panel-icon" />
              </IconButton>
            )}
            {menu}
          </div>
        </>
      )}
    </header>
  );
}

export function ConversationDetailsPane({
  onClose,
  group,
  children,
}: {
  onClose: () => void;
  group?: boolean;
  children: ReactNode;
}) {
  return (
    <aside
      className="details-panel"
      data-group={group || undefined}
      aria-label={uiText('workspace:text_1448e376cbc5')}
    >
      <div className="details-toolbar">
        <span>{uiText(group ? 'workspace:groupDetailsTitle' : 'workspace:text_6fed7e860168')}</span>
        <IconButton label={uiText('workspace:text_9071cfe7cd01')} onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      {children}
      <div className="details-footer">
        <ShieldCheck size={12} />
        {uiText('workspace:text_c4a503753984')}
      </div>
    </aside>
  );
}

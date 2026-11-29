import { Search, X } from 'lucide-react';
import { useRef } from 'react';
import { uiText } from '../i18n';
import './ConversationSidebarSearch.css';

export function ConversationSidebarSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = uiText('workspace:text_0db24603a35b');
  const clearLabel = uiText('common:text_b6f00afa6537');
  function clear() {
    onChange('');
    input.current?.focus();
  }

  return (
    <div className="search-box conversation-sidebar-search">
      <Search
        className="conversation-sidebar-search-icon"
        size={15}
        strokeWidth={1.7}
        aria-hidden="true"
      />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || !value) return;
          event.preventDefault();
          event.stopPropagation();
          clear();
        }}
      />
      {value && (
        <button
          type="button"
          className="conversation-sidebar-search-clear"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={clear}
        >
          <X size={14} strokeWidth={1.7} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

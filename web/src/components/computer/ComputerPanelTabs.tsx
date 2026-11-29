import { FolderOpen, Monitor } from 'lucide-react';
import { uiText } from '../../i18n';
import type { ComputerDialogModel } from './types';

const panels = [
  { key: 'screen', icon: Monitor, label: 'computer:text_fd9f1c90bafd' },
  { key: 'files', icon: FolderOpen, label: 'computer:text_39932f24fe11' },
] as const;

export function ComputerPanelTabs({
  panel,
  lifecyclePending,
  setPanel,
  id,
}: Pick<ComputerDialogModel, 'panel' | 'lifecyclePending' | 'setPanel'> & { id: string }) {
  return (
    <div
      className="computer-panel-tabs"
      role="tablist"
      aria-label={uiText('computer:text_5802516f1e10')}
      onKeyDown={(event) => {
        if (lifecyclePending) return;
        const index = ['ArrowLeft', 'ArrowRight'].includes(event.key)
          ? panels.findIndex(({ key }) => key !== panel)
          : ['Home', 'End'].indexOf(event.key);
        if (index < 0) return;
        event.preventDefault();
        setPanel(panels[index].key);
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
      }}
    >
      {panels.map(({ key, icon: Icon, label }) => (
        <button
          key={key}
          id={`${id}-${key}`}
          type="button"
          role="tab"
          aria-controls={`${id}-panel`}
          aria-selected={panel === key}
          tabIndex={panel === key ? 0 : -1}
          disabled={lifecyclePending}
          onClick={() => setPanel(key)}
        >
          <Icon size={16} aria-hidden="true" />
          {uiText(label)}
        </button>
      ))}
    </div>
  );
}

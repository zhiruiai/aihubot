import {
  Bell,
  Bot,
  Brain,
  ChartNoAxesColumn,
  ChevronDown,
  Cpu,
  Laptop,
  Monitor,
  RefreshCw,
  SlidersHorizontal,
  Smile,
  type LucideIcon,
} from 'lucide-react';
import { uiText } from '../../i18n';

const sections = {
  general: ['workspace:settingsGeneral', SlidersHorizontal],
  avatars: ['workspace:settingsAvatars', Smile],
  notifications: ['workspace:notificationsTitle', Bell],
  work: ['workspace:settingsBotWork', Bot],
  computer: ['computer:location_entry', Monitor],
  models: ['workspace:settingsModels', Cpu],
  memory: ['workspace:settingsMemory', Brain],
  devices: ['workspace:settingsDevices', Laptop],
  usage: ['workspace:usageTitle', ChartNoAxesColumn],
  updates: ['workspace:updatesTitle', RefreshCw],
} as const satisfies Record<string, readonly [string, LucideIcon]>;

export type SettingsSection = keyof typeof sections;
const groups = [
  { label: 'workspace:settingsGroupPreferences', items: ['general', 'avatars', 'notifications'] },
  { label: 'workspace:settingsGroupWorkspace', items: ['work', 'computer', 'models', 'memory'] },
  { label: 'workspace:settingsGroupSystem', items: ['devices', 'usage', 'updates'] },
] as const satisfies ReadonlyArray<{ label: string; items: readonly SettingsSection[] }>;

export function settingsSectionLabel(value: SettingsSection) {
  return uiText(sections[value][0]);
}

export function SettingsNavigation({
  value,
  canManage,
  blocked,
  recoverable = [],
  hasComputer = false,
  onChange,
}: {
  value: SettingsSection;
  canManage: boolean;
  blocked: boolean;
  recoverable?: SettingsSection[];
  hasComputer?: boolean;
  onChange: (value: SettingsSection) => void;
}) {
  const available = groups.map(({ label, items }) => ({
    label: uiText(label),
    items: items.filter(
      (id) => (id !== 'models' || canManage) && (id !== 'computer' || hasComputer),
    ),
  }));
  const unavailable = (id: SettingsSection) => blocked && value !== id && !recoverable.includes(id);
  const CurrentIcon = sections[value][1];
  return (
    <nav
      className="workspace-settings-navigation"
      aria-label={uiText('workspace:settingsCategories')}
    >
      <label className="workspace-settings-jump">
        <CurrentIcon size={16} aria-hidden="true" />
        <select
          aria-label={uiText('workspace:settingsCategories')}
          value={value}
          onChange={(event) => onChange(event.target.value as SettingsSection)}
        >
          {available.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.items.map((id) => (
                <option key={id} value={id} disabled={unavailable(id)}>
                  {settingsSectionLabel(id)}
                  {recoverable.includes(id) ? ' · ' + uiText('workspace:settingsNeedsReview') : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </label>
      <div className="workspace-settings-index">
        {available.map((group) => (
          <div className="workspace-settings-nav-group" key={group.label}>
            <span className="workspace-settings-nav-label">{group.label}</span>
            {group.items.map((id) => {
              const Icon = sections[id][1];
              return (
                <button
                  type="button"
                  key={id}
                  aria-current={value === id ? 'page' : undefined}
                  disabled={unavailable(id)}
                  onClick={() => onChange(id)}
                  onKeyDown={(event) => {
                    if (
                      !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                        event.key,
                      )
                    )
                      return;
                    event.preventDefault();
                    const buttons = Array.from(
                      event.currentTarget
                        .closest('nav')!
                        .querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
                    );
                    const current = buttons.indexOf(event.currentTarget);
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? buttons.length - 1
                          : (current +
                              (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) +
                              buttons.length) %
                            buttons.length;
                    buttons[next]?.focus();
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{settingsSectionLabel(id)}</span>
                  {recoverable.includes(id) && (
                    <small>{uiText('workspace:settingsNeedsReview')}</small>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

import { currentLanguage, uiText } from '../i18n';
import { useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { BotAgent } from '../../../shared/types';
import { GROUP_MIN_MEMBERS, GROUP_MAX_MEMBERS } from '../../../shared/group-members';
import { Avatar } from './Avatar';
import './GroupRecipients.css';

export function suggestedGroupTitle(ids: string[], agents: BotAgent[]) {
  const names = ids.map(
    (id) => agents.find((agent) => agent.id === id)?.name || uiText('bots:text_0583e9855b7b'),
  );
  if (!names.length) return '';
  return uiText('bots:text_d616e46bca6d', {
    value0: new Intl.ListFormat(currentLanguage(), { style: 'narrow' }).format(names.slice(0, 2)),
    value1: names.length > 2 ? uiText('bots:text_ae0940250474', { value0: names.length }) : '',
  }).slice(0, 100);
}
type Props = {
  agents: BotAgent[];
  ids: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
};
export function GroupRecipients(props: Props) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const selected = props.ids.map(
    (id) =>
      props.agents.find((agent) => agent.id === id) || {
        id,
        name: uiText('bots:text_0583e9855b7b'),
      },
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visible = props.agents.filter((agent) =>
    `${agent.name} ${agent.role}`.toLocaleLowerCase().includes(normalizedQuery),
  );
  const atLimit = props.ids.length >= GROUP_MAX_MEMBERS;
  const clearLabel = uiText('common:text_b6f00afa6537');
  function clearSearch() {
    setQuery('');
    search.current?.focus();
  }

  function select(id: string, checked: boolean) {
    const value = latest.current;
    if (value.disabled) return;
    if (!checked) {
      value.onChange(value.ids.filter((member) => member !== id));
      return;
    }
    if (
      value.ids.includes(id) ||
      value.ids.length >= GROUP_MAX_MEMBERS ||
      !value.agents.some((agent) => agent.id === id)
    )
      return;
    value.onChange([...value.ids, id]);
  }
  return (
    <section className="group-recipients" aria-label={uiText('bots:text_c364178d92ea')}>
      <div className="group-recipient-picker">
        <h3>{uiText('bots:text_c237b665a6d8')}</h3>
        <div className="group-recipient-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            aria-label={uiText('bots:text_346fbe2bc274')}
            placeholder={uiText('bots:text_08bf5195657d')}
            value={query}
            disabled={props.disabled}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') event.preventDefault();
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                event.stopPropagation();
                clearSearch();
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-button"
              aria-label={clearLabel}
              title={clearLabel}
              disabled={props.disabled}
              onClick={clearSearch}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="group-recipient-options">
          {visible.map((agent) => {
            const checked = props.ids.includes(agent.id);
            return (
              <label className="group-recipient-option-row" key={agent.id}>
                <Avatar agent={agent} size={30} />
                <span className="group-recipient-option">
                  <strong>{agent.name}</strong>
                  {agent.role && <small>{agent.role}</small>}
                </span>
                <span className="group-recipient-check">
                  <input
                    type="checkbox"
                    aria-label={uiText('bots:text_97441e895334', { value0: agent.name })}
                    checked={checked}
                    disabled={props.disabled || (!checked && atLimit)}
                    onChange={(event) => select(agent.id, event.target.checked)}
                  />
                  <span className="group-recipient-checkmark" aria-hidden="true">
                    <Check size={12} strokeWidth={2.5} />
                  </span>
                </span>
              </label>
            );
          })}
          {!visible.length && (
            <p className="field-help group-recipient-empty" role="status">
              {props.agents.length
                ? uiText('bots:text_9eff9532d01a')
                : uiText('bots:text_29015d6b3569')}
            </p>
          )}
        </div>
      </div>
      <div className="group-recipient-selection">
        <div className="group-recipient-heading">
          <h3>{uiText('bots:groupSelectedMembers')}</h3>
          <span aria-live="polite" aria-atomic="true">
            {props.ids.length}/{GROUP_MAX_MEMBERS}
            {uiText('bots:text_8bbb19e7903b')}
          </span>
        </div>
        {selected.length > 0 && (
          <ul className="group-recipient-tags">
            {selected.map((agent, index) => (
              <li className="group-recipient-tag" key={agent.id}>
                <Avatar agent={agent} size={20} />
                <span className="group-recipient-tag-name">{agent.name}</span>
                {index === 0 && <small>{uiText('bots:text_a525346277ed')}</small>}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={uiText('bots:text_28b9e24a18af', { value0: agent.name })}
                  disabled={props.disabled}
                  onClick={() => {
                    select(agent.id, false);
                    search.current?.focus();
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="field-help group-recipient-hint" role="status">
          {atLimit
            ? uiText('bots:text_aa9a55e7d0d1', { value0: GROUP_MAX_MEMBERS })
            : props.ids.length < GROUP_MIN_MEMBERS
              ? uiText('bots:text_fa070d2a01b4', {
                  value0: GROUP_MIN_MEMBERS,
                  value1: GROUP_MAX_MEMBERS,
                })
              : uiText('bots:text_7de580fb4ac5')}
        </p>
      </div>
    </section>
  );
}

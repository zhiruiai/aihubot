import { BookUser, ChevronDown, UserMinus } from 'lucide-react';
import { uiText } from '../i18n';
import type { useContacts } from '../useContacts';
import './GroupContactOptions.css';

type ContactControls = ReturnType<typeof useContacts>;

export function GroupContactOptions({
  directory,
  failure,
  saving,
  reload,
  setEnabled,
  remove,
}: ContactControls) {
  return (
    <div className="group-contact-settings">
      {failure === 'update' && (
        <p className="error-text" role="alert">
          {uiText('workspace:contactsUpdateFailed')}
        </p>
      )}
      <details className="group-contact-options">
        <summary>
          <BookUser size={16} aria-hidden="true" />
          {uiText('workspace:contactsTitle')}
          {directory && (
            <span className="group-contact-state">
              {directory.enabled
                ? uiText('workspace:contactsCount', { count: directory.contacts.length })
                : uiText('workspace:contactsOff')}
            </span>
          )}
          <ChevronDown className="contact-chevron" size={15} aria-hidden="true" />
        </summary>
        <div className="group-contact-body" aria-busy={saving || (!directory && !failure)}>
          {!directory && failure === 'read' && (
            <div className="group-contact-setting">
              <p className="field-help" role="alert">
                {uiText('workspace:contactsUnavailable')}
              </p>
              <button className="secondary-button" type="button" onClick={reload}>
                {uiText('workspace:contactsRetry')}
              </button>
            </div>
          )}
          {!directory && !failure && (
            <p className="field-help" role="status">
              {uiText('workspace:contactsLoading')}
            </p>
          )}
          {directory && (
            <>
              <div className="group-contact-setting">
                <p className="field-help">
                  {uiText(
                    directory.enabled ? 'workspace:contactsPrivate' : 'workspace:contactsDisabled',
                  )}
                </p>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={saving}
                  onClick={() => void setEnabled(!directory.enabled)}
                >
                  {uiText(
                    directory.enabled ? 'workspace:contactsDisable' : 'workspace:contactsEnable',
                  )}
                </button>
              </div>
              {directory.enabled && directory.contacts.length === 0 && (
                <p className="field-help">{uiText('workspace:contactsEmpty')}</p>
              )}
              {directory.enabled && directory.contacts.length > 0 && (
                <ul className="group-contact-list" aria-label={uiText('workspace:contactsTitle')}>
                  {directory.contacts.map((person) => (
                    <li key={person.userId}>
                      <span>{person.name}</span>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={saving}
                        aria-label={uiText('workspace:contactsRemove', { name: person.name })}
                        title={uiText('workspace:contactsRemove', { name: person.name })}
                        onClick={() => void remove(person.userId)}
                      >
                        <UserMinus size={15} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </details>
    </div>
  );
}

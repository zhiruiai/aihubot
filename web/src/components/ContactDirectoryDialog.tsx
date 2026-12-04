import { BookUser, Link2, Loader2, MessageCircle, Search, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { groupPath, type GroupAccess } from '../groupCollaboration';
import { uiText } from '../i18n';
import { useOpenConversationRoute } from '../platform/conversationRoutes';
import { platformApi } from '../platform/platformApi';
import { useContacts } from '../useContacts';
import { PersonInitial } from './PersonInitial';
import { Dialog, IconButton } from './UI';
import './ContactDirectoryDialog.css';

export function ContactDirectoryDialog({
  userId,
  onJoin,
  onClose,
}: {
  userId: string;
  onJoin: () => void;
  onClose: () => void;
}) {
  const { directory, failure, saving, reload, setEnabled, remove } = useContacts(userId);
  const openConversation = useOpenConversationRoute();
  const [query, setQuery] = useState('');
  const [managing, setManaging] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [error, setError] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const manageButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const cancelRemoveButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [userId]);

  const search = query.trim().toLocaleLowerCase();
  const attached = directory?.contacts ?? [];
  const contacts = attached.filter(({ name }) => name.toLocaleLowerCase().includes(search));
  const hasContacts = attached.length > 0;
  const enabled = directory?.enabled === true;
  const busy = saving || opening !== undefined;

  useEffect(() => {
    if (!enabled || !hasContacts) return;
    const input = searchInput.current;
    if (input && document.activeElement === input.closest('[role="dialog"]')) input.focus();
  }, [enabled, hasContacts]);

  useEffect(() => {
    if (!removing || saving) return;
    if (enabled && directory?.contacts.some(({ userId }) => userId === removing)) {
      cancelRemoveButton.current?.focus();
    } else {
      setRemoving(undefined);
      (searchInput.current ?? manageButton.current)?.focus();
    }
  }, [directory, removing, enabled, saving]);

  async function openContact(id: string) {
    if (request.current || saving || !enabled) return;
    const controller = new AbortController();
    request.current = controller;
    setOpening(id);
    setError('');
    try {
      const group = await platformApi<GroupAccess>(
        `/account/contacts/${encodeURIComponent(id)}/direct`,
        'POST',
        undefined,
        { expectedUser: userId, signal: controller.signal },
      );
      if (!controller.signal.aborted) {
        onClose();
        openConversation(groupPath(group));
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setOpening(undefined);
    }
  }

  function toggleContacts(nextEnabled: boolean) {
    setError('');
    setQuery('');
    setRemoving(undefined);
    void setEnabled(nextEnabled);
  }

  return (
    <Dialog
      title={uiText('workspace:contactsTitle')}
      className="contact-book-dialog"
      onClose={onClose}
      portal
      scrollBody={false}
      headerActions={
        enabled && (
          <button
            ref={manageButton}
            className="contact-book-action"
            type="button"
            disabled={busy}
            onClick={() => {
              setManaging(!managing);
              setRemoving(undefined);
            }}
          >
            {uiText(managing ? 'workspace:contactsDone' : 'workspace:contactsManage')}
          </button>
        )
      }
      footer={
        <div className="contact-book-footer">
          <button className="contact-book-action" type="button" onClick={onJoin}>
            <Link2 size={16} aria-hidden="true" />
            {uiText('collaboration:openInvite')}
          </button>
          {enabled && managing && (
            <button
              className="contact-book-action"
              type="button"
              disabled={busy}
              onClick={() => toggleContacts(false)}
            >
              {uiText('workspace:contactsDisable')}
            </button>
          )}
        </div>
      }
    >
      <div className="contact-book-body">
        {(failure || error) && (
          <p className="error-text" role="alert">
            {error ||
              uiText(
                directory ? 'workspace:contactsUpdateFailed' : 'workspace:contactsUnavailable',
              )}
          </p>
        )}
        {!directory ? (
          <div className="contact-book-state">
            {failure ? (
              <button className="secondary-button" type="button" onClick={reload}>
                {uiText('workspace:contactsRetry')}
              </button>
            ) : (
              <p role="status">
                <Loader2 className="spin" size={16} aria-hidden="true" />
                {uiText('workspace:contactsLoading')}
              </p>
            )}
          </div>
        ) : enabled && hasContacts ? (
          <>
            <div className="contact-book-search">
              <Search size={17} aria-hidden="true" />
              <input
                ref={searchInput}
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setRemoving(undefined);
                }}
                placeholder={uiText('collaboration:searchContacts')}
                aria-label={uiText('collaboration:searchContacts')}
              />
              {query && (
                <IconButton
                  label={uiText('workspace:contactsClearSearch')}
                  onClick={() => {
                    setQuery('');
                    searchInput.current?.focus();
                  }}
                >
                  <X size={15} />
                </IconButton>
              )}
            </div>
            {contacts.length ? (
              <ul className="contact-book-list" role="list">
                {contacts.map(({ userId: id, name, avatarVersion }) => (
                  <li key={id}>
                    <div className="contact-book-row">
                      <button
                        type="button"
                        className="contact-book-chat"
                        disabled={busy}
                        aria-label={uiText('collaboration:direct', { name })}
                        onClick={() => void openContact(id)}
                      >
                        <PersonInitial name={name} userId={id} avatarVersion={avatarVersion} />
                        <span className="contact-book-name" dir="auto">
                          {name}
                        </span>
                        <span className="contact-book-message">
                          {opening === id ? (
                            <Loader2 className="spin" size={16} aria-hidden="true" />
                          ) : (
                            <MessageCircle size={16} aria-hidden="true" />
                          )}
                          {uiText('workspace:groupRosterMessage')}
                        </span>
                      </button>
                      {managing && (
                        <button
                          ref={removing === id ? removeButton : undefined}
                          className="icon-button contact-book-trash"
                          type="button"
                          disabled={busy}
                          aria-expanded={removing === id}
                          aria-label={uiText('workspace:contactsRemove', { name })}
                          title={uiText('workspace:contactsRemove', { name })}
                          onClick={() => setRemoving(removing === id ? undefined : id)}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    {removing === id && (
                      <div className="contact-book-confirm">
                        <p>{uiText('workspace:contactsRemoveConfirm', { name })}</p>
                        <div>
                          <button
                            className="contact-book-action"
                            ref={cancelRemoveButton}
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              removeButton.current?.focus();
                              setRemoving(undefined);
                            }}
                          >
                            {uiText('collaboration:cancelAction')}
                          </button>
                          <button
                            className="contact-book-action contact-book-danger"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setError('');
                              void remove(id);
                            }}
                          >
                            {uiText('collaboration:removeAction')}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="contact-book-state">
                <p role="status">{uiText('collaboration:noContactMatches')}</p>
              </div>
            )}
          </>
        ) : (
          <div className="contact-book-state">
            <span className="contact-book-state-icon">
              <BookUser size={22} aria-hidden="true" />
            </span>
            <h3>
              {uiText(enabled ? 'workspace:contactsEmptyTitle' : 'workspace:contactsOffTitle')}
            </h3>
            <p>{uiText(enabled ? 'workspace:contactsEmpty' : 'workspace:contactsDisabled')}</p>
            {!enabled && (
              <button
                className="primary-button"
                type="button"
                disabled={busy}
                onClick={() => {
                  setManaging(false);
                  toggleContacts(true);
                }}
              >
                {uiText('workspace:contactsEnable')}
              </button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

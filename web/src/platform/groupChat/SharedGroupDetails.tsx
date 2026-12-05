import { ChevronRight, FileText, Globe, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Message } from '../../../../shared/types';
import { Avatar } from '../../components/Avatar';
import { ConversationDetailsPane } from '../../components/ConversationHeader';
import { PersonInitial } from '../../components/PersonInitial';
import type { GroupAccess, SharedGroup } from '../../groupCollaboration';
import { uiText } from '../../i18n';
import { websiteProjectFor } from '../../websiteProjects';
import { DetailTabs } from '../../workspace/details/DetailTabs';
import type { DetailTab } from '../../workspace/types';
import { SharedGroupFollowUp } from './SharedGroupFollowUp';

export function SharedGroupDetails({
  group,
  snapshot,
  userId,
  avatar,
  subtitle,
  onClose,
  onOpenPeople,
  onLocate,
  onOpenWebsite,
}: {
  group: GroupAccess;
  snapshot: SharedGroup;
  userId: string;
  avatar: ReactNode;
  subtitle: string;
  onClose: () => void;
  onOpenPeople?: () => void;
  onLocate: (id: string) => void;
  onOpenWebsite: (message: Message) => void;
}) {
  const [tab, setTab] = useState<DetailTab>('details');
  const library =
    tab === 'files'
      ? snapshot.messages
          .filter((message) => message.kind === 'file' || message.kind === 'website_project')
          .reverse()
      : [];
  const people = snapshot.conversation.isHumanDirect
    ? snapshot.members.filter((person) => person.userId !== userId)
    : snapshot.members;
  return (
    <ConversationDetailsPane group={!snapshot.conversation.isHumanDirect} onClose={onClose}>
      <div className="detail-identity">
        {avatar}
        <div className="detail-identity-copy">
          <h2>{snapshot.conversation.title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>
      <DetailTabs group value={tab} available={['details', 'files']} onChange={setTab} />
      <div
        className="detail-content shared-conversation-details"
        role="tabpanel"
        id={`detail-content-${tab}`}
        aria-labelledby={`detail-tab-${tab}`}
      >
        {tab === 'files' ? (
          <>
            {!library.length && (
              <p className="field-help">{uiText('collaboration:noSharedAttachments')}</p>
            )}
            {library.map((message) => {
              const project = websiteProjectFor(message);
              const title = project?.title || String(message.metadata?.name || message.content);
              const Icon = project ? Globe : FileText;
              return (
                <button
                  type="button"
                  className="member-row"
                  key={message.id}
                  onClick={() => (project ? onOpenWebsite(message) : onLocate(message.id))}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span title={title}>{title}</span>
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              );
            })}
          </>
        ) : (
          <>
            {people.length > 0 && (
              <section className="detail-section">
                <div className="section-label">
                  <span>{uiText('collaboration:person')}</span>
                </div>
                {people.map((person) => (
                  <div className="member-mini" key={person.userId}>
                    <PersonInitial
                      name={person.name}
                      userId={person.userId}
                      avatarVersion={person.avatarVersion}
                    />
                    <span>{person.name}</span>
                    {person.userId === userId && (
                      <small>{uiText('workspace:groupRosterSelf')}</small>
                    )}
                  </div>
                ))}
                {onOpenPeople && (
                  <button className="add-detail-row" type="button" onClick={onOpenPeople}>
                    <Users size={16} aria-hidden="true" />
                    {uiText('workspace:text_fa2ff3c379a7')}
                  </button>
                )}
              </section>
            )}
            {snapshot.agents.length > 0 && (
              <section className="detail-section">
                <div className="section-label">
                  <span>Bot</span>
                </div>
                {snapshot.agents.map((agent) => (
                  <div className="member-mini" key={agent.id}>
                    <Avatar agent={agent} group={group} userId={userId} size={28} />
                    <div className="shared-group-bot-person">
                      <span>{agent.name}</span>
                      {agent.ownership && (
                        <small>
                          {uiText(
                            agent.ownership.source === 'recorded'
                              ? 'collaboration:botOwner'
                              : 'collaboration:botWorkspaceOwner',
                            { name: agent.ownership.name },
                          )}
                        </small>
                      )}
                    </div>
                  </div>
                ))}
              </section>
            )}
            {!snapshot.conversation.isHumanDirect && (
              <SharedGroupFollowUp
                key={group.conversationId}
                group={group}
                snapshot={snapshot}
                userId={userId}
                onLocate={onLocate}
              />
            )}
          </>
        )}
      </div>
    </ConversationDetailsPane>
  );
}

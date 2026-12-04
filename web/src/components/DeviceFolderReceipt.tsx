import { Laptop } from 'lucide-react';
import type { Message } from '../../../shared/types';
import type { GroupPerson } from '../groupCollaboration';
import { uiText } from '../i18n';

export function DeviceFolderReceipt({
  message,
  members,
}: {
  message: Message;
  members?: readonly Pick<GroupPerson, 'userId' | 'name'>[];
}) {
  if (message.role !== 'assistant' || message.status !== 'done') return null;
  const value = message.metadata?.deviceFolderReceipt;
  if (!value || typeof value !== 'object') return null;
  const receipt = value as Record<string, unknown>;
  if (
    receipt.status !== 'done' ||
    receipt.executionLocation !== 'client' ||
    typeof receipt.id !== 'string' ||
    !receipt.id ||
    typeof receipt.ownerUserId !== 'string' ||
    !receipt.ownerUserId ||
    (receipt.operation !== 'list' && receipt.operation !== 'read' && receipt.operation !== 'write')
  )
    return null;
  const name = members?.find((member) => member.userId === receipt.ownerUserId)?.name;
  return (
    <span className="shared-group-device-receipt">
      <Laptop size={13} aria-hidden="true" />
      {name
        ? uiText('collaboration:deviceCompleted', { name })
        : uiText('collaboration:deviceCompletedRequester')}
    </span>
  );
}

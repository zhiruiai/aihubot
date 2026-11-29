import { UserRound } from 'lucide-react';
import { personAvatarIdentity } from '../personAvatarIdentity';
import './PersonInitial.css';

export function PersonInitial({ name = '', className }: { name?: string; className?: string }) {
  const { monogram, tone } = personAvatarIdentity(name);
  return (
    <span
      className={className ? `group-person-initial ${className}` : 'group-person-initial'}
      data-person-tone={tone}
      aria-hidden="true"
      dir="auto"
    >
      {monogram || <UserRound size={16} strokeWidth={1.65} />}
    </span>
  );
}

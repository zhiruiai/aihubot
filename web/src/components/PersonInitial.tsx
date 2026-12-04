import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { personAvatarIdentity, type PersonPortrait } from '../personAvatarIdentity';
import './PersonInitial.css';

const hair: Record<PersonPortrait, string> = {
  sweep:
    'M15 31C12 23 15 15 21 11C26 8 33 8 38 9Q45 11 49 10Q48 18 40 20Q35 21 31 25L26 30Q23 27 21 30Q19 34 24 36L23 41Q17 39 15 31Z',
  crop: 'M15 31Q12 16 23 11Q32 6 42 12L47 16L46 21L37 19L35 22L27 22L25 29Q21 27 20 31Q20 34 24 35L23 40Q17 38 15 31Z',
  wave: 'M11 39Q16 35 14 27Q12 17 21 12Q29 6 39 11Q44 13 46 18Q39 15 34 20Q29 24 27 31Q26 42 15 44Q18 41 18 38Q13 41 11 39Z',
  coil: 'M15 33Q9 30 13 24Q9 19 15 16Q14 10 21 11Q23 5 29 9Q35 4 39 10Q47 8 47 15Q50 21 42 22Q38 20 34 23Q30 22 27 28L25 31Q20 28 20 33Q20 35 24 36L22 40Q16 39 15 33Z',
};

export function PersonInitial({
  name = '',
  userId,
  avatarVersion,
  className,
}: {
  name?: string;
  userId?: string;
  avatarVersion?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState('');
  const photo =
    userId && avatarVersion
      ? `/api/account/avatars/${encodeURIComponent(userId)}/${encodeURIComponent(avatarVersion)}`
      : '';
  const { portrait, tone, mirrored } = personAvatarIdentity(name);
  return (
    <span
      className={className ? `group-person-initial ${className}` : 'group-person-initial'}
      data-person-tone={tone}
      aria-hidden="true"
    >
      {photo && failed !== photo ? (
        <img src={photo} alt="" draggable={false} onError={() => setFailed(photo)} />
      ) : portrait ? (
        <svg viewBox="0 0 64 64" data-portrait={portrait} focusable="false">
          <g transform={mirrored ? 'translate(64) scale(-1 1)' : undefined}>
            <path
              fill="var(--person-shoulder)"
              d="M1 66Q3 54 16 49L24 46L37 45L45 49Q57 52 63 66Z"
            />
            <path
              fill="var(--person-face)"
              d="M16 26Q16 12 30 12Q45 12 45 25L45 27L49 32Q50 34 46 35L44 40Q43 43 39 43L35 43L36 47Q33 53 22 48L25 39Q16 34 16 26Z"
            />
            <path fill="var(--person-hair)" d={hair[portrait]} />
            <path fill="var(--person-hair)" d="M40 26.5Q42 25 44 26.5L42 28Z" />
            <path
              fill="var(--person-hair)"
              opacity=".5"
              d="M21 47Q29 52 36 46.5L38.5 47.5Q31 57 19 48Z"
            />
          </g>
        </svg>
      ) : (
        <UserRound className="person-unknown" size={16} strokeWidth={1.8} />
      )}
    </span>
  );
}

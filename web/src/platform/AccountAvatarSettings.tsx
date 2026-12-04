import { Camera, Loader2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { AccountSession, PlatformUser } from '../../../shared/platform';
import { PersonInitial } from '../components/PersonInitial';
import { uiText } from '../i18n';
import type { MutationGate } from './accountActions';
import { platformApi, PlatformApiError } from './platformApi';

async function squareImage(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  ) {
    throw new Error(uiText('account:avatarFormat'));
  }
  const image = new Image();
  const source = URL.createObjectURL(file);
  try {
    image.src = source;
    await image.decode();
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    if (!size) throw new Error();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    context.drawImage(
      image,
      (image.naturalWidth - size) / 2,
      (image.naturalHeight - size) / 2,
      size,
      size,
      0,
      0,
      256,
      256,
    );
    return canvas.toDataURL('image/png').split(',')[1];
  } catch {
    throw new Error(uiText('account:avatarFormat'));
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function AccountAvatarSettings({
  user,
  gate,
  onProfile,
  onRevalidate,
}: {
  user: PlatformUser;
  gate: MutationGate;
  onProfile: (session: AccountSession) => void;
  onRevalidate: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState(false);
  async function change(file: File | null) {
    if (!gate.begin()) return;
    setWorking(true);
    setError('');
    setUpdated(false);
    let revalidate = false;
    try {
      const image = file ? await squareImage(file) : null;
      const result = await platformApi<AccountSession>(
        '/account/avatar',
        'PATCH',
        { expectedUserId: user.id, image },
        { signal: AbortSignal.timeout(30000) },
      );
      onProfile(result);
      setUpdated(true);
    } catch (cause) {
      revalidate = cause instanceof PlatformApiError && [401, 409].includes(cause.status);
      setError(cause instanceof Error ? cause.message : uiText('account:avatarFormat'));
    } finally {
      gate.finish();
      setWorking(false);
      if (revalidate) onRevalidate();
    }
  }
  return (
    <div className="account-avatar-field">
      <PersonInitial name={user.name} userId={user.id} avatarVersion={user.avatarVersion} />
      <div className="account-avatar-actions">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          aria-label={uiText('account:avatarChange')}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void change(file);
          }}
        />
        <button
          type="button"
          className="secondary-button"
          disabled={gate.busy}
          onClick={() => input.current?.click()}
        >
          {working ? <Loader2 size={15} className="spin" /> : <Camera size={15} />}
          {uiText('account:avatarChange')}
        </button>
        {user.avatarVersion && (
          <button
            type="button"
            className="platform-text-button"
            disabled={gate.busy}
            onClick={() => void change(null)}
          >
            {uiText('account:avatarRemove')}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="platform-error">
          {error}
        </p>
      )}
      {updated && (
        <p role="status" className="account-settings-saved">
          {uiText('account:avatarSaved')}
        </p>
      )}
    </div>
  );
}

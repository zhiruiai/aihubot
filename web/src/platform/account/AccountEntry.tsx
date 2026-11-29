import type { CSSProperties, ReactNode } from 'react';
import { AppBrandMark } from '../../components/AppBrandMark';
import { uiText } from '../../i18n/account';
import './AccountEntry.css';

const illustration = { '--account-entry-illustration': 'url(/auth-orca.webp)' } as CSSProperties;

export function AccountEntry({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <main className="account-entry">
      <div className="account-entry-layout">
        <div className="account-entry-identity" style={illustration}>
          <a className="account-entry-brand" href="/login">
            <AppBrandMark size={28} />
            <span>aihubot</span>
          </a>
          <p className="account-entry-caption">{uiText('account:entryCaption')}</p>
        </div>
        <section className="account-entry-content" aria-labelledby="account-entry-title">
          <header className="account-entry-header">
            <h1 id="account-entry-title">{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </header>
          {children}
        </section>
      </div>
    </main>
  );
}

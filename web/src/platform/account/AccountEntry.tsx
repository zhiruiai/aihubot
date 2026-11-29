import type { ReactNode } from 'react';
import { AppBrandMark } from '../../components/AppBrandMark';
import { uiText } from '../../i18n/account';
import './AccountEntry.css';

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
        <div className="account-entry-identity">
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

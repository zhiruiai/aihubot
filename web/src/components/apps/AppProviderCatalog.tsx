import { ArrowUpRight, Check, ChevronRight, Plus } from 'lucide-react';
import type { ConnectedApp } from '../../../../shared/app-connections';
import { appConnectionStatus } from '../../appConnections';
import { appProviders, providerConnection, type AppProvider } from '../../appProviders';
import { uiText } from '../../i18n';
import { AppProviderMark } from './AppProviderMark';
import './AppProviderCatalog.css';

const categories = ['all', 'productivity', 'communication', 'design', 'code', 'noAuth'] as const;
export type ProviderCategory = (typeof categories)[number] | 'connected';

const recommended = ['notion', 'linear', 'github', 'miro', 'slack', 'context7'];
const communication = new Set(['slack', 'intercom']);
const design = new Set(['miro', 'webflow']);

function matchesCategory(provider: AppProvider, category: ProviderCategory) {
  if (category === 'communication') return communication.has(provider.id);
  if (category === 'design') return design.has(provider.id);
  if (category === 'noAuth') return provider.authType === 'none';
  return category === 'all' || category === provider.category;
}

export function ProviderCategoriesView({
  category,
  onChange,
}: {
  category: ProviderCategory;
  onChange: (value: ProviderCategory) => void;
}) {
  return (
    <div
      className="provider-categories"
      role="group"
      aria-label={uiText('workspace:providerCategories')}
    >
      {categories.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={category === value}
          onClick={() => onChange(value)}
        >
          {uiText(`workspace:providerCategory_${value}`)}
        </button>
      ))}
    </div>
  );
}

export function AppProviderCatalog({
  apps,
  category,
  search,
  canManage,
  busy,
  onSelect,
  onOpen,
  onCategory,
}: {
  apps: ConnectedApp[];
  category: ProviderCategory;
  search: string;
  canManage: boolean;
  busy: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onCategory?: (category: ProviderCategory) => void;
}) {
  if (category === 'connected') return null;
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const providers = appProviders.filter((provider) => {
    const searchable =
      `${provider.name} ${provider.url} ${provider.keywords} ${uiText(`workspace:${provider.descriptionKey}`)}`.toLowerCase();
    return matchesCategory(provider, category) && words.every((word) => searchable.includes(word));
  });
  const grouped = category === 'all' && !words.length;
  const groups: { title: string; items: AppProvider[]; filter?: ProviderCategory }[] = grouped
    ? [
        {
          title: uiText('workspace:providerRecommended'),
          items: providers.filter((p) => recommended.includes(p.id)),
        },
        ...(['productivity', 'code'] as const).map((key) => ({
          title: uiText(`workspace:providerCategory_${key}`),
          items: providers.filter((p) => p.category === key && !recommended.includes(p.id)),
          filter: key,
        })),
      ]
    : [
        {
          title: words.length
            ? uiText('workspace:providerMatches')
            : uiText(`workspace:providerCategory_${category}`),
          items: providers,
        },
      ];
  return (
    <section className="provider-catalog" aria-label={uiText('workspace:providerCatalog')}>
      {providers.length ? (
        groups
          .filter((group) => group.items.length)
          .map((group) => (
            <section className="provider-section" key={group.title}>
              <div className="provider-section-heading">
                <h3>{group.title}</h3>
                {group.filter && onCategory && (
                  <button type="button" onClick={() => group.filter && onCategory(group.filter)}>
                    {uiText('workspace:providerViewAll')}{' '}
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
              <ul className="provider-grid" role="list">
                {group.items.map((provider) => {
                  const app = providerConnection(provider, apps);
                  const action =
                    app?.status === 'connected' ? 'Connected' : app ? 'Continue' : 'Configure';
                  const actionLabel = uiText(`workspace:provider${action}Label`, {
                    name: provider.name,
                  });
                  const documentationLabel = uiText('workspace:providerDocumentationLabel', {
                    name: provider.name,
                  });
                  const description = uiText(`workspace:${provider.descriptionKey}`);
                  return (
                    <li key={provider.id} className="provider-card">
                      <AppProviderMark provider={provider} />
                      <div className="provider-title">
                        <div className="provider-name-line">
                          <strong>{provider.name}</strong>
                          <a
                            className="provider-documentation"
                            href={provider.documentation}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={documentationLabel}
                            title={documentationLabel}
                          >
                            <ArrowUpRight size={13} aria-hidden="true" />
                          </a>
                        </div>
                        <p className="provider-description" title={description}>
                          {description}
                        </p>
                      </div>
                      <div className="provider-card-actions">
                        <span className="provider-status" data-status={app?.status}>
                          {app
                            ? appConnectionStatus(app.status)
                            : uiText(`workspace:providerAuth_${provider.authType}`)}
                        </span>
                        <button
                          type="button"
                          disabled={busy || (!app && !canManage)}
                          aria-label={actionLabel}
                          title={actionLabel}
                          onClick={() => (app ? onOpen(app.id) : onSelect(provider.id))}
                        >
                          {app?.status === 'connected' ? (
                            <Check size={13} aria-hidden="true" />
                          ) : (
                            !app && <Plus size={13} aria-hidden="true" />
                          )}
                          {uiText(`workspace:provider${action}`)}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
      ) : (
        <p className="field-help">{uiText('workspace:providerNoResults')}</p>
      )}
    </section>
  );
}

import { ArrowLeft, ArrowUpRight, ChevronRight, Plus, Search } from 'lucide-react';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { uiText, type UiTextKey } from '../../i18n';
import {
  filterStarterTemplates,
  type StarterTemplate,
  type StarterTemplateId,
} from '../../starterTemplates';
import { Avatar } from '../Avatar';
import './MarketplaceBrowse.css';

const featuredIds = [
  'engineering-lead',
  'design-review',
  'meeting-recap',
  'search-content-brief',
  'frontend-designer',
  'research',
  'content-operations',
];

const sections: { label: UiTextKey; ids: string[] }[] = [
  {
    label: 'workspace:marketplaceEngineering',
    ids: [
      'engineering-lead',
      'engineering',
      'frontend-designer',
      'connector-builder',
      'design-review',
      'image-alt-text',
      'release-acceptance',
    ],
  },
  {
    label: 'workspace:marketplaceWriting',
    ids: ['writing', 'content-operations', 'briefing', 'search-content-brief'],
  },
  {
    label: 'workspace:marketplaceCollaboration',
    ids: ['coordination', 'feishu-assistant', 'dingtalk-assistant', 'wecom-assistant'],
  },
  {
    label: 'workspace:marketplaceProductivity',
    ids: ['organization', 'support', 'skill-curator', 'inbox-triage', 'meeting-recap'],
  },
  { label: 'workspace:marketplaceSales', ids: ['prospect-research', 'sales-call-review'] },
  { label: 'workspace:marketplaceProduct', ids: ['product-scope'] },
  { label: 'workspace:marketplacePeople', ids: ['interview-coordinator'] },
  { label: 'workspace:marketplaceResearch', ids: ['research', 'analysis'] },
];

const marketplaceSources: Record<string, string> = {
  'inbox-triage': 'email-inbox-manager',
  'prospect-research': 'pg',
  'sales-call-review': 'sales-call-coach',
  'meeting-recap': 'echo',
  'search-content-brief': 'seo-aeo-desk',
  'design-review': 'critiquito',
  'image-alt-text': 'imogen',
  'interview-coordinator': 'mr-toms',
  'product-scope': 'pm-bot',
  'release-acceptance': 'startup-qa-bot',
};

export function MarketplaceBrowse({
  templates,
  selected,
  review,
  disabled,
  canCreate,
  onSelect,
  onBack,
  renderSystem,
}: {
  templates: StarterTemplate[];
  selected?: StarterTemplate;
  review?: ReactNode;
  disabled?: boolean;
  canCreate: boolean;
  onSelect(id: StarterTemplateId): void;
  onBack(): void;
  renderSystem?: () => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<UiTextKey>();
  const activeTrigger = useRef<HTMLButtonElement>(null);
  const browse = useRef<HTMLElement>(null);
  const index = new Map<string, StarterTemplate>(templates.map((item) => [item.id, item]));
  const groups = sections
    .map(({ label, ids }) => ({
      key: label,
      label: uiText(label),
      items: ids.flatMap((id) => index.get(id) ?? []),
    }))
    .filter((group) => group.items.length);
  const unassigned = templates.filter((item) => !groups.some(({ items }) => items.includes(item)));
  if (unassigned.length)
    groups.push({
      key: 'workspace:marketplaceMore',
      label: uiText('workspace:marketplaceMore'),
      items: unassigned,
    });

  const filtered = !!query.trim() || !!category;
  const groupSelected = groups.find(({ key }) => key === category);
  const results = filterStarterTemplates(groupSelected?.items ?? templates, query, '');
  const featured = featuredIds.flatMap((id) => index.get(id) ?? []).slice(0, 4);
  const source = selected && marketplaceSources[selected.id];
  const search = uiText('workspace:starterSearch');
  function back() {
    onBack();
    requestAnimationFrame(() => {
      (activeTrigger.current?.isConnected ? activeTrigger.current : browse.current)?.focus();
    });
  }

  function row(item: StarterTemplate, featured = false) {
    return (
      <button
        type="button"
        key={item.id}
        className={featured ? 'marketplace-feature' : 'marketplace-row'}
        style={{ '--catalog-tint': item.profile.color } as CSSProperties}
        aria-label={uiText('workspace:marketplacePreview', { name: item.profile.name })}
        disabled={disabled}
        onClick={(event) => {
          activeTrigger.current = event.currentTarget;
          onSelect(item.id);
        }}
      >
        <span className="marketplace-art">
          <Avatar agent={item.profile} size={featured ? 51 : 36} />
        </span>
        <span className="marketplace-copy">
          <strong title={item.profile.name}>{item.profile.name}</strong>
          <small title={item.profile.description}>
            {featured ? item.profile.role : item.profile.description}
          </small>
        </span>
        {featured ? (
          <ChevronRight size={16} aria-hidden="true" />
        ) : (
          <span className="marketplace-row-cta" aria-hidden="true">
            {canCreate && <Plus size={14} />}
            {uiText(canCreate ? 'workspace:marketplaceAdd' : 'workspace:marketplaceView')}
          </span>
        )}
      </button>
    );
  }

  return (
    <>
      <section
        ref={browse}
        tabIndex={-1}
        hidden={!!selected}
        className="marketplace-browse"
        aria-label={uiText('workspace:starterTitle')}
      >
        <div className="marketplace-controls">
          <div
            className="marketplace-categories"
            role="group"
            aria-label={uiText('workspace:starterCategory')}
          >
            {[{ key: undefined, label: uiText('workspace:starterAll') }, ...groups].map(
              ({ key, label }) => (
                <button
                  type="button"
                  key={key ?? 'all'}
                  aria-pressed={key === category}
                  disabled={disabled}
                  onClick={() => setCategory(key)}
                >
                  {label}
                </button>
              ),
            )}
          </div>
          <label className="marketplace-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label={search}
              placeholder={uiText('workspace:starterSearchHint')}
              value={query}
              disabled={disabled}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        {filtered ? (
          <section className="marketplace-section">
            <div className="marketplace-section-heading">
              <h3>{groupSelected?.label ?? uiText('workspace:marketplaceResults')}</h3>
              <span aria-live="polite">
                {uiText('workspace:marketplaceCount', { count: results.length })}
              </span>
            </div>
            {results.length ? (
              <div className="marketplace-list">{results.map((item) => row(item))}</div>
            ) : (
              <p className="marketplace-empty" role="status">
                {uiText('workspace:starterEmpty')}
              </p>
            )}
          </section>
        ) : (
          <>
            {!!featured.length && (
              <section
                className="marketplace-section"
                aria-label={uiText('workspace:marketplaceFeatured')}
              >
                <div className="marketplace-section-heading">
                  <h3>{uiText('workspace:marketplaceFeatured')}</h3>
                  <a
                    className="marketplace-reference"
                    href="https://grok.com/marketplace"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {uiText('workspace:marketplaceSources')}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </div>
                <div className="marketplace-feature-grid">
                  {featured.map((item) => row(item, true))}
                </div>
              </section>
            )}
            {renderSystem?.()}
            {groups.map(({ key, label, items }) => (
              <section className="marketplace-section" key={key} aria-label={label}>
                <div className="marketplace-section-heading">
                  <h3>{label}</h3>
                  {items.length > 4 && (
                    <button
                      type="button"
                      className="marketplace-reference"
                      disabled={disabled}
                      onClick={() => {
                        setCategory(key);
                        browse.current?.scrollIntoView({ block: 'start' });
                        browse.current?.focus({ preventScroll: true });
                      }}
                    >
                      {uiText('workspace:providerViewAll')}
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="marketplace-list">{items.slice(0, 4).map((item) => row(item))}</div>
              </section>
            ))}
          </>
        )}
      </section>
      {selected && (
        <div className="marketplace-review">
          <div className="marketplace-review-navigation">
            <button type="button" className="marketplace-back" disabled={disabled} onClick={back}>
              <ArrowLeft size={16} aria-hidden="true" />
              {uiText('workspace:marketplaceBack')}
            </button>
            {source && (
              <a
                className="marketplace-reference"
                href={`https://grok.com/marketplace/bots/${source}`}
                target="_blank"
                rel="noreferrer"
              >
                {uiText('workspace:marketplaceSource')}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            )}
          </div>
          {review}
        </div>
      )}
    </>
  );
}

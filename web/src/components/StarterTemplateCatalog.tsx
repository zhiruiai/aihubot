import { StarterCapabilitySummary } from './StarterCapabilitySummary';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { BotProfileDraft } from '../botProfiles';
import type { CreationStarter } from '../../../shared/creation-requests';
import { currentLanguage, uiText } from '../i18n';
import type { Language } from '../i18n/language';
import { starterBotPacks } from '../starterSkillPacks';
import {
  filterStarterTemplates,
  starterTemplates,
  type StarterTemplateId,
} from '../starterTemplates';
import { Avatar } from './Avatar';
import { BotTemplatePreview } from './BotTemplatePreview';
import { MarketplaceBrowse } from './templates/MarketplaceBrowse';
import './StarterTemplateCatalog.css';
export function StarterTemplateCatalog(props: {
  canCreate: boolean;
  disabled?: boolean;
  current: () => boolean;
  onChoose: (profile: BotProfileDraft, starter: CreationStarter) => void;
  onInstall?: (id: StarterTemplateId, language: Language) => void;
  installError?: string;
  excludedIds?: readonly StarterTemplateId[];
  renderSystem?: () => ReactNode;
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState(''),
    [selected, setSelected] = useState<string>(),
    [page, setPage] = useState(0);
  const preview = useRef<HTMLElement>(null);
  useEffect(() => {
    const panel = preview.current;
    if (!panel) return;
    panel.focus({ preventScroll: true });
    if (props.onInstall || window.matchMedia('(max-width: 760px)').matches)
      panel.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latest = useRef(props);
  latest.current = props;
  const templates = starterTemplates().filter(
    (template) => !props.excludedIds?.includes(template.id),
  );
  const categories = [...new Set(templates.map((template) => template.category))];
  const activeCategory = categories.includes(category) ? category : '';
  const visible = filterStarterTemplates(templates, query, activeCategory);
  const language = currentLanguage();
  const pageSize = 4;
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const shown = visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const item = (props.onInstall ? templates : shown).find((template) => template.id === selected);
  const included = item ? starterBotPacks(item.id, language) : [];
  const live = () => mounted.current && latest.current.current() && !latest.current.disabled;
  const actions =
    item &&
    (props.canCreate ? (
      <div className="starter-selected-actions">
        {props.onInstall && (
          <button
            type="button"
            className="primary-button"
            disabled={props.disabled}
            onClick={() => {
              if (live() && latest.current.canCreate) latest.current.onInstall?.(item.id, language);
            }}
          >
            {uiText(props.disabled ? 'workspace:starterInstalling' : 'workspace:starterInstall')}
          </button>
        )}
        <button
          type="button"
          className={props.onInstall ? 'secondary-button' : 'primary-button'}
          disabled={props.disabled}
          onClick={() => {
            if (live() && latest.current.canCreate)
              latest.current.onChoose(structuredClone(item.profile), {
                id: item.id,
                language,
              });
          }}
        >
          {uiText('workspace:starterUse')}
        </button>
      </div>
    ) : (
      <p className="field-help">{uiText('workspace:starterOwner')}</p>
    ));
  const review = item && (
    <section
      ref={preview}
      tabIndex={-1}
      className="starter-selected"
      aria-label={uiText('workspace:starterReview')}
    >
      {!props.onInstall || !props.canCreate ? actions : null}
      {props.installError && (
        <p className="error-text" role="alert">
          {props.installError}
        </p>
      )}
      <div className="starter-selected-scroll">
        <BotTemplatePreview
          compact
          headerActions={props.onInstall && props.canCreate ? actions : undefined}
          skillDetails={<StarterCapabilitySummary skills={included} detailed />}
          blueprint={{
            version: 1,
            profile: item.profile,
            skills: included.map((pack) => ({
              name: pack.name,
              description: pack.description,
              content: pack.instructions,
            })),
            routines: [],
          }}
        />
      </div>
    </section>
  );
  if (props.onInstall)
    return (
      <MarketplaceBrowse
        templates={templates}
        selected={item}
        review={review}
        canCreate={props.canCreate}
        disabled={props.disabled}
        renderSystem={props.renderSystem}
        onSelect={(id) => {
          if (live()) setSelected(id);
        }}
        onBack={() => {
          if (live()) setSelected(undefined);
        }}
      />
    );
  return (
    <section className="starter-catalog" aria-label={uiText('workspace:starterTitle')}>
      <p>{uiText('workspace:starterIntro')}</p>
      <div className="starter-filters">
        <div className="starter-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            disabled={props.disabled}
            aria-label={uiText('workspace:starterSearch')}
            placeholder={uiText('workspace:starterSearchHint')}
            onChange={(event) => {
              if (live()) {
                setQuery(event.target.value);
                setPage(0);
              }
            }}
          />
        </div>
        <label>
          {uiText('workspace:starterCategory')}
          <select
            value={activeCategory}
            disabled={props.disabled}
            onChange={(event) => {
              if (live()) {
                setCategory(event.target.value);
                setSelected(undefined);
                setPage(0);
              }
            }}
          >
            <option value="">{uiText('workspace:starterAll')}</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={`starter-browser${item ? ' has-selection' : ''}`}>
        <div className="starter-results">
          <div className="starter-grid">
            {shown.map((template) => (
              <button
                type="button"
                key={template.id}
                className={`starter-card${selected === template.id ? ' selected' : ''}`}
                aria-pressed={selected === template.id}
                disabled={props.disabled}
                onClick={() => {
                  if (live()) setSelected(template.id);
                }}
              >
                <Avatar agent={template.profile} size={44} />
                <span className="starter-copy">
                  <strong>{template.profile.name}</strong>
                  <span className="starter-outcome">{template.profile.description}</span>
                  <span className="starter-meta">
                    <small>{template.category}</small>
                  </span>
                </span>
              </button>
            ))}
          </div>
          {!visible.length && <p role="status">{uiText('workspace:starterEmpty')}</p>}
          {pageCount > 1 && (
            <nav className="starter-pagination" aria-label={uiText('workspace:starterPages')}>
              <button
                type="button"
                className="icon-button"
                aria-label={uiText('workspace:starterPrevious')}
                disabled={props.disabled || currentPage === 0}
                onClick={() => {
                  if (live()) setPage(currentPage - 1);
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <span aria-live="polite">
                {uiText('workspace:starterPage', { page: currentPage + 1, total: pageCount })}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={uiText('workspace:starterNext')}
                disabled={props.disabled || currentPage + 1 >= pageCount}
                onClick={() => {
                  if (live()) setPage(currentPage + 1);
                }}
              >
                <ChevronRight size={16} />
              </button>
            </nav>
          )}
        </div>
        {review}
      </div>
      <p className="starter-notice">{uiText('workspace:starterNotice')}</p>
    </section>
  );
}

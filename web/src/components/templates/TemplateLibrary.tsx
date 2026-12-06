import { currentLanguage, uiText } from '../../i18n';
import { ChevronRight, LibraryBig, RefreshCw, Search, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BotTemplate, BotTemplateSummary } from '../../../../shared/bot-templates';
import { botTemplatePath } from '../../../../shared/bot-templates';
import { BotTemplateAvatar } from '../BotTemplatePreview';
import '../BotTemplates.css';
import { Dialog } from '../UI';
import { Common } from './types';
import { StarterTemplateCatalog } from '../StarterTemplateCatalog';
import { StarterTemplateCreate } from './StarterTemplateCreate';
import { SmartTeamPanel } from '../SmartTeamPanel';
import { TeamStarterPicker } from '../team/TeamStarterPicker';
import { useStarterBotInstall } from './useStarterBotInstall';
import type { BotProfileDraft } from '../../botProfiles';
import type { CreationStarter } from '../../../../shared/creation-requests';
import type { SystemBotId } from '../../../../shared/system-bots';
import { systemBotReceipt, systemStarterIds } from '../../systemBots';
import { SystemBotDirectory } from './SystemBotDirectory';

const collectionEmptyStates = {
  search: {
    icon: Search,
    title: 'workspace:templateCollectionNoMatches',
    help: 'workspace:templateCollectionSearchHelp',
  },
  mine: {
    icon: LibraryBig,
    title: 'workspace:templateCollectionMineEmpty',
    help: 'workspace:templateCollectionMineHelp',
  },
  gallery: {
    icon: UsersRound,
    title: 'workspace:templateCollectionPublishedEmpty',
    help: undefined,
  },
} as const;

export function TemplateLibrary(props: Common) {
  const [tab, setTab] = useState<'system' | 'starters' | 'teams' | 'gallery' | 'mine'>('starters'),
    [gallery, setGallery] = useState<BotTemplateSummary[]>([]),
    [mine, setMine] = useState<BotTemplate[]>([]),
    [queries, setQueries] = useState({ gallery: '', mine: '' }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [starter, setStarter] = useState<{ profile: BotProfileDraft; origin?: CreationStarter }>();
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamDirty, setTeamDirty] = useState(false);
  const [leave, setLeave] = useState<() => void>();
  const [opening, setOpening] = useState<SystemBotId>();
  const openingRef = useRef(false);
  const starterInstall = useStarterBotInstall(props);
  const locked = teamBusy || starterInstall.busy || !!opening;
  const sequence = useRef(0),
    latest = useRef(props);
  latest.current = props;
  async function read() {
    if (tab !== 'gallery' && tab !== 'mine') return;
    const ticket = props.scope.ticket(),
      order = ++sequence.current;
    if (!props.scope.current(ticket)) return;
    setBusy(true);
    setError('');
    try {
      if (tab === 'mine') {
        const value = await props.scope.request<BotTemplate[]>('/bot-templates');
        if (props.scope.current(ticket) && order === sequence.current) setMine(value);
      } else {
        const response = await fetch('/api/bot-template-gallery', {
          credentials: props.userId ? 'same-origin' : 'omit',
          cache: 'no-store',
          headers: props.userId ? { 'X-OpenBot-Expected-User': props.userId } : undefined,
        });
        if (!response.ok) throw new Error(uiText('common:text_c35c777b5ad6'));
        const value = await response.json();
        if (props.scope.current(ticket) && order === sequence.current)
          setGallery(Array.isArray(value) ? value : value.items || []);
      }
    } catch (cause) {
      if (props.scope.current(ticket) && order === sequence.current)
        setError((cause as Error).message);
    } finally {
      if (props.scope.current(ticket) && order === sequence.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!props.owner && tab === 'mine') {
      setMine([]);
      setTab('starters');
      return;
    }
    if (tab === 'gallery' || tab === 'mine') void read();
    else {
      setBusy(false);
      setError('');
    }
    return () => {
      sequence.current++;
    };
  }, [tab, props.scope, props.owner]);
  const collection = tab === 'gallery' || (tab === 'mine' && props.owner);
  const collectionTab = tab === 'mine' ? 'mine' : 'gallery';
  const query = queries[collectionTab];
  const search = query.trim().toLowerCase();
  const emptyState = collectionEmptyStates[search ? 'search' : collectionTab];
  const EmptyIcon = emptyState.icon;
  const updateQuery = (value: string) =>
    setQueries((previous) => ({ ...previous, [collectionTab]: value }));
  const matches = (value: string) => value.toLowerCase().includes(search);
  const filteredMine = mine.filter((item) =>
    matches(`${item.blueprint.profile.name} ${item.blueprint.profile.role}`),
  );
  const filteredGallery = gallery.filter((item) =>
    matches(`${item.name} ${item.role} ${item.description}`),
  );
  const resultCount = tab === 'mine' ? filteredMine.length : filteredGallery.length;
  function navigate(action: () => void) {
    if (locked || !props.scope.current(props.scope.ticket())) return;
    if (teamDirty) setLeave(() => action);
    else action();
  }
  function pickTab(next: typeof tab) {
    if (next === tab) return;
    navigate(() => {
      starterInstall.clearError();
      setTab(next);
    });
  }
  async function openSystemBot(id: SystemBotId) {
    const ticket = props.scope.ticket();
    if (openingRef.current || !latest.current.owner || !props.scope.current(ticket)) return;
    openingRef.current = true;
    setOpening(id);
    setError('');
    try {
      const result = systemBotReceipt(
        await props.scope.request(`/system-bots/${id}`, 'POST', { locale: currentLanguage() }),
        id,
      );
      if (latest.current.owner && props.scope.current(ticket))
        latest.current.onSystemBotOpen?.(result);
    } catch {
      if (props.scope.current(ticket)) setError(uiText('workspace:systemBotOpenFailed'));
    } finally {
      openingRef.current = false;
      if (props.scope.current(ticket)) setOpening(undefined);
    }
  }
  const systemDirectory = () => (
    <SystemBotDirectory
      canOpen={props.owner && !!props.onSystemBotOpen}
      pending={opening}
      error={tab === 'system' || tab === 'starters' ? error : ''}
      onOpen={(id) => void openSystemBot(id)}
    />
  );
  if (starter && props.owner)
    return (
      <StarterTemplateCreate
        {...props}
        profile={starter.profile}
        starter={starter.origin}
        onBack={() => {
          if (props.scope.current(props.scope.ticket())) setStarter(undefined);
        }}
      />
    );
  return (
    <Dialog
      title={uiText('workspace:botGalleryTitle')}
      className={`bot-template-dialog bot-gallery-frame${collection ? ' bot-gallery-collection' : ''}`}
      scrollBody
      onClose={() => navigate(props.onClose)}
    >
      <div className="segmented" role="tablist" aria-label={uiText('common:text_02a897db6c07')}>
        <button
          type="button"
          role="tab"
          disabled={locked}
          aria-selected={tab === 'starters'}
          className={tab === 'starters' ? 'active' : ''}
          onClick={() => pickTab('starters')}
        >
          {uiText('workspace:starterOriginal')}
        </button>
        <button
          type="button"
          role="tab"
          disabled={locked}
          aria-selected={tab === 'system'}
          className={tab === 'system' ? 'active' : ''}
          onClick={() => pickTab('system')}
        >
          {uiText('workspace:systemBotsTab')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'teams'}
          className={tab === 'teams' ? 'active' : ''}
          disabled={locked}
          onClick={() => pickTab('teams')}
        >
          {uiText('workspace:teamStarterTitle')}
        </button>
        <button
          type="button"
          role="tab"
          disabled={locked}
          aria-selected={tab === 'gallery'}
          className={tab === 'gallery' ? 'active' : ''}
          onClick={() => pickTab('gallery')}
        >
          {uiText('workspace:starterPublished')}
        </button>
        {props.owner && (
          <button
            type="button"
            role="tab"
            disabled={locked}
            aria-selected={tab === 'mine'}
            className={tab === 'mine' ? 'active' : ''}
            onClick={() => {
              if (latest.current.owner) pickTab('mine');
            }}
          >
            {uiText('common:text_65e433b24dab')}
          </button>
        )}
      </div>
      {leave && (
        <div className="bot-form-notice" role="alert">
          <p>{uiText('bots:text_310a2cdc4f6e')}</p>
          <div>
            <button type="button" className="secondary-button" onClick={() => setLeave(undefined)}>
              {uiText('bots:text_fd4b9e3b6c68')}
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={locked}
              onClick={() => {
                if (!props.scope.current(props.scope.ticket())) return;
                setLeave(undefined);
                setTeamDirty(false);
                leave();
              }}
            >
              {uiText('bots:text_fc0ee8283b68')}
            </button>
          </div>
        </div>
      )}
      {tab === 'system' || (tab === 'mine' && !props.owner) ? (
        systemDirectory()
      ) : tab === 'starters' ? (
        <StarterTemplateCatalog
          canCreate={props.owner}
          disabled={locked}
          renderSystem={systemDirectory}
          onInstall={starterInstall.install}
          installError={starterInstall.error}
          excludedIds={systemStarterIds}
          current={() => props.scope.current(props.scope.ticket())}
          onChoose={(profile, origin) => {
            if (latest.current.owner && props.scope.current(props.scope.ticket()))
              setStarter({
                profile: structuredClone(profile),
                origin: origin && structuredClone(origin),
              });
          }}
        />
      ) : tab === 'teams' ? (
        props.owner && props.teamTemplates ? (
          <SmartTeamPanel
            {...props.teamTemplates}
            templatesOnly
            openOnly
            workspaceId={props.workspaceId}
            userId={props.userId}
            onBusy={setTeamBusy}
            onDirty={setTeamDirty}
            onCreated={(plan, _start, confirmed) => {
              if (latest.current.owner && props.scope.current(props.scope.ticket()))
                latest.current.teamTemplates?.onCreated(plan, false, confirmed);
            }}
          />
        ) : (
          <TeamStarterPicker
            disabled={false}
            hideHeading
            existingTeams={props.teamTemplates?.existingTeams}
          />
        )
      ) : (
        <section
          className="template-collection"
          aria-label={uiText(
            tab === 'mine' ? 'common:text_65e433b24dab' : 'workspace:starterPublished',
          )}
        >
          <div className="template-collection-toolbar">
            <label className="template-collection-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label={uiText('common:text_7702a2649c1e')}
                placeholder={uiText('common:text_d27bc73f3285')}
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="icon-button template-collection-refresh"
              disabled={busy}
              onClick={() => void read()}
              aria-label={uiText('common:text_ac4b4541d328')}
              title={uiText('common:text_ac4b4541d328')}
            >
              <RefreshCw size={17} className={busy ? 'spin' : ''} aria-hidden="true" />
            </button>
          </div>
          <div className="template-collection-results" key={collectionTab}>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            {busy && (
              <p className="field-help" role="status">
                {uiText('common:text_c500eb769b5c')}
              </p>
            )}
            {resultCount > 0 ? (
              <div className="template-library-list">
                {tab === 'mine'
                  ? filteredMine.map((item) => (
                      <button
                        type="button"
                        className="template-library-row"
                        key={item.id}
                        onClick={() => props.onManage(item.id)}
                      >
                        <BotTemplateAvatar
                          workspaceId={props.workspaceId}
                          userId={props.userId}
                          blueprint={item.blueprint}
                          avatarPath={item.avatarPath}
                          size={38}
                        />
                        <span className="template-library-identity">
                          <strong>{item.blueprint.profile.name}</strong>
                          <small>{item.blueprint.profile.role}</small>
                        </span>
                        <span className="template-library-meta">
                          {item.publication
                            ? item.publication.audience === 'public'
                              ? uiText('common:text_cc0b0bca3d60')
                              : uiText('common:text_4e66b24fd230')
                            : uiText('common:text_98d5200f51fa')}
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ))
                  : filteredGallery.map((item) => (
                      <a
                        className="template-library-row"
                        key={item.token}
                        href={botTemplatePath(item.token)}
                        onClick={(event) => {
                          if (
                            event.button !== 0 ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          const path = botTemplatePath(item.token);
                          if (path && props.scope.current(props.scope.ticket()))
                            props.onOpenPublic(path);
                        }}
                      >
                        <BotTemplateAvatar
                          summary={item}
                          workspaceId={props.workspaceId}
                          userId={props.userId}
                          size={38}
                        />
                        <span className="template-library-identity">
                          <strong>{item.name}</strong>
                          <small>{item.role}</small>
                        </span>
                        <span className="template-library-meta">
                          <span>
                            {uiText(
                              item.audience === 'team'
                                ? 'common:text_c161962b0f5f'
                                : 'common:text_7a73baf0ce9a',
                            )}
                          </span>
                          <small>
                            {uiText('workspace:templateCollectionStats', {
                              skills: item.skillCount,
                              routines: item.routineCount,
                            })}
                          </small>
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </a>
                    ))}
              </div>
            ) : (
              !busy &&
              !error && (
                <div className="template-collection-empty">
                  <div className="template-collection-empty-icon" aria-hidden="true">
                    <EmptyIcon size={24} />
                  </div>
                  <h3>{uiText(emptyState.title)}</h3>
                  {emptyState.help && <p>{uiText(emptyState.help)}</p>}
                  {search ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => updateQuery('')}
                    >
                      {uiText('workspace:templateCollectionClearSearch')}
                    </button>
                  ) : (
                    tab === 'gallery' && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => pickTab('starters')}
                      >
                        {uiText('workspace:templateCollectionBrowseOriginals')}
                      </button>
                    )
                  )}
                </div>
              )
            )}
          </div>
        </section>
      )}
    </Dialog>
  );
}

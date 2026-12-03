import { useState } from 'react';
import { ArrowUpRight, ChevronRight, Globe2 } from 'lucide-react';
import type { WebResearch, WebResearchIssue } from '../../../shared/web-research';
import { classifyChatMediaUrl, MAX_CHAT_MEDIA_LINKS } from '../../../shared/chat-media';
import { RemoteChatMedia } from './ChatMedia';
import { formatNumber, uiText, type UiTextKey } from '../i18n';
import './WebResearchCard.css';

const issueText: Record<WebResearchIssue, UiTextKey> = {
  search_task_limit: 'workspace:webResearchSearchTaskLimit',
  search_retry_limit: 'workspace:webResearchSearchRetryLimit',
  fetch_task_limit: 'workspace:webResearchFetchTaskLimit',
  upstream_rate_limit: 'workspace:webResearchProviderRateLimit',
  timeout: 'workspace:webResearchTimeout',
  unavailable: 'workspace:webResearchUnavailable',
  fetch_empty: 'workspace:webResearchFetchEmpty',
  failed: 'workspace:webResearchFailed',
};

export function WebResearchCard({ research }: { research: WebResearch }) {
  const [expanded, setExpanded] = useState(false);
  const counts = [
    ['workspace:webResearchSearches', research.searches],
    ['workspace:webResearchCached', research.cachedSearches],
    ['workspace:webResearchEmptySearches', research.emptySearches],
    ['workspace:webResearchPages', research.pagesRead],
  ] as const;
  const [firstIssue] = research.issues;
  const previewed = new Set<string>();
  const desktop =
    typeof document !== 'undefined' && document.documentElement.dataset.openbotDesktop === 'true';
  return (
    <details
      className="web-research-card"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="web-research-summary">
        <Globe2 size={16} aria-hidden="true" />
        <span className="web-research-summary-content">
          <span className="web-research-heading">
            <strong>{uiText('workspace:webResearchTitle')}</strong>
            <span>{research.provider}</span>
          </span>
          {counts.some(([, count]) => count > 0) && (
            <span className="web-research-stats">
              {counts.map(([label, count]) =>
                count > 0 ? (
                  <span key={label}>{uiText(label, { total: formatNumber(count) })}</span>
                ) : null,
              )}
            </span>
          )}
          {firstIssue && (
            <span className="web-research-status">{uiText(issueText[firstIssue])}</span>
          )}
        </span>
        <ChevronRight className="web-research-chevron" size={15} aria-hidden="true" />
      </summary>
      <div className="web-research-details">
        {research.issues.length > 1 && (
          <ul className="web-research-issues">
            {research.issues.slice(1).map((issue) => (
              <li key={issue}>{uiText(issueText[issue])}</li>
            ))}
          </ul>
        )}
        <strong>{uiText('workspace:webResearchSources')}</strong>
        {research.sources.length > 0 ? (
          <>
            {desktop && (
              <p className="web-research-desktop-hint">
                {uiText('workspace:updatesDesktopLinkHint')}
              </p>
            )}
            <ul className="web-research-sources">
              {research.sources.map(({ title, url, kind, imageUrl }) => {
                const direct = classifyChatMediaUrl(url, { label: title });
                const media =
                  direct ??
                  (imageUrl && classifyChatMediaUrl(imageUrl, { image: true, label: title }));
                if (media && previewed.size < MAX_CHAT_MEDIA_LINKS && !previewed.has(media.url)) {
                  previewed.add(media.url);
                  return (
                    <li key={url}>
                      {expanded && <RemoteChatMedia key={media.url} media={media} source={url} />}
                    </li>
                  );
                }
                return (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                    >
                      <span className="web-research-source-copy">
                        <span className="web-research-source-title">{title}</span>
                        <span className="web-research-source-meta">
                          {new URL(url).hostname} ·{' '}
                          {uiText(
                            kind === 'page'
                              ? 'workspace:webResearchSourceRead'
                              : 'workspace:webResearchSourceSearch',
                          )}
                        </span>
                      </span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="web-research-empty">{uiText('workspace:webResearchNoSources')}</p>
        )}
      </div>
    </details>
  );
}

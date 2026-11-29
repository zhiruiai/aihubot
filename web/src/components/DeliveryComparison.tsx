import { useEffect, useId, useState } from 'react';
import {
  createFilePreview,
  type FilePreviewContent,
  type FilePreviewIdentity,
} from '../filePreview';
import { deliveryText, type DeliveryComparisonFile } from '../deliveryComparison';
import { formatDate, uiText } from '../i18n';
import { websiteTextDiff, type WebsiteTextDiff } from '../websiteTextDiff';
import './DeliveryComparison.css';

type Props = {
  content: FilePreviewContent;
  candidates: readonly DeliveryComparisonFile[];
  identity: FilePreviewIdentity;
  currentIdentity: () => FilePreviewIdentity;
};

export function DeliveryComparison({ content, candidates, identity, currentIdentity }: Props) {
  const [selected, setSelected] = useState('');
  const label = useId();
  const candidate = candidates.find((file) => file.href === selected) ?? candidates[0];
  const name = candidate?.name;
  const href = candidate?.href;
  const [result, setResult] = useState<
    { href: string; diff: WebsiteTextDiff; partial: boolean } | { href: string; error: true }
  >();
  useEffect(() => {
    if (!href || !name) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const previous = createFilePreview({
      href,
      name,
      identity,
      currentIdentity,
      onChange(state) {
        if (state.status === 'loading') return;
        if (state.status !== 'ready') {
          setResult({ href, error: true });
          return;
        }
        void Promise.all([deliveryText(state.content, signal), deliveryText(content, signal)]).then(
          ([before, after]) => {
            if (!signal.aborted && previous.current())
              setResult({
                href,
                diff: websiteTextDiff(before.text, after.text),
                partial: before.limited || after.limited,
              });
          },
          () => {
            if (!signal.aborted && previous.current()) setResult({ href, error: true });
          },
        );
      },
    });
    void previous.load();
    return () => {
      controller.abort();
      previous.close();
    };
  }, [content, href, name, identity, currentIdentity]);
  const current = result?.href === href ? result : undefined;
  const diff = current && 'diff' in current ? current.diff : undefined;
  return (
    <section className="delivery-comparison" aria-label={uiText('workspace:deliveryCompare')}>
      <div className="delivery-comparison-control">
        <label htmlFor={label}>{uiText('workspace:deliveryCompareAgainst')}</label>
        <select id={label} value={href} onChange={(event) => setSelected(event.target.value)}>
          {candidates.map((file) => (
            <option key={file.href} value={file.href}>
              {file.name} · {formatDate(file.createdAt, { dateStyle: 'short', timeStyle: 'short' })}
            </option>
          ))}
        </select>
      </div>
      <p className="field-help">{uiText('workspace:deliveryCompareTextOnly')}</p>
      {!current && <p role="status">{uiText('workspace:websiteDiffLoading')}</p>}
      {current && 'error' in current && <p role="alert">{uiText('workspace:websiteDiffFailed')}</p>}
      {diff?.kind === 'limited' && <p role="status">{uiText('workspace:deliveryCompareLimited')}</p>}
      {diff?.kind === 'ready' && current && 'partial' in current && (
        <>
          {(current.partial || diff.truncated) && (
            <p role="status">{uiText('workspace:deliveryComparePartial')}</p>
          )}
          <p role="status">
            {diff.added || diff.removed
              ? uiText('workspace:websiteDiffCount', { added: diff.added, removed: diff.removed })
              : uiText('workspace:deliveryCompareNoChanges')}
          </p>
          {diff.rows.length > 0 && (
            <ol
              className="delivery-comparison-lines"
              aria-label={uiText('workspace:websiteDiffLines')}
            >
              {diff.rows.map((row, index) => (
                <li key={index} data-kind={row.kind}>
                  {row.kind === 'gap' ? (
                    uiText('workspace:websiteDiffUnchanged', { count: row.count })
                  ) : (
                    <>
                      <span
                        aria-label={
                          row.kind === 'added'
                            ? uiText('workspace:websiteDiffAddedLine')
                            : row.kind === 'removed'
                              ? uiText('workspace:websiteDiffRemovedLine')
                              : undefined
                        }
                      >
                        {row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ''}
                      </span>
                      <span>{row.text}</span>
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}

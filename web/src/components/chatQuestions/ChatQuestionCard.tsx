import { Check, ChevronDown, PencilLine } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { currentLanguage, uiText, type UiTextKey } from '../../i18n';
import { useChatQuestion, type ChatQuestionProps } from './useChatQuestion';
import './ChatQuestionCard.css';

const phaseNotices: Partial<Record<ReturnType<typeof useChatQuestion>['phase'], UiTextKey>> = {
  unavailable: 'workspace:questionUnavailable',
  unknown: 'workspace:questionUnknown',
  retry: 'workspace:questionRetryHelp',
};

export function ChatQuestionCard(props: ChatQuestionProps) {
  const id = useId();
  const customInput = useRef<HTMLInputElement>(null);
  const {
    question,
    selected,
    requester,
    allowed,
    busy,
    phase,
    failed,
    selectEnabled,
    select,
    custom,
    customText,
    chooseCustom,
    editCustom,
    canRespond,
    respond,
  } = useChatQuestion(props);
  useEffect(() => {
    if (custom) customInput.current?.focus();
  }, [custom]);

  if (question.status === 'answered') {
    const answer =
      question.answer.text ??
      new Intl.ListFormat(currentLanguage(), { style: 'short', type: 'conjunction' }).format(
        question.options
          .filter((option) => selected.includes(option.id))
          .map((option) => option.label),
      );
    return (
      <form
        className="chat-question-card chat-question-answered"
        aria-label={question.question}
        onSubmit={(event) => event.preventDefault()}
      >
        <details>
          <summary className="chat-question-answer">
            <span className="chat-question-confirmed">
              <Check size={13} strokeWidth={2.5} aria-hidden="true" />
            </span>
            <strong>{answer}</strong>
            <span className="chat-question-status" role="status">
              {uiText('workspace:questionAnswered')}
            </span>
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <p className="chat-question-original">{question.question}</p>
        </details>
      </form>
    );
  }

  const notice = !requester
    ? 'workspace:questionReadOnly'
    : !allowed
      ? 'workspace:questionUnavailable'
      : failed
        ? 'workspace:questionFailed'
        : phaseNotices[phase];
  return (
    <form
      className="chat-question-card"
      aria-labelledby={id}
      aria-busy={busy || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void respond();
      }}
    >
      <fieldset disabled={!selectEnabled}>
        <legend id={id}>{question.question}</legend>
        <p className="chat-question-instructions">
          {uiText(
            question.mode === 'single'
              ? 'workspace:questionChooseOne'
              : 'workspace:questionChooseSeveral',
          )}
        </p>
        <div className="chat-question-options">
          {question.options.map((option) => (
            <label key={option.id} className="chat-question-option">
              <input
                type={question.mode === 'single' ? 'radio' : 'checkbox'}
                name={id}
                checked={!custom && selected.includes(option.id)}
                onChange={() => select(option.id)}
              />
              <span>
                <strong>{option.label}</strong>
                {option.description && (
                  <span className="chat-question-description">{option.description}</span>
                )}
              </span>
            </label>
          ))}
        </div>
        {allowed &&
          phase !== 'unavailable' &&
          (custom ? (
            <label className="chat-question-custom-field">
              <PencilLine size={15} aria-hidden="true" />
              <input
                ref={customInput}
                type="text"
                maxLength={500}
                aria-label={uiText('workspace:questionCustom')}
                placeholder={uiText('workspace:questionCustomPlaceholder')}
                value={customText}
                onChange={(event) => editCustom(event.currentTarget.value)}
              />
            </label>
          ) : (
            <button type="button" className="chat-question-custom-trigger" onClick={chooseCustom}>
              <PencilLine size={15} aria-hidden="true" />
              {uiText('workspace:questionCustom')}
            </button>
          ))}
      </fieldset>
      {notice && (
        <p className="chat-question-status" role="status">
          {uiText(notice)}
        </p>
      )}
      {allowed && phase !== 'unavailable' && (
        <div className="chat-question-actions">
          {phase === 'unknown' || phase === 'checking' ? (
            <button
              type="button"
              className="ghost-button"
              disabled={busy}
              onClick={() => void respond(true)}
            >
              {uiText(
                phase === 'checking' ? 'workspace:questionChecking' : 'workspace:questionCheck',
              )}
            </button>
          ) : (
            <button type="submit" className="primary-button" disabled={busy || !canRespond}>
              {uiText(
                phase === 'sending'
                  ? 'workspace:questionSubmitting'
                  : phase === 'retry'
                    ? 'workspace:questionRetry'
                    : 'workspace:questionSubmit',
              )}
            </button>
          )}
        </div>
      )}
    </form>
  );
}

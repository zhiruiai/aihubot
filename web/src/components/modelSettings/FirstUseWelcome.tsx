import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Braces,
  Check,
  Compass,
  Feather,
  ListChecks,
  MessagesSquare,
} from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { uiText } from '../../i18n';
import { AppBrandMark } from '../AppBrandMark';
import './FirstUseWelcome.css';

const purposes = [
  { id: 'write', label: 'settings:firstUsePurposeWrite', icon: Feather },
  { id: 'organize', label: 'settings:firstUsePurposeOrganize', icon: ListChecks },
  { id: 'collaborate', label: 'settings:firstUsePurposeCollaborate', icon: MessagesSquare },
  { id: 'develop', label: 'settings:firstUsePurposeDevelop', icon: Braces },
  { id: 'learn', label: 'settings:firstUsePurposeLearn', icon: BookOpen },
  { id: 'explore', label: 'settings:firstUsePurposeExplore', icon: Compass },
] as const;

export type FirstUsePurpose = (typeof purposes)[number]['id'];

export default function FirstUseWelcome({
  purpose = null,
  onPurposeChange,
  onContinue,
  onSkip,
  onBack,
}: {
  purpose?: FirstUsePurpose | null;
  onPurposeChange: (purpose: FirstUsePurpose) => void;
  onContinue: () => void;
  onSkip: () => void;
  onBack: () => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section className="first-use-welcome" aria-labelledby={id}>
      <header className="first-use-welcome-bar">
        <div className="first-use-wordmark">
          <AppBrandMark size={30} />
          <span>Ai-HuBot</span>
        </div>
        <button type="button" className="first-use-text-action" onClick={onSkip}>
          {uiText('settings:firstUsePurposeSkip')}
        </button>
      </header>

      <div className="first-use-welcome-content">
        <h1 ref={heading} tabIndex={-1} id={id}>
          {uiText('settings:firstUsePurposeTitle')}
        </h1>
        <div className="first-use-purposes" role="radiogroup" aria-labelledby={id}>
          {purposes.map(({ id: value, icon: Icon, label }) => (
            <label key={value} className="first-use-choice" data-purpose={value}>
              <input
                type="radio"
                name={id}
                value={value}
                checked={purpose === value}
                onChange={() => onPurposeChange(value)}
              />
              <span className="first-use-choice-icon">
                <Icon size={21} aria-hidden="true" />
              </span>
              <span>{uiText(label)}</span>
              <span className="first-use-choice-check" aria-hidden="true">
                {purpose === value && <Check size={11} strokeWidth={3} />}
              </span>
            </label>
          ))}
        </div>
        <footer className="first-use-welcome-footer">
          <button type="button" className="first-use-text-action" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" />
            {uiText('common:back')}
          </button>
          <button
            type="button"
            className="first-use-continue"
            onClick={onContinue}
            disabled={!purpose}
          >
            {uiText('settings:firstUsePurposeContinue')}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </footer>
      </div>
    </section>
  );
}

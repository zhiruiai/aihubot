import { ScanLine } from 'lucide-react';
import { uiText } from '../i18n';

export function LunarReviewNote({ review, video }: { review: unknown; video: boolean }) {
  if (!review || typeof review !== 'object') return null;
  const { version, subject, outcome, sampledFrames, source } = review as Record<string, unknown>;
  if (
    version !== 1 ||
    subject !== 'lunar-phases' ||
    (outcome !== 'repaired' && outcome !== 'passed')
  )
    return null;
  const hasFrameCount =
    video &&
    typeof sampledFrames === 'number' &&
    Number.isSafeInteger(sampledFrames) &&
    sampledFrames > 0;
  return (
    <div className="chat-media-review">
      <ScanLine size={14} aria-hidden="true" />
      <span>
        {uiText(
          outcome === 'repaired' ? 'workspace:lunarReviewRepaired' : 'workspace:lunarReviewPassed',
        )}
      </span>
      {source === 'phase-simulation' && (
        <span>
          {uiText(
            video ? 'workspace:lunarScientificAnimation' : 'workspace:lunarScientificDiagram',
          )}
        </span>
      )}
      {hasFrameCount && (
        <span>{uiText('workspace:lunarReviewFrames', { count: sampledFrames })}</span>
      )}
    </div>
  );
}

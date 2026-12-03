import { isFoundationSkill } from '../foundationSkills';
import { uiText } from '../i18n';
import './StarterCapabilitySummary.css';

type SkillPreview = { id: string; name: string; description?: string; instructions?: string };

export function StarterCapabilitySummary({
  skills,
  detailed = false,
}: {
  skills: SkillPreview[];
  detailed?: boolean;
}) {
  const roles = skills.filter(({ id }) => !isFoundationSkill(id));
  const foundation = skills.filter(({ id }) => isFoundationSkill(id));
  if (!skills.length) return null;
  return (
    <div className="starter-capabilities">
      {!!roles.length && (
        <div>
          <strong>{uiText('workspace:roleSkills')}</strong>
          <SkillNames skills={roles} detailed={detailed} label={uiText('workspace:roleSkills')} />
        </div>
      )}
      {!!foundation.length && (
        <details>
          <summary>
            {uiText('workspace:foundationSkillCount', { count: foundation.length })}
          </summary>
          <SkillNames
            skills={foundation}
            detailed={detailed}
            label={uiText('workspace:foundationSkills')}
          />
        </details>
      )}
    </div>
  );
}

function SkillNames({
  skills,
  detailed,
  label,
}: {
  skills: SkillPreview[];
  detailed: boolean;
  label: string;
}) {
  return (
    <ul aria-label={label} data-detailed={detailed}>
      {skills.map(({ id, name, description, instructions }) => (
        <li key={id}>
          {detailed && instructions ? (
            <details className="template-detail">
              <summary>{name}</summary>
              <p>{description}</p>
              <pre>{instructions}</pre>
            </details>
          ) : (
            name
          )}
        </li>
      ))}
    </ul>
  );
}

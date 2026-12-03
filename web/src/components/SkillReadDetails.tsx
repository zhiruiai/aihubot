import { uiText } from '../i18n';

interface ReadPackage {
  name: string;
  version: number;
  files: string[];
}

function isPackage(value: unknown): value is ReadPackage {
  return (
    !!value &&
    typeof value === 'object' &&
    'name' in value &&
    typeof value.name === 'string' &&
    'version' in value &&
    typeof value.version === 'number' &&
    'files' in value &&
    Array.isArray(value.files) &&
    value.files.every((path) => typeof path === 'string')
  );
}

export function SkillReadDetails({ receipt }: { receipt: unknown }) {
  if (
    !receipt ||
    typeof receipt !== 'object' ||
    !('packages' in receipt) ||
    !Array.isArray(receipt.packages)
  )
    return null;
  const packages = receipt.packages.filter(isPackage);
  if (!packages.length) return null;
  return (
    <details className="skill-read-details">
      <summary>{uiText('workspace:skillReadHeading', { count: packages.length })}</summary>
      <ul>
        {packages.map(({ name, version, files }, index) => (
          <li key={index}>
            <strong>{name}</strong> · v{version}
            {files.map((file) => (
              <code key={file}>{file}</code>
            ))}
          </li>
        ))}
      </ul>
      {'truncated' in receipt && receipt.truncated === true && (
        <small>{uiText('workspace:skillReadTruncated')}</small>
      )}
    </details>
  );
}

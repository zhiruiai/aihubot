/** Syntactic public-domain check for user-facing links. Never use this to authorize server requests. */
export function publicWebUrl(value: unknown): URL | undefined {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !/^https?:\/\//i.test(value) ||
    /[\s\p{Cc}\\]/u.test(value)
  )
    return;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  const host = url.hostname.replace(/\.$/, '');
  const labels = host.split('.');
  if (
    url.username ||
    url.password ||
    host.length > 253 ||
    labels.length < 2 ||
    !/^(?:[a-z]+|xn--[a-z0-9-]+)$/.test(labels.at(-1) || '') ||
    labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    labels.some((label) => label === 'localhost' || label === 'localdomain') ||
    /\.(?:local|internal|test|invalid|onion|lan|home|arpa|intranet|corp|example|alt)$/.test(host) ||
    url.href.length > 2048
  )
    return;
  return url;
}

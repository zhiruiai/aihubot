import type { FixedWorkspaceApi } from './fixedWorkspaceApi';
import { readSkillPackage } from './skillPackageImport';

export type GitHubSkillSource = { repository: string; directory: string; revision?: string };

export function isGitHubSkillSource(value: unknown): value is GitHubSkillSource {
  if (!value || typeof value !== 'object') return false;
  const source = value as Partial<GitHubSkillSource>;
  return (
    typeof source.repository === 'string' &&
    typeof source.directory === 'string' &&
    (source.revision === undefined || typeof source.revision === 'string')
  );
}

type Download = {
  root: string;
  source: string;
  license: string;
  files: { path: string; base64: string; size: number }[];
};

export async function reviewGitHubSkill(request: FixedWorkspaceApi, source: GitHubSkillSource) {
  const pkg = await request<Download>('/skills/github-review', 'POST', source);
  const draft = await readSkillPackage(
    pkg.files.map((file) => ({
      webkitRelativePath: `${pkg.root}/${file.path}`,
      size: file.size,
      async arrayBuffer() {
        return Uint8Array.from(atob(file.base64), (byte) => byte.charCodeAt(0)).buffer;
      },
    })),
    'manifest',
  );
  const fields = draft.skillPackage.frontmatter;
  fields.license ||= pkg.license;
  fields.metadata = { ...fields.metadata, 'upstream-source': pkg.source };
  return draft;
}

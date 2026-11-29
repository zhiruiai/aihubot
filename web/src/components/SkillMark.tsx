import {
  AppWindow,
  CodeXml,
  FileText,
  FolderCode,
  Globe2,
  LayoutTemplate,
  Monitor,
  MousePointer2,
  Package,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import type { Skill } from '../../../shared/types';

const catalogue = new Map([
  ['agent-desktop', { icon: MousePointer2, tone: 'desktop' }],
  ['computer-use', { icon: Monitor, tone: 'desktop' }],
  ['browser-use', { icon: AppWindow, tone: 'web' }],
  ['web-research', { icon: Globe2, tone: 'research' }],
  ['source-research', { icon: Globe2, tone: 'research' }],
  ['data-quality-review', { icon: Table2, tone: 'research' }],
  ['spreadsheet-review', { icon: Table2, tone: 'research' }],
  ['frontend-design', { icon: LayoutTemplate, tone: 'web' }],
  ['website-delivery', { icon: FolderCode, tone: 'web' }],
  ['connector-development', { icon: CodeXml, tone: 'desktop' }],
  ['security-review', { icon: ShieldCheck, tone: 'research' }],
]);

export function SkillMark({ skill }: { skill: Skill }) {
  const mark = catalogue.get(skill.skillPackage?.frontmatter.name ?? skill.name);
  const Icon = mark?.icon ?? (skill.skillPackage ? Package : FileText);
  return (
    <span className="skill-mark" data-tone={mark?.tone} aria-hidden="true">
      <Icon size={17} strokeWidth={1.7} />
    </span>
  );
}

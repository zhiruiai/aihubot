import artwork from '../../../mobile/assets/avatars/team-covers.json';
import type { Conversation } from '../../../shared/types';

const covers = new Map(
  Object.entries(artwork).map(([id, { background, elements }]) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${background}"/>${elements.join('')}</svg>`;
    return [id, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)];
  }),
);

export function groupCoverId(conversation?: Pick<Conversation, 'teamBrief' | 'hasOtherPeople'>) {
  const id = conversation?.teamBrief?.starterTemplateId;
  return id && !conversation?.hasOtherPeople && covers.has(id) ? id : undefined;
}

export function TeamCover({ id, size }: { id: string; size: number }) {
  const src = covers.get(id);
  return src ? (
    <img
      className="team-cover"
      data-team-cover={id}
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  ) : null;
}

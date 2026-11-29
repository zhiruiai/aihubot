export function inlineMentionPattern(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?<![\\p{Script=Latin}\\p{N}._%+/@-])@${escaped}(?=$|[\\s，。！？、：；!?;:,()\\[\\]{}])`,
    'gu',
  );
}

export function hasInlineMention(text: string, name: string): boolean {
  return !!name && inlineMentionPattern(name).test(text);
}

import type { Message } from '../../shared/types';
import type { FilePreviewContent } from './filePreview';

export type DeliveryComparisonFile = { name: string; href: string; createdAt: string };

export function priorDeliveryFiles(
  current: Message,
  messages: readonly Message[],
  hrefForId: (id: string) => string,
): DeliveryComparisonFile[] {
  const format = (message: Message) => {
    const name = message.metadata?.name ?? message.content;
    return typeof name === 'string'
      ? /\.(docx|csv|tsv)$/i.exec(name)?.[1].toLowerCase()
      : undefined;
  };
  const kind = format(current);
  if (!kind) return [];
  const candidates = new Map<string, DeliveryComparisonFile>();
  for (const message of messages) {
    const id = message.metadata?.fileId;
    if (
      message.kind !== 'file' ||
      message.id === current.id ||
      typeof id !== 'string' ||
      message.conversationId !== current.conversationId ||
      message.createdAt > current.createdAt ||
      id === current.metadata?.fileId ||
      format(message) !== kind
    )
      continue;
    candidates.set(id, {
      name: String(message.metadata?.name ?? message.content),
      href: hrefForId(id),
      createdAt: message.createdAt,
    });
  }
  return [...candidates.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 20);
}

export async function deliveryText(content: FilePreviewContent, signal: AbortSignal) {
  if (content.kind === 'table') return { text: content.text, limited: false };
  if (content.kind !== 'office' || content.format !== 'docx')
    throw new Error('Unsupported comparison');
  const { readOfficeFilePreview } = await import('./officeFilePreview');
  const preview = await readOfficeFilePreview(content.bytes, 'docx', signal);
  const text = preview.pages
    .flatMap((page) =>
      page.blocks.flatMap((block) => {
        if (block.kind === 'paragraph') return [block.text];
        return block.rows.map((row) =>
          row.cells
            .map((cell) =>
              cell.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replaceAll('\n', '\\n'),
            )
            .join(' | '),
        );
      }),
    )
    .join('\n');
  return { text, limited: preview.limited };
}

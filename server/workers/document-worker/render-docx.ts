import type { Paragraph as WordParagraph, Table as WordTable } from 'docx';

type Block =
  | { type: 'heading' | 'paragraph' | 'bullet'; text: string }
  | { type: 'practice'; text: string; lines: number }
  | { type: 'table'; rows: string[][] };

const invalid = () => new Error('Invalid Word document content.');

function text(value: unknown, limit: number, allowEmpty = false): string {
  if (
    typeof value !== 'string' ||
    value.length > limit ||
    (!allowEmpty && !value.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value)
  )
    throw invalid();
  return value;
}

function block(value: unknown): Block {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const input = value as Record<string, unknown>;
  if (input.type === 'table') {
    if (Object.keys(input).some((key) => !['type', 'rows'].includes(key))) throw invalid();
    const rows = input.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > 40) throw invalid();
    const width = Array.isArray(rows[0]) ? rows[0].length : 0;
    if (!width || width > 8) throw invalid();
    return {
      type: 'table',
      rows: rows.map((row) => {
        if (!Array.isArray(row) || row.length !== width) throw invalid();
        return row.map((cell) => text(cell, 1000, true));
      }),
    };
  }
  if (input.type === 'practice') {
    if (Object.keys(input).some((key) => !['type', 'text', 'lines'].includes(key))) throw invalid();
    const lines = input.lines;
    if (typeof lines !== 'number' || !Number.isInteger(lines) || lines < 1 || lines > 12)
      throw invalid();
    return { type: 'practice', text: text(input.text, 4000), lines };
  }
  if (
    (input.type !== 'heading' && input.type !== 'paragraph' && input.type !== 'bullet') ||
    Object.keys(input).some((key) => !['type', 'text'].includes(key))
  )
    throw invalid();
  return { type: input.type, text: text(input.text, 4000) };
}

export async function renderWord(value: Record<string, unknown>) {
  if (
    Object.keys(value).some(
      (key) => !['version', 'kind', 'title', 'orientation', 'blocks'].includes(key),
    ) ||
    (value.orientation !== undefined &&
      value.orientation !== 'portrait' &&
      value.orientation !== 'landscape') ||
    !Array.isArray(value.blocks) ||
    !value.blocks.length ||
    value.blocks.length > 160 ||
    Buffer.byteLength(JSON.stringify(value)) > 512 * 1024
  )
    throw invalid();
  const title = text(value.title, 180);
  const blocks = value.blocks.map(block);
  if (blocks[0].type === 'heading' && blocks[0].text.trim() === title.trim()) blocks.shift();
  const {
    BorderStyle,
    Document,
    HeadingLevel,
    PageOrientation,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');
  const landscape = value.orientation === 'landscape';
  const page = { width: 12240, height: 15840, margin: 1224 };
  const bodyWidth = (landscape ? page.height : page.width) - page.margin * 2;
  const lineBorder = { style: BorderStyle.SINGLE, size: 4, color: '909AA6', space: 1 };
  const tableBorder = { style: BorderStyle.SINGLE, size: 4, color: 'C6CCD3' };
  const runs = (value: string, bold = false) =>
    value
      .split(/\r?\n/)
      .map((line, index) => new TextRun({ text: line, bold, break: index ? 1 : undefined }));
  const children: Array<WordParagraph | WordTable> = [
    new Paragraph({ heading: HeadingLevel.TITLE, keepNext: true, children: runs(title) }),
  ];
  for (const item of blocks) {
    if (item.type === 'table') {
      const cellWidth = Math.floor(bodyWidth / item.rows[0].length);
      children.push(
        new Table({
          width: { size: bodyWidth, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: item.rows[0].map(() => cellWidth),
          borders: {
            top: tableBorder,
            bottom: tableBorder,
            left: tableBorder,
            right: tableBorder,
            insideHorizontal: tableBorder,
            insideVertical: tableBorder,
          },
          margins: { top: 110, right: 140, bottom: 110, left: 140 },
          rows: item.rows.map(
            (row, index) =>
              new TableRow({
                tableHeader: index === 0,
                cantSplit: true,
                children: row.map(
                  (cell) =>
                    new TableCell({
                      width: { size: cellWidth, type: WidthType.DXA },
                      children: [
                        new Paragraph({ spacing: { after: 0 }, children: runs(cell, index === 0) }),
                      ],
                    }),
                ),
              }),
          ),
        }),
      );
      continue;
    }
    children.push(
      new Paragraph({
        heading: item.type === 'heading' ? HeadingLevel.HEADING_1 : undefined,
        bullet: item.type === 'bullet' ? { level: 0 } : undefined,
        keepNext: item.type === 'heading' || item.type === 'practice',
        children: runs(item.text),
      }),
    );
    if (item.type === 'practice') {
      for (let index = 0; index < item.lines; index += 1) {
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 180, line: 480 },
            border: { bottom: lineBorder, between: lineBorder },
            children: [new TextRun('\u00a0')],
          }),
        );
      }
    }
  }
  const font = { ascii: 'Aptos', hAnsi: 'Aptos', eastAsia: 'Microsoft YaHei' };
  const document = new Document({
    title,
    styles: {
      default: {
        document: {
          run: { font, size: 23, color: '17212B' },
          paragraph: { spacing: { after: 140, line: 345 } },
        },
        title: {
          run: { font, size: 44, bold: true, color: '111111' },
          paragraph: { spacing: { after: 330 } },
        },
        heading1: {
          run: { font, size: 30, bold: true, color: '17212B' },
          paragraph: { spacing: { before: 260, after: 120 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: page.width,
              height: page.height,
              orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: {
              top: page.margin,
              right: page.margin,
              bottom: page.margin,
              left: page.margin,
            },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(document);
}

import assert from 'node:assert/strict';
import { text } from 'node:stream/consumers';
import { DOMParser } from '@xmldom/xmldom';
import yauzl from 'yauzl';

const names = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'];
const parts = new Map();
const archive = await yauzl.openPromise(process.argv[2], { lazyEntries: true });
for await (const entry of archive.eachEntry()) {
  if (!names.includes(entry.fileName)) continue;
  assert.ok(!parts.has(entry.fileName));
  parts.set(entry.fileName, await text(await archive.openReadStreamPromise(entry)));
}
assert.equal(parts.size, names.length);

const fail = (error) => assert.fail(String(error));
const parse = (name) =>
  new DOMParser({ errorHandler: { warning: fail, error: fail, fatalError: fail } }).parseFromString(
    parts.get(name),
    'application/xml',
  );
const types = Array.from(parse(names[0]).getElementsByTagName('Override'));
assert.ok(
  types.some(
    (entry) =>
      entry.getAttribute('PartName') === '/word/document.xml' &&
      entry.getAttribute('ContentType') ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  ),
);
const relationships = Array.from(parse(names[1]).getElementsByTagName('Relationship'));
assert.ok(
  relationships.some(
    (item) =>
      item.getAttribute('Type').endsWith('/officeDocument') &&
      item.getAttribute('Target') === 'word/document.xml',
  ),
);

const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const document = parse(names[2]);
const elements = (root, name) => Array.from(root.getElementsByTagNameNS(namespace, name));
const body = elements(document, 'body')[0];
assert.equal(elements(body, 'pgSz')[0].getAttributeNS(namespace, 'orient'), 'landscape');
const bordered = elements(body, 'p').filter((element) => elements(element, 'pBdr').length);
assert.equal(bordered.length, 3);
assert.ok(
  bordered.every(
    (paragraph) => elements(paragraph, 'bottom').length === 1 && !paragraph.textContent.trim(),
  ),
);
const tables = elements(body, 'tbl');
assert.equal(tables.length, 1);
assert.deepEqual(
  elements(tables[0], 'tr').map((row) =>
    elements(row, 'tc').map((cell) => cell.textContent.trim()),
  ),
  [
    ['分子', '分母'],
    ['2', '4'],
  ],
);

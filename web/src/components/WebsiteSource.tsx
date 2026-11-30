import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { Check, Copy, FileCode2, FileImage, FileText, Search, WrapText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { currentLanguage, uiText } from '../i18n';
import type { WebsiteProjectFile } from '../websiteProjects';
import { IconButton } from './UI';
import './WebsiteSource.css';

const languages = {
  'text/html': { label: 'HTML', extension: html },
  'text/css': { label: 'CSS', extension: css },
  'text/javascript': { label: 'JavaScript', extension: javascript },
  'application/json': { label: 'JSON', extension: json },
  'image/svg+xml': { label: 'SVG', extension: html },
} as const;

const highlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.atom, tags.bool, tags.null], class: 'website-token-keyword' },
    { tag: [tags.tagName, tags.typeName, tags.className], class: 'website-token-tag' },
    { tag: [tags.string, tags.regexp, tags.special(tags.string)], class: 'website-token-string' },
    { tag: [tags.number, tags.unit], class: 'website-token-number' },
    {
      tag: [tags.attributeName, tags.propertyName, tags.function(tags.variableName)],
      class: 'website-token-property',
    },
    { tag: [tags.comment, tags.meta], class: 'website-token-comment' },
  ]),
);

const sourceLanguage = (mime: string) =>
  Object.hasOwn(languages, mime) ? languages[mime as keyof typeof languages] : undefined;

function readSource(file: WebsiteProjectFile) {
  if (!sourceLanguage(file.mime) && !file.mime.startsWith('text/')) return;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file.bytes);
  } catch {
    return;
  }
}

function SourceEditor({ file, content }: { file: WebsiteProjectFile; content: string }) {
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const [lineWrapping] = useState(() => new Compartment());
  const [initialWrap] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  const [wrap, setWrap] = useState(initialWrap);
  const [copyState, setCopyState] = useState<'copied' | 'failed'>();
  const language = sourceLanguage(file.mime);
  const locale = currentLanguage();
  useEffect(() => {
    const editor = new EditorView({
      parent: root.current!,
      state: EditorState.create({
        doc: content,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.contentAttributes.of({
            tabindex: '0',
            'aria-label': file.path,
            'aria-readonly': 'true',
          }),
          EditorState.tabSize.of(2),
          EditorState.phrases.of({
            Find: uiText('workspace:websiteFindPlaceholder'),
            next: uiText('workspace:websiteFindNext'),
            previous: uiText('workspace:websiteFindPrevious'),
            all: uiText('workspace:websiteFindAll'),
            'match case': uiText('workspace:websiteFindCase'),
            regexp: uiText('workspace:websiteFindRegexp'),
            'by word': uiText('workspace:websiteFindWord'),
            close: uiText('workspace:websiteFindClose'),
          }),
          lineNumbers(),
          drawSelection(),
          bracketMatching(),
          keymap.of(searchKeymap),
          search({ top: true }),
          highlighting,
          language?.extension() ?? [],
          lineWrapping.of(initialWrap ? EditorView.lineWrapping : []),
        ],
      }),
    });
    view.current = editor;
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, [content, file.path, language, locale, initialWrap, lineWrapping]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  const wrapLabel = uiText('workspace:websiteSourceWrap');
  return (
    <>
      <div className="website-project-source-toolbar">
        <span className="website-project-path" title={file.path}>
          {file.path}
        </span>
        {language && <span className="website-project-language">{language.label}</span>}
        <div className="website-project-source-actions">
          <IconButton
            label={uiText('workspace:websiteSourceSearch')}
            onClick={() => {
              if (view.current) openSearchPanel(view.current);
            }}
          >
            <Search size={16} aria-hidden="true" />
          </IconButton>
          <button
            type="button"
            className="icon-button"
            title={wrapLabel}
            aria-label={wrapLabel}
            aria-pressed={wrap}
            onClick={() => {
              view.current?.dispatch({
                effects: lineWrapping.reconfigure(wrap ? [] : EditorView.lineWrapping),
              });
              setWrap(!wrap);
            }}
          >
            <WrapText size={17} aria-hidden="true" />
          </button>
          <IconButton label={uiText('workspace:websiteSourceCopy')} onClick={() => void copy()}>
            {copyState === 'copied' ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </div>
      <span className="website-project-copy-status" role="status">
        {copyState &&
          uiText(
            copyState === 'copied'
              ? 'workspace:websiteSourceCopied'
              : 'workspace:websiteSourceCopyFailed',
          )}
      </span>
      <div className="website-project-editor" ref={root} />
    </>
  );
}

export default function WebsiteSource({
  files,
  selected,
  onSelect,
}: {
  files: WebsiteProjectFile[];
  selected: string;
  onSelect: (path: string) => void;
}) {
  const file = files.find(({ path }) => path === selected) ?? files[0];
  const content = useMemo(() => file && readSource(file), [file]);
  if (!file) return <p className="website-project-status">{uiText('workspace:websiteNoFiles')}</p>;
  return (
    <div className="website-project-source">
      <nav
        className="website-project-file-list"
        aria-label={uiText('workspace:websiteProjectFiles')}
      >
        <ul>
          {files.map(({ path, mime }) => {
            const Icon = mime.startsWith('image/')
              ? FileImage
              : sourceLanguage(mime)
                ? FileCode2
                : FileText;
            return (
              <li key={path}>
                <button
                  type="button"
                  title={path}
                  aria-current={file.path === path ? 'true' : undefined}
                  onClick={() => onSelect(path)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{path}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="website-project-file" key={file.path}>
        {content === undefined ? (
          <>
            <div className="website-project-source-toolbar">
              <span className="website-project-path" title={file.path}>
                {file.path}
              </span>
            </div>
            <p className="website-project-status">{uiText('workspace:websiteBinaryFile')}</p>
          </>
        ) : (
          <SourceEditor file={file} content={content} />
        )}
      </div>
    </div>
  );
}

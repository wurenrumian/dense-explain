import { childrenToText } from './helpers.js';

export function Implementation({ language = 'text', title = '实现代码', children }) {
  return (
    <div className="semantic-implementation" data-language={language}>
      {title && (
        <div className="semantic-code-head impl-header">
          <span className="semantic-code-title">{title}</span>
          {language && <span className="lang-badge">{language}</span>}
        </div>
      )}
      <pre className="code-block">
        <code>{typeof children === 'string' ? children.trim() : children}</code>
      </pre>
    </div>
  );
}
Implementation.displayName = 'Implementation';

/**
 * Generic code block for any carrier. `Implementation` is bound to a section's
 * implementation block; `CodeBlock` is meant for shell commands, config,
 * output, prompts and pseudocode that live anywhere in a document.
 * Pass the code as a string through `code` (or as children) so MDX parsing and
 * the validator never confuse code with markup.
 */
export function CodeBlock({
  code,
  language = 'text',
  title,
  caption,
  lineNumbers = false,
  wrap = false,
  children
}) {
  const raw = typeof code === 'string' ? code : childrenToText(children);
  const text = typeof raw === 'string' ? raw.replace(/^\n+|\s+$/g, '') : '';
  if (!text) return null;
  const showLanguage = Boolean(language) && language !== 'text';
  const showHead = Boolean(title) || showLanguage;
  return (
    <figure className="semantic-code" data-language={language}>
      {showHead && (
        <div className="semantic-code-head">
          {title && <span className="semantic-code-title">{title}</span>}
          {showLanguage && <span className="lang-badge">{language}</span>}
        </div>
      )}
      <pre
        className={`code-block${lineNumbers ? ' code-block-numbered' : ''}${wrap ? ' code-block-wrap' : ''}`}
      >
        {lineNumbers ? (
          <code>
            {text.split('\n').map((line, index) => (
              <span className="code-line" key={index}>
                {line}
              </span>
            ))}
          </code>
        ) : (
          <code>{text}</code>
        )}
      </pre>
      {caption && <figcaption className="semantic-code-caption">{caption}</figcaption>}
    </figure>
  );
}
CodeBlock.displayName = 'CodeBlock';

export function CodeDiff({
  title = '代码对比',
  language = 'text',
  before,
  after,
  beforeLabel = '修改前',
  afterLabel = '修改后',
  caption
}) {
  const beforeText = typeof before === 'string' ? before.replace(/^\n+|\s+$/g, '') : '';
  const afterText = typeof after === 'string' ? after.replace(/^\n+|\s+$/g, '') : '';
  if (!beforeText && !afterText) return null;
  const showLanguage = Boolean(language) && language !== 'text';
  return (
    <figure className="semantic-code-diff" data-language={language}>
      <div className="semantic-code-head">
        {title && <span className="semantic-code-title">{title}</span>}
        {showLanguage && <span className="lang-badge">{language}</span>}
      </div>
      <div className="code-diff-panes">
        <div className="code-diff-pane pane-before">
          <div className="code-diff-label">{beforeLabel}</div>
          <pre className="code-block">
            <code>{beforeText}</code>
          </pre>
        </div>
        <div className="code-diff-pane pane-after">
          <div className="code-diff-label">{afterLabel}</div>
          <pre className="code-block">
            <code>{afterText}</code>
          </pre>
        </div>
      </div>
      {caption && <figcaption className="semantic-code-caption">{caption}</figcaption>}
    </figure>
  );
}
CodeDiff.displayName = 'CodeDiff';

// Code extensions ------------------------------------------------------------

/** One code block per variant (language or before/after), toggled like Tabs. */
export function CodeTabs({ items = [], title, caption, lineNumbers = false }) {
  const tabs = Array.isArray(items) ? items.filter(Boolean) : [];
  if (tabs.length === 0) return null;
  return (
    <figure className="semantic-code-tabs">
      {title && <figcaption className="code-tabs-caption">{title}</figcaption>}
      <div className="code-tabs">
        {tabs.map((tab, index) => {
          const text = typeof tab.code === 'string' ? tab.code.replace(/^\n+|\s+$/g, '') : '';
          const showLang = Boolean(tab.language) && tab.language !== 'text';
          return (
            <details key={index} open={index === 0}>
              <summary>
                <span className="code-tab-label">
                  {tab.label || tab.language || `代码 ${index + 1}`}
                </span>
                {showLang && <span className="lang-badge">{tab.language}</span>}
              </summary>
              <pre className={`code-block${lineNumbers ? ' code-block-numbered' : ''}`}>
                {lineNumbers ? (
                  <code>
                    {text.split('\n').map((line, lineIndex) => (
                      <span className="code-line" key={lineIndex}>
                        {line}
                      </span>
                    ))}
                  </code>
                ) : (
                  <code>{text}</code>
                )}
              </pre>
            </details>
          );
        })}
      </div>
      {caption && <p className="code-tabs-note">{caption}</p>}
    </figure>
  );
}
CodeTabs.displayName = 'CodeTabs';

/** A numbered listing whose specific lines are called out underneath. */
export function AnnotatedCode({ code, language = 'text', title, caption, notes = [] }) {
  const raw = typeof code === 'string' ? code : childrenToText(code);
  const text = typeof raw === 'string' ? raw.replace(/^\n+|\s+$/g, '') : '';
  if (!text) return null;
  const annotated = new Map();
  (Array.isArray(notes) ? notes : []).forEach(note => {
    if (note && Number.isInteger(note.line)) {
      const list = annotated.get(note.line) || [];
      list.push(note);
      annotated.set(note.line, list);
    }
  });
  const showLang = Boolean(language) && language !== 'text';
  return (
    <figure className="semantic-annotated-code" data-language={language}>
      {(title || showLang) && (
        <div className="semantic-code-head">
          {title && <span className="semantic-code-title">{title}</span>}
          {showLang && <span className="lang-badge">{language}</span>}
        </div>
      )}
      <pre className="code-block code-block-numbered annotated-code">
        <code>
          {text.split('\n').map((line, index) => (
            <span
              className={`code-line${annotated.has(index + 1) ? ' is-annotated' : ''}`}
              key={index}
            >
              {line}
            </span>
          ))}
        </code>
      </pre>
      {annotated.size > 0 && (
        <ol className="annotated-code-notes">
          {[...annotated.entries()]
            .sort((a, b) => a[0] - b[0])
            .flatMap(([line, list]) =>
              list.map((note, noteIndex) => (
                <li className="annotated-code-note" key={`${line}-${noteIndex}`}>
                  <span className="note-line">L{line}</span>
                  <span className="note-text">{note.text}</span>
                </li>
              ))
            )}
        </ol>
      )}
      {caption && <figcaption className="semantic-code-caption">{caption}</figcaption>}
    </figure>
  );
}
AnnotatedCode.displayName = 'AnnotatedCode';

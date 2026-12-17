import React from 'react';
import { childrenToText, widgetClass, widgetStyle } from './helpers.js';

// Content Layer Components
export function Overview({ children }) {
  return <div className="semantic-overview">{children}</div>;
}
Overview.displayName = 'Overview';

export function Definition({ children }) {
  return <div className="semantic-definition">{children}</div>;
}
Definition.displayName = 'Definition';

export function Mechanism({ children }) {
  return <div className="semantic-mechanism">{children}</div>;
}
Mechanism.displayName = 'Mechanism';

export function Boundary({ title = '边界与约束', children }) {
  return (
    <div className="semantic-boundary">
      <div className="semantic-tag">⚠ {title}</div>
      <div className="boundary-body">{children}</div>
    </div>
  );
}
Boundary.displayName = 'Boundary';

export function Example({ title = '典型示例', children }) {
  return (
    <div className="semantic-example">
      <div className="semantic-tag">✦ {title}</div>
      <div className="example-body">{children}</div>
    </div>
  );
}
Example.displayName = 'Example';

export function Counterexample({ title = '反例与误区', children }) {
  return (
    <div className="semantic-counterexample">
      <div className="semantic-tag">✕ {title}</div>
      <div className="counter-body">{children}</div>
    </div>
  );
}
Counterexample.displayName = 'Counterexample';

export function Prerequisite({ children }) {
  return <div className="semantic-prerequisite">{children}</div>;
}
Prerequisite.displayName = 'Prerequisite';

export function Input({ children }) {
  return <div className="semantic-input">{children}</div>;
}
Input.displayName = 'Input';

export function Output({ children }) {
  return <div className="semantic-output">{children}</div>;
}
Output.displayName = 'Output';

export function Glossary({ term, children }) {
  return (
    <div className="semantic-glossary-item">
      <span className="term">{term}</span>: <span className="def">{children}</span>
    </div>
  );
}
Glossary.displayName = 'Glossary';

export function Callout({ type = 'info', title, children }) {
  const tone = ['info', 'success', 'warn', 'danger'].includes(type) ? type : 'info';
  return (
    <aside
      className={`semantic-callout callout-${tone}${title ? ' has-callout-title' : ''}`}
      data-tone={tone}
    >
      {title && <div className="callout-title">{title}</div>}
      <div className="callout-content">{children}</div>
    </aside>
  );
}
Callout.displayName = 'Callout';

export function Details({ summary = '详细展开', children }) {
  return (
    <details className="semantic-details">
      <summary>{summary}</summary>
      <div className="details-body">{children}</div>
    </details>
  );
}
Details.displayName = 'Details';

export function LearningObjectives({ items = [], children }) {
  const goals = Array.isArray(items) ? items.filter(Boolean) : [];
  return (
    <section className="semantic-learning-objectives">
      <div className="semantic-tag">◎ 学习目标</div>
      {goals.length > 0 ? (
        <ul>
          {goals.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ) : (
        children
      )}
    </section>
  );
}
LearningObjectives.displayName = 'LearningObjectives';

export function KeyQuestion({ children }) {
  return (
    <aside className="semantic-key-question">
      <span className="semantic-tag">? 引导问题</span>
      <strong>{children}</strong>
    </aside>
  );
}
KeyQuestion.displayName = 'KeyQuestion';

export function Evidence({ command, observes, children }) {
  return (
    <div className="semantic-evidence">
      <div className="semantic-tag">⌕ 可验证证据</div>
      {command && <code className="evidence-command">{command}</code>}
      {(observes || children) && <div className="evidence-observes">{observes || children}</div>}
    </div>
  );
}
Evidence.displayName = 'Evidence';

export function Invariant({ title = '不变量', children }) {
  return (
    <div className="semantic-invariant">
      <div className="semantic-tag">◆ {title}</div>
      <div>{children}</div>
    </div>
  );
}
Invariant.displayName = 'Invariant';

export function FailureMode({ symptom, cause, evidence, remedy, children }) {
  const rows = [
    ['现象', symptom],
    ['原因', cause],
    ['证据', evidence],
    ['建议', remedy]
  ].filter(([, value]) => value);
  return (
    <div className="semantic-failure-mode">
      <div className="semantic-tag">⚠ 故障模式</div>
      {rows.length > 0 && (
        <dl>
          {rows.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {children && <div className="failure-details">{children}</div>}
    </div>
  );
}
FailureMode.displayName = 'FailureMode';

// Learning, provenance and data components --------------------------------

/**
 * A complete derivation, not just its result. `Example` shows an outcome and
 * `Flow` shows stages; a worked example shows *why* each step follows from the
 * last, so it teaches the reasoning rather than reporting the answer.
 */
export function WorkedExample({ title = '推演过程', problem, children }) {
  return (
    <section className="semantic-worked-example">
      <div className="framework-model-head">
        <span className="semantic-tag">✎ {title}</span>
        <code>WORKED EXAMPLE</code>
      </div>
      {problem && <div className="worked-problem">{problem}</div>}
      <ol className="worked-steps">{children}</ol>
    </section>
  );
}
WorkedExample.displayName = 'WorkedExample';

/** One step of a WorkedExample. `reason` records the justification. */
export function Step({ number, title, reason, children }) {
  return (
    <li className="worked-step">
      <div className={`worked-step-marker${number ? '' : ' is-auto'}`}>{number}</div>
      <div className="worked-step-body">
        {title && <strong className="worked-step-title">{title}</strong>}
        {children && <div className="worked-step-content">{children}</div>}
        {reason && (
          <div className="worked-step-reason">
            <span>为什么</span>
            {reason}
          </div>
        )}
      </div>
    </li>
  );
}
Step.displayName = 'Step';

export function Quiz({ question, answer, children, tone = 'info' }) {
  const [shown, setShown] = React.useState(false);
  const safeTone = ['info', 'success', 'warn', 'danger'].includes(tone) ? tone : 'info';
  const hasAnswer = answer !== undefined && answer !== null && answer !== '';
  return (
    <aside className={`semantic-quiz quiz-${safeTone}`} data-tone={safeTone}>
      <div className="semantic-tag">? 自测</div>
      {question && <p className="quiz-question">{question}</p>}
      {hasAnswer ? (
        <>
          <button
            type="button"
            className="quiz-toggle"
            aria-expanded={shown}
            onClick={() => setShown(value => !value)}
          >
            {shown ? '隐藏答案' : '显示答案'}
          </button>
          {shown && (
            <div className="quiz-answer">
              <strong>{answer}</strong>
              {children && <div className="quiz-explanation">{children}</div>}
            </div>
          )}
        </>
      ) : (
        children
      )}
    </aside>
  );
}
Quiz.displayName = 'Quiz';

const SOURCE_KIND_LABELS = {
  spec: '规范',
  rfc: 'RFC',
  implementation: '实现',
  experiment: '实测',
  experience: '经验',
  reference: '来源'
};

/**
 * Inline provenance for a single claim. `References` lists a bibliography;
 * `Source` marks *this* statement's origin and its kind of authority, which is
 * what separates a language spec from an ABI convention or an observation.
 */
export function Source({ kind = 'reference', label, href, children }) {
  const safeKind = SOURCE_KIND_LABELS[kind] ? kind : 'reference';
  const text = children || label || href;
  if (!text) return null;
  return (
    <span className={`semantic-source source-${safeKind}`} data-kind={safeKind}>
      <span className="source-kind">{SOURCE_KIND_LABELS[safeKind]}</span>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer">
          {text}
        </a>
      ) : (
        <span>{text}</span>
      )}
    </span>
  );
}
Source.displayName = 'Source';

const CONFIDENCE_LABELS = { high: '高置信', medium: '中等置信', low: '低置信' };

/** Wraps a claim with how strongly it is established, and on what basis. */
export function Confidence({ level = 'medium', basis, children }) {
  const safeLevel = CONFIDENCE_LABELS[level] ? level : 'medium';
  return (
    <div className={`semantic-confidence confidence-${safeLevel}`} data-level={safeLevel}>
      <span className="confidence-badge">{CONFIDENCE_LABELS[safeLevel]}</span>
      <div className="confidence-body">
        {children}
        {basis && <div className="confidence-basis">依据：{basis}</div>}
      </div>
    </div>
  );
}
Confidence.displayName = 'Confidence';

/** Compressed, scannable list of the points a section should leave behind. */
export function KeyTakeaways({ title = '关键要点', items = [], children }) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  return (
    <section className="semantic-key-takeaways">
      <div className="semantic-tag">✓ {title}</div>
      {list.length > 0 ? (
        <ul>
          {list.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ) : (
        children
      )}
    </section>
  );
}
KeyTakeaways.displayName = 'KeyTakeaways';

/**
 * Inline term with a hover/focus definition, so dense prose does not need to
 * break into a block-level `Glossary` for every word. Keyboard reachable.
 */
export function Term({ name, definition, children }) {
  const term = name || childrenToText(children);
  const description = definition || (name ? childrenToText(children) : '');
  if (!term) return null;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focus reveals the definition tooltip for keyboard users
    <span className="semantic-term" tabIndex={0} data-term={term}>
      {term}
      {description && (
        <span className="term-popover" role="tooltip">
          {description}
        </span>
      )}
    </span>
  );
}
Term.displayName = 'Term';

export function Insight({
  title = '关键判断',
  tone = 'info',
  children,
  width = 'auto',
  height = 'auto',
  x = 0,
  y = 0,
  position = 'flow'
}) {
  const safeTone = ['info', 'success', 'warn', 'danger'].includes(tone) ? tone : 'info';
  return (
    <aside
      className={`semantic-insight insight-${safeTone} ${widgetClass(position)}`}
      data-tone={safeTone}
      style={widgetStyle({ width, height, x, y, position })}
    >
      <div className="insight-kicker">{title}</div>
      <div className="insight-body">{children}</div>
    </aside>
  );
}
Insight.displayName = 'Insight';

// Argument, evidence and reference extensions --------------------------------

/** An attributed quotation: the body plus an optional author/source citation. */
export function Quote({ author, source, href, children }) {
  const citation = source && href ? <a href={href}>{source}</a> : source;
  return (
    <blockquote className="semantic-quote">
      <div className="quote-body">{children}</div>
      {(author || source) && (
        <footer className="quote-attribution">
          <cite>
            {author}
            {author && source ? ' · ' : ''}
            {citation}
          </cite>
        </footer>
      )}
    </blockquote>
  );
}
Quote.displayName = 'Quote';

const CHECKLIST_MARKS = { pass: '✓', fail: '✕', unknown: '?', todo: '○' };

/** A verification checklist; each item carries a pass/fail/unknown/todo status. */
export function Checklist({ title = '验证清单', items = [], children }) {
  const entries = Array.isArray(items) ? items.filter(Boolean) : [];
  return (
    <section className="semantic-checklist">
      <div className="semantic-tag">☑ {title}</div>
      {entries.length > 0 ? (
        <ul className="checklist-items">
          {entries.map((item, index) => {
            const entry = typeof item === 'string' ? { text: item } : item;
            const status = Object.hasOwn(CHECKLIST_MARKS, entry.status) ? entry.status : 'unknown';
            return (
              <li className="checklist-item" data-status={status} key={index}>
                <span className="checklist-mark" aria-hidden="true">
                  {CHECKLIST_MARKS[status]}
                </span>
                <span className="checklist-text">
                  {entry.text}
                  {entry.note && <small className="checklist-note">{entry.note}</small>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        children
      )}
    </section>
  );
}
Checklist.displayName = 'Checklist';

/** The review date/reviewer stamp for a claim or page. */
export function LastReviewed({ date, by, note }) {
  if (!date && !by && !note) return null;
  return (
    <div className="semantic-last-reviewed">
      <span className="reviewed-label">审阅</span>
      {date && (
        <time className="reviewed-date" dateTime={date}>
          {date}
        </time>
      )}
      {by && <span className="reviewed-by">{by}</span>}
      {note && <span className="reviewed-note">{note}</span>}
    </div>
  );
}
LastReviewed.displayName = 'LastReviewed';

import React from 'react';
import X from 'lucide-react/icons/x';
import { PROJECT_URL } from '../../model/attribution.js';
import { slugify, widgetClass, widgetStyle } from './helpers.js';

const FONT_PRESETS = {
  compact: { scale: 0.95, lineHeight: 1.7 },
  normal: { scale: 1, lineHeight: 1.8 },
  large: { scale: 1.15, lineHeight: 1.85 },
  xlarge: { scale: 1.3, lineHeight: 1.9 }
};

export function Columns({ children }) {
  return <div className="semantic-columns">{children}</div>;
}
Columns.displayName = 'Columns';

const ScrollOutlineContext = React.createContext(null);

function ReadingProgress() {
  const barRef = React.useRef(null);

  React.useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const total = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)) : 0;
      if (barRef.current) barRef.current.style.transform = `scaleX(${ratio})`;
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="reading-progress" aria-hidden="true">
      <span className="reading-progress-bar" ref={barRef} />
    </div>
  );
}

export function ScrollToc({ items = [], activeId = null, title = '目录', onNavigate }) {
  if (items.length < 2) return null;
  return (
    <nav className="scroll-toc" aria-label="目录">
      <div className="scroll-toc-title">{title}</div>
      <ol className="scroll-toc-list">
        {items.map(item => (
          <li key={item.id} className={item.id === activeId ? 'active' : undefined}>
            <a href={`#${item.id}`} onClick={onNavigate}>
              {item.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
ScrollToc.displayName = 'ScrollToc';

export function ScrollDocument({
  spacing = 'comfortable',
  fontSize = 'normal',
  scale,
  lineHeight,
  toc = true,
  progress = true,
  children
}) {
  const safeSpacing = ['compact', 'comfortable', 'airy'].includes(spacing)
    ? spacing
    : 'comfortable';
  const preset = FONT_PRESETS[fontSize] || FONT_PRESETS.normal;
  const [items, setItems] = React.useState([]);
  const [activeId, setActiveId] = React.useState(null);

  // Stable across renders: sections register once on mount and clean up on
  // unmount, so the context value never churns and cannot loop.
  const register = React.useCallback(item => {
    setItems(previous => {
      const existing = previous.find(entry => entry.id === item.id);
      if (existing)
        return existing.title === item.title
          ? previous
          : previous.map(entry => (entry.id === item.id ? item : entry));
      return [...previous, item];
    });
    return () => setItems(previous => previous.filter(entry => entry.id !== item.id));
  }, []);

  React.useEffect(() => {
    if (items.length < 2 || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: '-15% 0px -75% 0px', threshold: 0 }
    );
    items.forEach(item => {
      const node = document.getElementById(item.id);
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, [items]);

  const outline = React.useMemo(() => ({ register }), [register]);
  const style = {
    '--reading-scale': String(scale ?? preset.scale),
    '--reading-line-height': String(lineHeight ?? preset.lineHeight)
  };

  const showToc = toc && items.length >= 2;

  const [tocOpen, setTocOpen] = React.useState(false);
  const tocTriggerRef = React.useRef(null);
  const tocPanelRef = React.useRef(null);
  const closeTimer = React.useRef(0);

  // The outline is a hover panel, not a button you click: parking the pointer on
  // the edge tab (or moving into the panel) keeps it open, leaving lets it fall
  // away. Touch and keyboard still get there through tap, focus and Escape.
  const cancelClose = React.useCallback(() => {
    window.clearTimeout(closeTimer.current);
  }, []);

  const openToc = React.useCallback(() => {
    cancelClose();
    setTocOpen(true);
  }, [cancelClose]);

  const scheduleClose = React.useCallback(() => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setTocOpen(false), 340);
  }, [cancelClose]);

  const closeToc = React.useCallback(() => {
    cancelClose();
    setTocOpen(false);
  }, [cancelClose]);

  React.useEffect(() => cancelClose, [cancelClose]);

  // The panel stays mounted so it can slide both ways; `inert` keeps the hidden
  // outline out of the tab order and the accessibility tree.
  React.useEffect(() => {
    if (tocPanelRef.current) tocPanelRef.current.inert = !tocOpen;
  }, [tocOpen]);

  React.useEffect(() => {
    if (!tocOpen) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        closeToc();
        tocTriggerRef.current?.focus();
      }
    };
    // A tap outside the panel dismisses it on touch screens, where there is no
    // pointerleave to rely on.
    const onPointerDown = event => {
      if (tocPanelRef.current?.contains(event.target)) return;
      if (tocTriggerRef.current?.contains(event.target)) return;
      closeToc();
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [tocOpen, closeToc]);

  return (
    <article
      className={`continuous-document continuous-spacing-${safeSpacing}${showToc ? ' has-toc' : ''}`}
      data-font-size={fontSize}
      style={style}
    >
      {progress && <ReadingProgress />}
      <ScrollOutlineContext.Provider value={outline}>
        {showToc && (
          <>
            <button
              ref={tocTriggerRef}
              type="button"
              className="scroll-toc-trigger"
              aria-expanded={tocOpen}
              aria-controls="scroll-toc-panel"
              aria-label="目录"
              onPointerEnter={openToc}
              onPointerLeave={scheduleClose}
              onFocus={openToc}
              onClick={openToc}
            >
              目录
            </button>
            <div
              id="scroll-toc-panel"
              className={`scroll-toc-panel${tocOpen ? ' is-open' : ''}`}
              ref={tocPanelRef}
              aria-hidden={!tocOpen}
              onPointerEnter={cancelClose}
              onPointerLeave={scheduleClose}
            >
              <button
                type="button"
                className="scroll-toc-close"
                onClick={closeToc}
                aria-label="关闭目录"
              >
                <X size={15} aria-hidden="true" />
              </button>
              <ScrollToc items={items} activeId={activeId} onNavigate={closeToc} />
            </div>
          </>
        )}
        <div className="continuous-content">
          {children}
          <footer className="continuous-credit">
            本页由{' '}
            <a href={PROJECT_URL} target="_blank" rel="noopener noreferrer">
              Dense Explain
            </a>{' '}
            生成
          </footer>
        </div>
      </ScrollOutlineContext.Provider>
    </article>
  );
}
ScrollDocument.displayName = 'ScrollDocument';

export function ScrollHeader({ label = '连续阅读', title, children }) {
  return (
    <header className="continuous-header">
      <p>{label}</p>
      {title && <h1>{title}</h1>}
      <div>{children}</div>
    </header>
  );
}
ScrollHeader.displayName = 'ScrollHeader';

export function ScrollSection({ title, id, wide = false, spacing = 'inherit', children }) {
  const outline = React.useContext(ScrollOutlineContext);
  const anchor = id || (title ? slugify(title) : '');
  const safeSpacing = ['compact', 'comfortable', 'airy'].includes(spacing)
    ? ` continuous-spacing-${spacing}`
    : '';

  React.useEffect(() => {
    if (!outline || !title || !anchor) return undefined;
    return outline.register({ id: anchor, title });
  }, [outline, anchor, title]);

  return (
    <section
      id={anchor || undefined}
      className={`continuous-section${wide ? ' continuous-section-wide' : ''}${safeSpacing}`}
    >
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}
ScrollSection.displayName = 'ScrollSection';

export function ScrollProse({ children }) {
  return <div className="continuous-prose">{children}</div>;
}
ScrollProse.displayName = 'ScrollProse';

export function ScrollPair({ children }) {
  return <section className="continuous-model-pair">{children}</section>;
}
ScrollPair.displayName = 'ScrollPair';

export function ScrollGrid({ columns = 3, children }) {
  const count = [2, 3, 4].includes(Number(columns)) ? Number(columns) : 3;
  return <div className={`continuous-grid continuous-grid-${count}`}>{children}</div>;
}
ScrollGrid.displayName = 'ScrollGrid';

/** Optional layout primitives. They express intent while the template owns the CSS. */
export function Stack({ gap = 'md', children }) {
  return <div className={`semantic-stack gap-${gap}`}>{children}</div>;
}
Stack.displayName = 'Stack';

export function Grid({ columns = 'auto', gap = 'md', children }) {
  return <div className={`semantic-grid grid-${columns} gap-${gap}`}>{children}</div>;
}
Grid.displayName = 'Grid';

export function Split({ ratio = '1fr 1fr', children }) {
  return (
    <div className="semantic-split" style={{ '--split-ratio': ratio }}>
      {children}
    </div>
  );
}
Split.displayName = 'Split';

export function Tabs({ items = [], children }) {
  return (
    <div className="semantic-tabs" data-tab-count={items.length || undefined}>
      {items.length
        ? items.map((item, i) => (
            <details key={i} open={i === 0}>
              <summary>{item.label || item.title}</summary>
              <div>{item.content}</div>
            </details>
          ))
        : children}
    </div>
  );
}
Tabs.displayName = 'Tabs';

export function NoteGrid({
  notes = [],
  children,
  width = 'auto',
  height = 'auto',
  x = 0,
  y = 0,
  position = 'flow'
}) {
  return (
    <div
      className={`semantic-note-grid ${widgetClass(position)}`}
      style={widgetStyle({ width, height, x, y, position })}
    >
      {notes.length > 0
        ? notes.map((note, index) => (
            <div className="semantic-note" key={index}>
              <strong>{note.title || note.label}</strong>
              <span>{note.content || note.text || note.description}</span>
            </div>
          ))
        : children}
    </div>
  );
}
NoteGrid.displayName = 'NoteGrid';

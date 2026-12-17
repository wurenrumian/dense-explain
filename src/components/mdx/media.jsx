import React from 'react';
import { render as renderPele } from 'pele';
import katex from 'katex';
import ZoomIn from 'lucide-react/icons/zoom-in';
import 'katex/dist/katex.min.css';
import {
  registerReferences,
  subscribeReferences,
  getReferenceIndex
} from '../../model/citations.js';
import { registerFigure, subscribeFigures, getFigureNumber } from '../../model/figures.js';
import { useFigureScope } from '../FigureScope.jsx';
import { childrenToText, widgetClass, widgetStyle } from './helpers.js';
import { ImageZoom, ZoomOverlay } from './zoom.jsx';

// Pele renders Mermaid-syntax charts to SVG. It themes itself from the
// `--pele-*` CSS variables (see tokens.css), so a diagram follows the active
// skin and mode with no re-render; only its font is measured at render time.
function diagramFontFamily() {
  if (typeof document === 'undefined') return undefined;
  const styles = getComputedStyle(document.documentElement);
  return styles.getPropertyValue('--font-sans').trim() || undefined;
}

const katexCache = new Map();

function renderTex(tex, displayMode) {
  const key = `${displayMode ? 'D' : 'I'}:${tex}`;
  if (katexCache.has(key)) return katexCache.get(key);
  let html;
  try {
    html = katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      errorColor: 'var(--accent-rose)',
      strict: 'ignore',
      trust: false
    });
  } catch {
    html = `<code class="math-error">${tex.replace(/[<>&]/g, '')}</code>`;
  }
  katexCache.set(key, html);
  return html;
}

/**
 * The drawing inside the full-size reader. A diagram is a vector, so enlarging
 * it has to change its layout size: a CSS `scale()` on the wrapper only
 * stretches the layer the browser already rasterised, which is what makes a
 * chart look like a blurry bitmap while it grows. The SVG therefore carries its
 * own viewBox size (`--diagram-w`, `--diagram-ratio`) and the reader multiplies
 * that width by the current zoom; panning still rides a transform, because a
 * translation never resamples.
 */
function DiagramCanvas({ chart, zoom, onError }) {
  const ref = React.useRef(null);

  React.useLayoutEffect(() => {
    if (!ref.current) return;
    const source = chart.trim();
    if (!source) return;
    try {
      const { svg } = renderPele(source, {
        idPrefix: `pele-zoom-${Math.random().toString(36).slice(2, 10)}`,
        fontFamily: diagramFontFamily(),
        responsive: false
      });
      ref.current.innerHTML = svg;
      const el = ref.current.querySelector('svg');
      const box = el?.viewBox?.baseVal;
      const width = box?.width || Number(el?.getAttribute('width')) || 0;
      const height = box?.height || Number(el?.getAttribute('height')) || 0;
      if (el && width > 0 && height > 0) {
        el.style.setProperty('--diagram-w', `${width}px`);
        el.style.setProperty('--diagram-ratio', String(width / height));
      }
      onError('');
    } catch (err) {
      onError(err.message || '图表语法错误');
    }
  }, [chart, onError]);

  return <div className="mermaid-zoom-canvas" ref={ref} style={{ '--zoom': zoom }} />;
}

/**
 * Enlarged reader for a diagram. It re-renders the chart under a fresh id so
 * the full-size copy never collides with the inline SVG, then hands the result
 * to the shared zoom overlay (wheel zoom, drag to pan, Esc to close).
 */
function MermaidZoom({ chart, title, onClose }) {
  const [error, setError] = React.useState('');

  return (
    <ZoomOverlay title={title || '关系草图'} caption={title} onClose={onClose} vector>
      {scale =>
        error ? (
          <pre className="mermaid-error">{error}</pre>
        ) : (
          <DiagramCanvas chart={chart} zoom={scale} onError={setError} />
        )
      }
    </ZoomOverlay>
  );
}

export function Mermaid({
  chart = '',
  title = '关系草图',
  width = 'auto',
  height = 'auto',
  x = 0,
  y = 0,
  position = 'flow'
}) {
  const ref = React.useRef(null);
  const id = React.useId().replace(/:/g, '');
  const [error, setError] = React.useState('');
  const [zoomed, setZoomed] = React.useState(false);

  React.useEffect(() => {
    if (!ref.current) return;
    const source = chart.trim();
    if (!source) return;
    try {
      const { svg } = renderPele(source, {
        idPrefix: `pele-${id}`,
        fontFamily: diagramFontFamily(),
        responsive: false
      });
      ref.current.innerHTML = svg;
      setError('');
    } catch (err) {
      setError(err.message || '图表语法错误');
    }
  }, [chart, id]);

  const canZoom = Boolean(chart.trim()) && !error;
  const openZoom = () => {
    if (canZoom) setZoomed(true);
  };
  const onKeyDown = event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openZoom();
    }
  };

  return (
    <div
      className={`semantic-mermaid ${widgetClass(position)}`}
      style={widgetStyle({ width, height, x, y, position })}
    >
      <div className="semantic-widget-head">
        <span>{title}</span>
        <div className="mermaid-tools">
          <code>PELE</code>
          <button
            type="button"
            onClick={openZoom}
            disabled={!canZoom}
            aria-label={`放大阅读：${title}`}
          >
            <ZoomIn size={12} />
            放大阅读
          </button>
        </div>
      </div>
      {error ? (
        <pre className="mermaid-error">{error}</pre>
      ) : (
        <div
          className="mermaid-canvas"
          role="button"
          tabIndex={0}
          aria-label={`放大阅读：${title}`}
          onClick={openZoom}
          onKeyDown={onKeyDown}
        >
          <div className="mermaid-canvas-inner" ref={ref} />
        </div>
      )}
      {zoomed && <MermaidZoom chart={chart} title={title} onClose={() => setZoomed(false)} />}
    </div>
  );
}
Mermaid.displayName = 'Mermaid';

export function RelationMap({
  title = '关系速览',
  items = [],
  children,
  width = 'auto',
  height = 'auto',
  x = 0,
  y = 0,
  position = 'flow'
}) {
  return (
    <div
      className={`semantic-relation-map ${widgetClass(position)}`}
      style={widgetStyle({ width, height, x, y, position })}
    >
      <div className="semantic-widget-head">
        <span>{title}</span>
        <code>RELATIONS</code>
      </div>
      {items.length > 0 ? (
        <div className="relation-map-grid">
          {items.map((item, index) => (
            <div className="relation-map-row" key={index}>
              <span className="relation-map-source">{item.from || item.source}</span>
              <span className="relation-map-arrow">{item.type || '→'}</span>
              <span className="relation-map-target">{item.to || item.target}</span>
              {item.note && <small>{item.note}</small>}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
RelationMap.displayName = 'RelationMap';

export function RelationPath({ title = '关系链', steps = [], children }) {
  const safeSteps = Array.isArray(steps) ? steps.filter(Boolean) : [];
  return (
    <div className="semantic-relation-path">
      {title && (
        <div className="semantic-widget-head">
          <span>{title}</span>
          <code>PATH</code>
        </div>
      )}
      {safeSteps.length > 0 ? (
        <div className="relation-path-steps">
          {safeSteps.map((step, index) => (
            <React.Fragment key={index}>
              <div className={`relation-path-node tone-${step.tone || 'info'}`}>
                <span className="relation-path-kicker">{step.level || `0${index + 1}`}</span>
                <strong>{step.node || step.title}</strong>
                {step.note && <small>{step.note}</small>}
              </div>
              {index < safeSteps.length - 1 && (
                <div className="relation-path-edge">
                  <span>{safeSteps[index].relation || '→'}</span>
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
RelationPath.displayName = 'RelationPath';

// Math ----------------------------------------------------------------------

// Named MathInline internally: exporting a function literally called `Math`
// would shadow the global Math object for the whole module and break Math.max
// and friends. It is exported as `Math` so MDX can use <Math>.
function MathInline({ formula, children }) {
  const tex = (formula || childrenToText(children)).trim();
  if (!tex) return null;
  return (
    <span className="semantic-math" dangerouslySetInnerHTML={{ __html: renderTex(tex, false) }} />
  );
}
MathInline.displayName = 'Math';
export { MathInline as Math };

export function MathBlock({ title = '公式', formula, variables = [], children }) {
  const tex = (formula || childrenToText(children)).trim();
  if (!tex) return null;
  return (
    <section className="semantic-model-formula semantic-math-block">
      <div className="framework-model-head">
        <span className="semantic-tag">∑ {title}</span>
        <span className="framework-model-type">公式</span>
      </div>
      <div
        className="math-block-expression"
        dangerouslySetInnerHTML={{ __html: renderTex(tex, true) }}
      />
      {variables.length > 0 && (
        <dl className="model-formula-variables">
          {variables.map((variable, index) => (
            <React.Fragment key={index}>
              <dt
                dangerouslySetInnerHTML={{
                  __html: renderTex(variable.symbol || variable.name || '', false)
                }}
              />
              <dd>{variable.description || variable.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </section>
  );
}
MathBlock.displayName = 'MathBlock';

// Figures -------------------------------------------------------------------

export function Figure({
  id,
  src,
  alt = '',
  caption,
  label,
  inline,
  width = 'auto',
  height = 'auto',
  x = 0,
  y = 0,
  position = 'flow'
}) {
  const scope = useFigureScope();
  // `inline` is a build-time hint consumed by vite's asset plugin; binding it
  // here keeps it out of the DOM and documents that the component accepts it.
  void inline;
  const number = React.useSyncExternalStore(
    subscribeFigures,
    () => getFigureNumber(scope, id),
    () => getFigureNumber(scope, id)
  );
  React.useEffect(() => {
    registerFigure(scope, id);
  }, [scope, id]);
  const [zoomed, setZoomed] = React.useState(false);
  const title = alt || caption || '图片';
  // An explicit `label` wins; otherwise a named figure numbers itself.
  const displayLabel = label || (id && number ? `图 ${number}` : undefined);

  return (
    <figure
      id={id ? `fig-${id}` : undefined}
      className={`semantic-figure ${widgetClass(position)}`}
      style={widgetStyle({ width, height, x, y, position })}
    >
      {src ? (
        <button
          type="button"
          className="figure-zoom-trigger"
          onClick={() => setZoomed(true)}
          aria-label={`放大查看：${title}`}
        >
          <img src={src} alt={alt} loading="lazy" />
          <span className="figure-zoom-hint" aria-hidden="true">
            <ZoomIn size={12} />
            点击放大
          </span>
        </button>
      ) : (
        <div className="figure-placeholder">缺少图片 src</div>
      )}
      {(caption || displayLabel) && (
        <figcaption>
          {displayLabel && <span className="figure-label">{displayLabel}</span>}
          {caption}
        </figcaption>
      )}
      {zoomed && (
        <ImageZoom
          src={src}
          alt={alt}
          caption={caption}
          label={displayLabel}
          onClose={() => setZoomed(false)}
        />
      )}
    </figure>
  );
}
Figure.displayName = 'Figure';
export const Image = Figure;

/**
 * In-text reference to a numbered figure. `<Figure id="arch" />` numbers itself
 * in document order and `<FigureRef id="arch" />` renders "图 N", so inserting a
 * figure never requires renumbering the prose by hand. Links to the figure.
 */
export function FigureRef({ id, children }) {
  const scope = useFigureScope();
  const number = React.useSyncExternalStore(
    subscribeFigures,
    () => getFigureNumber(scope, id),
    () => getFigureNumber(scope, id)
  );
  const text = children ?? (number ? `图 ${number}` : '图 ?');
  return id ? (
    <a className="semantic-figure-ref" href={`#fig-${id}`}>
      {text}
    </a>
  ) : (
    <span className="semantic-figure-ref" data-missing="true">
      {text}
    </span>
  );
}
FigureRef.displayName = 'FigureRef';

// Citations -----------------------------------------------------------------

export function Cite({ id, children }) {
  const index = React.useSyncExternalStore(
    subscribeReferences,
    () => getReferenceIndex(id),
    () => null
  );
  const uid = React.useId().replace(/:/g, '');
  return (
    <sup className="semantic-cite" data-missing={index ? undefined : 'true'}>
      <a href={`#ref-${id}`} id={`cite-${id}-${uid}`}>
        {children ?? (index ? `[${index}]` : '[?]')}
      </a>
    </sup>
  );
}
Cite.displayName = 'Cite';

export function References({ title = '参考文献', items = [], children }) {
  const key = JSON.stringify(items || []);
  React.useEffect(() => {
    registerReferences(items);
    // Registration is keyed on the serialized content, not the array identity,
    // so an equal-but-new `items` array does not re-register on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  return (
    <section className="semantic-references">
      <div className="framework-model-head">
        <span className="semantic-tag">❡ {title}</span>
        <code>REFERENCES</code>
      </div>
      {list.length > 0 ? (
        <ol className="reference-list">
          {list.map((item, index) => (
            <li
              key={item.id || index}
              id={item.id ? `ref-${item.id}` : undefined}
              className="reference-item"
            >
              {item.authors && <span className="reference-authors">{item.authors}</span>}
              {item.year && <span className="reference-year">{item.year}</span>}
              {item.title &&
                (item.url ? (
                  <a className="reference-title" href={item.url} target="_blank" rel="noreferrer">
                    {item.title}
                  </a>
                ) : (
                  <span className="reference-title">{item.title}</span>
                ))}
              {item.source && <span className="reference-source">{item.source}</span>}
              {item.note && <span className="reference-note">{item.note}</span>}
            </li>
          ))}
        </ol>
      ) : (
        children
      )}
    </section>
  );
}
References.displayName = 'References';

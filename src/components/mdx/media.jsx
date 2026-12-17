import React from 'react';
import { createPortal } from 'react-dom';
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

// Charts --------------------------------------------------------------------

const CHART_COLORS = 6;

function chartColor(index) {
  return { '--chart-color': `var(--chart-${(index % CHART_COLORS) + 1})` };
}

function normalizePoints(data) {
  return (Array.isArray(data) ? data : [])
    .map((point, index) => {
      if (typeof point === 'number') return { label: String(index + 1), value: point };
      if (!point || typeof point !== 'object') return null;
      const value = Number(point.value ?? point.y ?? 0);
      return {
        label: String(point.label ?? point.x ?? index + 1),
        value: Number.isFinite(value) ? value : 0
      };
    })
    .filter(Boolean);
}

function niceMax(value) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / magnitude) * magnitude;
}

export function Chart({
  title = '图表',
  type = 'bar',
  data = [],
  series = [],
  labels = [],
  unit = '',
  showValues = true,
  width = 'auto',
  height = 'auto',
  x = 0,
  y = 0,
  position = 'flow'
}) {
  const safeType = ['bar', 'line', 'pie'].includes(type) ? type : 'bar';
  const points = normalizePoints(data);
  const seriesList = (Array.isArray(series) ? series : []).filter(Boolean).map((entry, index) => ({
    name: entry.name || entry.label || `系列 ${index + 1}`,
    colorIndex: index + 1,
    values: (Array.isArray(entry.values) ? entry.values : []).map(value => Number(value) || 0)
  }));
  const allValues = [
    ...points.map(point => point.value),
    ...seriesList.flatMap(entry => entry.values)
  ];
  const max = niceMax(Math.max(1, ...allValues));

  const VIEW_W = 600;
  const VIEW_H = 260;
  const PAD = { top: 22, right: 18, bottom: 40, left: 44 };
  const innerW = VIEW_W - PAD.left - PAD.right;
  const innerH = VIEW_H - PAD.top - PAD.bottom;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(ratio => ({ ratio, value: max * ratio }));

  const body = (() => {
    if (safeType === 'pie') {
      if (!points.length) return null;
      const total = points.reduce((sum, point) => sum + Math.max(0, point.value), 0) || 1;
      const radius = Math.min(innerW, innerH) / 2;
      const cx = PAD.left + innerW / 2;
      const cy = PAD.top + innerH / 2;
      let start = -Math.PI / 2;
      const arcs = points.map((point, index) => {
        const angle = (Math.max(0, point.value) / total) * Math.PI * 2;
        const end = start + angle;
        const x1 = cx + radius * Math.cos(start);
        const y1 = cy + radius * Math.sin(start);
        const x2 = cx + radius * Math.cos(end);
        const y2 = cy + radius * Math.sin(end);
        const largeArc = angle > Math.PI ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
        start = end;
        return <path key={index} className="chart-slice" style={chartColor(index)} d={d} />;
      });
      return (
        <>
          <g className="chart-pie">{arcs}</g>
          <g className="chart-legend">
            {points.map((point, index) => (
              <g key={index} transform={`translate(${PAD.left + 8}, ${PAD.top + index * 22})`}>
                <rect
                  className="chart-legend-swatch"
                  style={chartColor(index)}
                  width="10"
                  height="10"
                  rx="2"
                />
                <text className="chart-legend-label" x="18" y="9">
                  {point.label} · {Math.round((Math.max(0, point.value) / total) * 100)}%
                </text>
              </g>
            ))}
          </g>
        </>
      );
    }

    const grid = (
      <g className="chart-grid">
        {ticks.map((tick, index) => {
          const yPos = PAD.top + innerH - tick.ratio * innerH;
          return (
            <g key={index}>
              <line x1={PAD.left} y1={yPos} x2={PAD.left + innerW} y2={yPos} />
              <text className="chart-axis-value" x={PAD.left - 8} y={yPos + 3}>
                {Math.round(tick.value)}
              </text>
            </g>
          );
        })}
      </g>
    );

    if (safeType === 'line') {
      const count = Math.max(1, seriesList[0]?.values.length || 0, labels.length);
      const stepX = count > 1 ? innerW / (count - 1) : 0;
      const xFor = idx => PAD.left + idx * stepX;
      const yFor = value => PAD.top + innerH - (value / max) * innerH;
      return (
        <>
          {grid}
          {seriesList.map((entry, seriesIndex) => (
            <g key={seriesIndex}>
              <polyline
                className="chart-line"
                pathLength="1"
                style={chartColor(seriesIndex)}
                points={entry.values.map((value, idx) => `${xFor(idx)},${yFor(value)}`).join(' ')}
              />
              {entry.values.map((value, idx) => (
                <circle
                  key={idx}
                  className="chart-point"
                  style={chartColor(seriesIndex)}
                  cx={xFor(idx)}
                  cy={yFor(value)}
                  r="3"
                />
              ))}
            </g>
          ))}
          {(labels.length ? labels : seriesList[0]?.values.map((_, i) => String(i + 1)) || []).map(
            (label, idx) => (
              <text
                key={idx}
                className="chart-axis-label"
                x={xFor(idx)}
                y={VIEW_H - PAD.bottom + 20}
                textAnchor="middle"
              >
                {label}
              </text>
            )
          )}
          <g className="chart-legend">
            {seriesList.map((entry, index) => (
              <g key={index} transform={`translate(${PAD.left + index * 130}, ${PAD.top - 10})`}>
                <rect
                  className="chart-legend-swatch"
                  style={chartColor(index)}
                  width="10"
                  height="10"
                  rx="2"
                />
                <text className="chart-legend-label" x="16" y="9">
                  {entry.name}
                </text>
              </g>
            ))}
          </g>
        </>
      );
    }

    const bars = points.length
      ? points
      : seriesList[0]?.values.map((value, index) => ({
          label: labels[index] || String(index + 1),
          value
        })) || [];
    const barCount = Math.max(1, bars.length);
    const slot = innerW / barCount;
    const barWidth = Math.min(56, slot * 0.6);
    return (
      <>
        {grid}
        {bars.map((bar, index) => {
          const barHeight = (bar.value / max) * innerH;
          const xPos = PAD.left + slot * index + (slot - barWidth) / 2;
          const yPos = PAD.top + innerH - barHeight;
          return (
            <g key={index}>
              <rect
                className="chart-bar"
                style={chartColor(index)}
                x={xPos}
                y={yPos}
                width={barWidth}
                height={Math.max(0, barHeight)}
                rx="3"
              />
              {showValues && (
                <text
                  className="chart-bar-value"
                  x={xPos + barWidth / 2}
                  y={yPos - 6}
                  textAnchor="middle"
                >
                  {bar.value}
                </text>
              )}
              <text
                className="chart-axis-label"
                x={xPos + barWidth / 2}
                y={VIEW_H - PAD.bottom + 20}
                textAnchor="middle"
              >
                {bar.label}
              </text>
            </g>
          );
        })}
      </>
    );
  })();

  return (
    <div
      className={`semantic-chart ${widgetClass(position)}`}
      style={widgetStyle({ width, height, x, y, position })}
    >
      <div className="semantic-widget-head">
        <span>{title}</span>
        <code>
          CHART · {safeType.toUpperCase()}
          {unit ? ` · ${unit}` : ''}
        </code>
      </div>
      {body ? (
        <svg
          className="chart-canvas"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={title}
          preserveAspectRatio="xMidYMid meet"
        >
          {body}
        </svg>
      ) : (
        <div className="chart-empty">没有可绘制的数据</div>
      )}
    </div>
  );
}
Chart.displayName = 'Chart';

// Figures -------------------------------------------------------------------

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 6;
// Module scope: only reads the ZOOM_* constants, so it is stable across renders
// and can be a useCallback dependency without re-creating the callback.
const clampScale = value => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, +value.toFixed(3)));

/**
 * Full-viewport zoom viewer shared by images and diagrams. Rendered through a
 * portal so it escapes the transformed/rotated ancestor surfaces (`position:
 * fixed` would otherwise be contained by them). Supports wheel zoom, drag to
 * pan, double-click to toggle 1x/2x, and Escape to close.
 */
function ZoomOverlay({ title, caption, label, onClose, children, vector = false }) {
  const [scale, setScale] = React.useState(1);
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const [dragging, setDragging] = React.useState(false);
  const stageRef = React.useRef(null);
  const closeRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const movedRef = React.useRef(false);
  const scaleRef = React.useRef(scale);
  scaleRef.current = scale;
  // A vector target (a rendered diagram) receives the zoom as a number and
  // resizes itself; only a raster target (an image) is scaled as a layer.
  const content = typeof children === 'function' ? children(scale) : children;

  const zoomBy = React.useCallback(delta => setScale(value => clampScale(value + delta)), []);
  const reset = React.useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);
  // Cursor-anchored zoom feels wrong at 1x; recentre whenever we return to it.
  const settle = value => {
    if (value <= 1) setOffset({ x: 0, y: 0 });
  };

  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    // React binds `wheel` passively, so preventDefault needs a native listener.
    const onWheel = event => {
      event.preventDefault();
      const next = clampScale(scaleRef.current * Math.exp(-event.deltaY * 0.0015));
      setScale(next);
      settle(next);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  React.useEffect(() => {
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      } else if (event.key === '+' || event.key === '=') zoomBy(0.25);
      else if (event.key === '-' || event.key === '_') zoomBy(-0.25);
      else if (event.key === '0') reset();
    };
    window.addEventListener('keydown', onKeyDown, true);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = overflow;
    };
  }, [onClose, zoomBy, reset]);

  const onPointerDown = event => {
    if (event.target.closest('button')) return;
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      ox: offset.x,
      oy: offset.y
    };
    movedRef.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = event => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!movedRef.current && Math.hypot(dx, dy) < 6) return;
    movedRef.current = true;
    setOffset({ x: drag.ox + dx, y: drag.oy + dy });
  };

  const onPointerUp = event => {
    if (dragRef.current?.id === event.pointerId) {
      dragRef.current = null;
      setDragging(false);
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  };

  return createPortal(
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- clicking the backdrop closes the overlay; keyboard users close with the ✕ button or Esc
    <div
      className="image-zoom-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`放大查看：${title}`}
      onClick={event => {
        if (event.target === event.currentTarget && !movedRef.current) onClose();
      }}
    >
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- pan/zoom stage driven by pointer; the toolbar buttons are the keyboard path */}
      <div
        ref={stageRef}
        className={`image-zoom-stage${dragging ? ' is-dragging' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => {
          const next = scaleRef.current > 1 ? 1 : 2;
          setScale(next);
          settle(next);
        }}
        onClick={event => {
          if (movedRef.current) {
            event.stopPropagation();
            movedRef.current = false;
          }
        }}
      >
        <div
          className="image-zoom-target"
          style={
            vector
              ? { transform: `translate(${offset.x}px, ${offset.y}px)` }
              : { transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }
          }
        >
          {content}
        </div>
      </div>
      {title && (
        <p className="image-zoom-caption">
          {label && <b>{label}</b>}
          {caption}
        </p>
      )}
      <div className="image-zoom-toolbar">
        <button type="button" onClick={() => zoomBy(-0.25)} aria-label="缩小" title="缩小（−）">
          −
        </button>
        <span aria-live="polite">{Math.round(scale * 100)}%</span>
        <button type="button" onClick={() => zoomBy(0.25)} aria-label="放大" title="放大（＋）">
          ＋
        </button>
        <button type="button" onClick={reset} aria-label="重置缩放" title="重置（0）">
          ↺
        </button>
        <button
          type="button"
          ref={closeRef}
          onClick={onClose}
          aria-label="关闭"
          title="关闭（Esc）"
        >
          ✕
        </button>
      </div>
    </div>,
    document.body
  );
}

function ImageZoom({ src, alt, caption, label, onClose }) {
  const title = alt || caption || '图片';
  const imgRef = React.useRef(null);
  // An SVG authored without width/height has no intrinsic width, so `width:auto`
  // inside the shrink-to-fit stage resolves to 0 and the reader opens empty.
  // Such an image gets the viewer's width instead; a bitmap keeps its own.
  const sizeSizelessImage = () => {
    const img = imgRef.current;
    if (!img || !img.complete || !img.naturalWidth) return;
    if (img.getBoundingClientRect().width > 0) return;
    img.style.width = 'min(94vw, 1800px)';
  };
  return (
    <ZoomOverlay title={title} caption={caption || alt} label={label} onClose={onClose}>
      <img ref={imgRef} src={src} alt={alt || ''} draggable="false" onLoad={sizeSizelessImage} />
    </ZoomOverlay>
  );
}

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

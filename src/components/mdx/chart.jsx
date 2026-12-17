import React from 'react';
import { widgetClass, widgetStyle } from './helpers.js';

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

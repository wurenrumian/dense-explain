import React from 'react';

// Presentation Semantic Layer Components (for structuring inside nodes without direct CSS)
export function Compare({ items = [], children }) {
  if (items && items.length > 0) {
    return (
      <div className="semantic-compare-table">
        <table className="compare-grid">
          <thead>
            <tr>
              <th>维度 / 对象</th>
              {items.map((it, idx) => (
                <th key={idx}>{it.label || it.title || `方案 ${idx + 1}`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items[0]?.rows
              ? items[0].rows.map((rowKey, rIdx) => (
                  <tr key={rIdx}>
                    <td className="compare-row-label">{rowKey}</td>
                    {items.map((it, idx) => (
                      <td key={idx}>{it.values?.[rIdx] ?? '-'}</td>
                    ))}
                  </tr>
                ))
              : null}
          </tbody>
        </table>
      </div>
    );
  }
  return <div className="semantic-compare-block">{children}</div>;
}
Compare.displayName = 'Compare';

export function DecisionMatrix({ title = '权衡矩阵', headers = [], rows = [], children }) {
  if (headers.length > 0 && rows.length > 0) {
    return (
      <div className="semantic-decision-matrix">
        {title && <div className="matrix-title">⚖ {title}</div>}
        <table className="matrix-table">
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <div className="semantic-decision-matrix">{children}</div>;
}
DecisionMatrix.displayName = 'DecisionMatrix';

export function Flow({ steps = [], children }) {
  if (steps.length > 0) {
    return (
      <div className="semantic-flow-steps">
        {steps.map((step, idx) => (
          <div key={idx} className="flow-step">
            <span className="step-num">{idx + 1}</span>
            <span className="step-text">
              {typeof step === 'object' ? (
                <>
                  <strong>{step.title || step.label || `步骤 ${idx + 1}`}</strong>
                  {step.description && <small>{step.description}</small>}
                </>
              ) : (
                step
              )}
            </span>
            {idx < steps.length - 1 && <span className="step-arrow">→</span>}
          </div>
        ))}
      </div>
    );
  }
  return <div className="semantic-flow-block">{children}</div>;
}
Flow.displayName = 'Flow';

export function Timeline({ events = [], children }) {
  if (events.length > 0) {
    return (
      <div className="semantic-timeline">
        {events.map((ev, i) => (
          <div key={i} className="timeline-item">
            <div className="timeline-point" />
            <div className="timeline-label">
              {ev.label || ev.time}
              {ev.label && ev.time && <small className="timeline-time">{ev.time}</small>}
            </div>
            <div className="timeline-content">{ev.content || ev.desc}</div>
          </div>
        ))}
      </div>
    );
  }
  return <div className="semantic-timeline">{children}</div>;
}
Timeline.displayName = 'Timeline';

export function FrameworkModel({
  title = '结构化模型',
  type = 'elements',
  elements = [],
  question,
  children
}) {
  const labels = { elements: '要素', stages: '阶段', layers: '层级', cycle: '循环' };
  return (
    <section className={`semantic-framework-model model-${type}`}>
      <div className="framework-model-head">
        <span className="semantic-tag">▦ {title}</span>
        <span className="framework-model-type">{labels[type] || type}</span>
      </div>
      {question && <div className="framework-model-question">{question}</div>}
      {elements.length > 0 ? (
        <div className="framework-model-elements">
          {elements.map((element, index) => (
            <div className="framework-model-element" key={index}>
              <span className="framework-model-index">{String(index + 1).padStart(2, '0')}</span>
              <strong>{element.title || element.label || element.name}</strong>
              {element.description && <span>{element.description}</span>}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
FrameworkModel.displayName = 'FrameworkModel';

export function MatrixModel({
  title = '二维矩阵',
  xLabel = '横轴',
  yLabel = '纵轴',
  cells = [],
  children
}) {
  return (
    <section className="semantic-model-matrix">
      <div className="framework-model-head">
        <span className="semantic-tag">▦ {title}</span>
      </div>
      {cells.length > 0 ? (
        <div className="model-matrix-grid">
          <div className="model-matrix-axis model-matrix-y">{yLabel}</div>
          <div className="model-matrix-axis model-matrix-x">{xLabel}</div>
          {cells.map((cell, index) => (
            <div className={`model-matrix-cell tone-${cell.tone || 'info'}`} key={index}>
              <strong>{cell.title || cell.label}</strong>
              {cell.description && <span>{cell.description}</span>}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
MatrixModel.displayName = 'MatrixModel';

export function FormulaModel({ title = '公式模型', formula, variables = [], children }) {
  return (
    <section className="semantic-model-formula">
      <div className="framework-model-head">
        <span className="semantic-tag">∑ {title}</span>
      </div>
      {formula && (
        <div className="model-formula-expression">
          <code>{formula}</code>
        </div>
      )}
      {variables.length > 0 ? (
        <dl className="model-formula-variables">
          {variables.map((variable, index) => (
            <React.Fragment key={index}>
              <dt>{variable.symbol || variable.name}</dt>
              <dd>{variable.description || variable.value}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : (
        children
      )}
    </section>
  );
}
FormulaModel.displayName = 'FormulaModel';

export function PyramidModel({ title = '金字塔模型', levels = [], children }) {
  return (
    <section className="semantic-model-pyramid">
      <div className="framework-model-head">
        <span className="semantic-tag">△ {title}</span>
      </div>
      {levels.length > 0 ? (
        <div className="model-pyramid-levels">
          {levels.map((level, index) => (
            <div
              className="model-pyramid-level"
              key={index}
              style={{ '--pyramid-width': `${Math.max(38, 100 - index * 12)}%` }}
            >
              <strong>{level.title || level.label}</strong>
              {level.description && <span>{level.description}</span>}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
PyramidModel.displayName = 'PyramidModel';

export function FunnelModel({ title = '漏斗模型', steps = [], children }) {
  return (
    <section className="semantic-model-funnel">
      <div className="framework-model-head">
        <span className="semantic-tag">▽ {title}</span>
      </div>
      {steps.length > 0 ? (
        <div className="model-funnel-steps">
          {steps.map((step, index) => (
            <div
              className="model-funnel-step"
              key={index}
              style={{ '--funnel-width': `${Math.max(40, 100 - index * 12)}%` }}
            >
              <strong>{step.title || step.label}</strong>
              {step.description && <span>{step.description}</span>}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </section>
  );
}
FunnelModel.displayName = 'FunnelModel';

export function Tradeoff({ title = '工程权衡', options = [], children }) {
  return (
    <div className="semantic-tradeoff">
      <div className="semantic-tag">⚖ {title}</div>
      {options.length > 0 ? (
        <div className="tradeoff-options">
          {options.map((option, index) => (
            <div className="tradeoff-option" key={index}>
              <strong>{option.name || option.label || `方案 ${index + 1}`}</strong>
              {option.benefit && (
                <span>
                  <b>收益</b>
                  {option.benefit}
                </span>
              )}
              {option.cost && (
                <span>
                  <b>代价</b>
                  {option.cost}
                </span>
              )}
              {option.when && (
                <span>
                  <b>适用</b>
                  {option.when}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
Tradeoff.displayName = 'Tradeoff';

/**
 * Neutral semantic table. `Compare` and `DecisionMatrix` carry an argument;
 * this is the plain tabular form for data that has no comparative stance.
 */
export function DataTable({ title, caption, headers = [], rows = [], children }) {
  const head = Array.isArray(headers) ? headers : [];
  const body = Array.isArray(rows) ? rows : [];
  const hasData = head.length > 0 || body.length > 0;
  return (
    <figure className="semantic-data-table">
      {title && (
        <div className="framework-model-head">
          <span className="semantic-tag">▤ {title}</span>
          <code>TABLE</code>
        </div>
      )}
      {hasData ? (
        <div className="data-table-scroll">
          <table className="data-table">
            {head.length > 0 && (
              <thead>
                <tr>
                  {head.map((cell, index) => (
                    <th key={index}>{cell}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {body.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {(Array.isArray(row) ? row : [row]).map((cell, cellIndex) => (
                    <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="data-table-scroll data-table-rich">{children}</div>
      )}
      {caption && <figcaption className="data-table-caption">{caption}</figcaption>}
    </figure>
  );
}
DataTable.displayName = 'DataTable';

/**
 * States plus transitions. `Flow` is linear and `Timeline` is chronological;
 * a state machine expresses cycles, guarded transitions and terminal states.
 */
export function StateMachine({
  title = '状态机',
  initial,
  states = [],
  transitions = [],
  children
}) {
  const list = Array.isArray(states) ? states.filter(Boolean) : [];
  const edges = Array.isArray(transitions) ? transitions.filter(Boolean) : [];
  return (
    <section className="semantic-state-machine">
      <div className="framework-model-head">
        <span className="semantic-tag">⇄ {title}</span>
        {initial && <code>INITIAL · {initial}</code>}
      </div>
      {list.length > 0 ? (
        <>
          <div className="state-machine-states">
            {list.map((state, index) => (
              <div
                key={state.id || index}
                className={`state-node${state.terminal ? ' is-terminal' : ''}${state.id === initial ? ' is-initial' : ''}`}
              >
                <strong>{state.label || state.id}</strong>
                {state.description && <span>{state.description}</span>}
              </div>
            ))}
          </div>
          {edges.length > 0 && (
            <ul className="state-machine-transitions">
              {edges.map((edge, index) => (
                <li key={index}>
                  <span className="state-from">{edge.from}</span>
                  <span className="state-arrow">{edge.event ? `—${edge.event}→` : '→'}</span>
                  <span className="state-to">{edge.to}</span>
                  {edge.guard && <small>[{edge.guard}]</small>}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        children
      )}
    </section>
  );
}
StateMachine.displayName = 'StateMachine';

export function Metric({ label, value, unit, delta, trend, note }) {
  const safeTrend = ['up', 'down', 'flat'].includes(trend)
    ? trend
    : typeof delta === 'string' && delta.trim().startsWith('-')
      ? 'down'
      : delta
        ? 'up'
        : null;
  return (
    <div className="semantic-metric">
      {label && <div className="metric-label">{label}</div>}
      <div className="metric-value">
        {value}
        {unit && <span className="metric-unit">{unit}</span>}
      </div>
      {delta && <div className={`metric-delta trend-${safeTrend || 'flat'}`}>{delta}</div>}
      {note && <div className="metric-note">{note}</div>}
    </div>
  );
}
Metric.displayName = 'Metric';

function DecisionBranch({ node, depth }) {
  if (!node) return null;
  const kids = Array.isArray(node.branches) ? node.branches.filter(Boolean) : [];
  return (
    <li className={`decision-branch tone-${node.tone || 'info'}`}>
      <div className="decision-node">
        {node.condition && <span className="decision-condition">{node.condition}</span>}
        {node.outcome && <strong className="decision-outcome">{node.outcome}</strong>}
        {node.note && <small>{node.note}</small>}
      </div>
      {kids.length > 0 && (
        <ul className="decision-children">
          {kids.map((child, index) => (
            <DecisionBranch key={index} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Branching decision paths with conditions — distinct from a linear Flow. */
export function DecisionTree({ title = '决策路径', question, branches = [], children }) {
  const list = Array.isArray(branches) ? branches.filter(Boolean) : [];
  return (
    <section className="semantic-decision-tree">
      <div className="framework-model-head">
        <span className="semantic-tag">⑂ {title}</span>
        <code>DECISION</code>
      </div>
      {question && <div className="decision-question">{question}</div>}
      {list.length > 0 ? (
        <ul className="decision-tree-root">
          {list.map((branch, index) => (
            <DecisionBranch key={index} node={branch} depth={0} />
          ))}
        </ul>
      ) : (
        children
      )}
    </section>
  );
}
DecisionTree.displayName = 'DecisionTree';

/** Reinforcing or balancing feedback loop, closing back on its first node. */
export function FeedbackLoop({ title = '反馈回路', type = 'reinforcing', nodes = [], children }) {
  const list = Array.isArray(nodes) ? nodes.filter(Boolean) : [];
  const safeType = type === 'balancing' ? 'balancing' : 'reinforcing';
  const polarity = safeType === 'balancing' ? '−' : '+';
  return (
    <section className={`semantic-feedback-loop loop-${safeType}`}>
      <div className="framework-model-head">
        <span className="semantic-tag">↻ {title}</span>
        <code>{safeType === 'balancing' ? 'BALANCING' : 'REINFORCING'}</code>
      </div>
      {list.length > 0 ? (
        <div className="feedback-loop-track">
          {list.map((node, index) => (
            <React.Fragment key={index}>
              <div className="feedback-node">
                <strong>{node.label || node.title}</strong>
                {node.description && <span>{node.description}</span>}
              </div>
              {index < list.length - 1 && (
                <span className="feedback-arrow" aria-hidden="true">
                  {polarity}
                </span>
              )}
            </React.Fragment>
          ))}
          <span className="feedback-return" aria-hidden="true">
            {polarity} ↺
          </span>
        </div>
      ) : (
        children
      )}
    </section>
  );
}
FeedbackLoop.displayName = 'FeedbackLoop';

export function PropertyList({ title, items = [], children }) {
  const entries = Array.isArray(items) ? items.filter(Boolean) : [];
  return (
    <section className="semantic-property-list">
      {title && <div className="semantic-tag">≡ {title}</div>}
      {entries.length > 0 ? (
        <dl className="property-list">
          {entries.map((item, index) => {
            const entry = typeof item === 'string' ? { name: item } : item;
            return (
              <div className="property-row" key={index}>
                <dt className="property-name">{entry.name ?? entry.label ?? entry.key}</dt>
                <dd className="property-value">
                  {entry.value}
                  {entry.note && <small className="property-note">{entry.note}</small>}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : (
        children
      )}
    </section>
  );
}
PropertyList.displayName = 'PropertyList';

/** An explicit nested hierarchy, distinct from the relational graph views. */
function TreeBranch({ node, depth }) {
  if (!node) return null;
  const children = Array.isArray(node.children) ? node.children.filter(Boolean) : [];
  return (
    <li className="tree-branch" data-depth={depth}>
      <div className="tree-node">
        <span className="tree-label">{node.label ?? node.title}</span>
        {node.description && <span className="tree-desc">{node.description}</span>}
      </div>
      {children.length > 0 && (
        <ul className="tree-children">
          {children.map((child, index) => (
            <TreeBranch node={child} depth={depth + 1} key={index} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function TreeView({ title, items = [], children }) {
  const roots = Array.isArray(items) ? items.filter(Boolean) : [];
  return (
    <section className="semantic-tree" data-component="TreeView">
      {title && <div className="semantic-tag">⌗ {title}</div>}
      {roots.length > 0 ? (
        <ul className="tree-root">
          {roots.map((node, index) => (
            <TreeBranch node={node} depth={0} key={index} />
          ))}
        </ul>
      ) : (
        children
      )}
    </section>
  );
}
TreeView.displayName = 'TreeView';

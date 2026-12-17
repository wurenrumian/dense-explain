/**
 * Remark plugin: wrap GFM tables in `<DataTable>`.
 *
 * Hand-authored `.mdx` documents keep their real MDX (components are not
 * flattened), so the text-level converter's table upgrade never runs. This
 * plugin closes that gap at the AST level: every Markdown table becomes a
 * `<DataTable>` whose children are the original table nodes. Cells therefore
 * keep inline formatting (code, links, emphasis, alignment), unlike the
 * string-valued `headers`/`rows` form the converter emits for `.md` files.
 *
 * Tables already inside a table-shaped component are left alone: those
 * components render their own table from props.
 *
 * A wrapped table also widens its enclosing `<ScrollSection>` (unless the
 * author set `wide` explicitly), matching the `.md` direct converter, which
 * widens sections that hold a table. Without this, the same table would look
 * full-width after `.md` conversion and stay in the 880px column in `.mdx`.
 */

const TABLE_COMPONENTS = new Set(['DataTable', 'Compare', 'DecisionMatrix']);

/** Marks the nearest enclosing `<ScrollSection>` as `wide` unless it has `wide`. */
function widenSection(ancestors) {
  const section = [...ancestors]
    .reverse()
    .find(ancestor => ancestor.type === 'mdxJsxFlowElement' && ancestor.name === 'ScrollSection');
  if (!section) return;
  const attributes = Array.isArray(section.attributes) ? section.attributes : [];
  const hasWide = attributes.some(
    attribute => attribute.type === 'mdxJsxAttribute' && attribute.name === 'wide'
  );
  if (hasWide) return;
  section.attributes = [...attributes, { type: 'mdxJsxAttribute', name: 'wide', value: null }];
}

/**
 * Replaces table nodes in place. `ancestors` is the chain of enclosing nodes,
 * innermost last, so a table inside `<DataTable>` (or another table component)
 * is not wrapped a second time.
 */
function upgrade(node, ancestors) {
  if (!node || typeof node !== 'object') return;

  if (node.type === 'table') {
    const parent = ancestors[ancestors.length - 1];
    const insideComponent = ancestors.some(
      ancestor => ancestor.type === 'mdxJsxFlowElement' && TABLE_COMPONENTS.has(ancestor.name)
    );
    if (parent && Array.isArray(parent.children) && !insideComponent) {
      const index = parent.children.indexOf(node);
      if (index >= 0) {
        parent.children[index] = {
          type: 'mdxJsxFlowElement',
          name: 'DataTable',
          attributes: [],
          children: [node],
          position: node.position
        };
        widenSection(ancestors);
      }
    }
    return;
  }

  if (!Array.isArray(node.children)) return;
  for (const child of node.children) upgrade(child, [...ancestors, node]);
}

/** @type {import('unified').Plugin<[options?: {enabled?: boolean | (() => boolean)}]>} */
export function remarkDataTables(options = {}) {
  return tree => {
    const enabled =
      typeof options.enabled === 'function' ? options.enabled() : options.enabled !== false;
    if (!enabled) return;
    upgrade(tree, []);
  };
}

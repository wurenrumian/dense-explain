import * as jsxRuntime from 'react/jsx-runtime';

const FunctionBody = Object.getPrototypeOf(async function () {}).constructor;

/**
 * Evaluates an MDX module compiled with `outputFormat: 'function-body'`.
 *
 * The whole `react/jsx-runtime` namespace is handed to the module, not just
 * `{ jsx, jsxs }`: MDX also destructures `Fragment` from that argument. Passing
 * only the two factories leaves `Fragment` undefined, so a document whose first
 * child is a fragment (every compiled note) renders as React's "element type is
 * invalid" and the page stays blank.
 */
export async function evaluateDocument(code) {
  return new FunctionBody(String(code))(jsxRuntime);
}

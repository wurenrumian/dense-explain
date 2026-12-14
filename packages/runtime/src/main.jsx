import React from 'react';
import ReactDOM from 'react-dom/client';
import { jsx, jsxs } from 'react/jsx-runtime';
import { ScrollApp } from '@de/app/ScrollApp.jsx';
import '@de/styles/concept-explain.css';

/**
 * Content-independent scroll renderer.
 *
 * `code` is an MDX module compiled with `outputFormat: 'function-body'` (see
 * `@mdx-js/mdx`): a function body whose first argument is the JSX runtime and
 * whose return value is `{ default: MDXContent }`. Components come from
 * `ScrollApp`, which hands its own component map to the document, so the
 * compiled page never imports anything.
 */
const FunctionBody = Object.getPrototypeOf(async function () {}).constructor;

export async function mount(code, options = {}) {
  const root = document.getElementById(options.rootId || 'root');
  if (!root) throw new Error('dense-explain: #root not found');

  try {
    const module = await new FunctionBody(String(code))({ jsx, jsxs });
    const Document = module.default;
    ReactDOM.createRoot(root).render(
      <React.StrictMode>
        <ScrollApp
          Document={Document}
          defaultMode={options.defaultMode || 'system'}
          appearanceStorageKey={options.appearanceStorageKey}
          showModeOptions={options.showModeOptions === true}
        />
      </React.StrictMode>
    );
  } catch (error) {
    root.innerHTML = '';
    const box = document.createElement('pre');
    box.className = 'dense-explain-error';
    box.textContent = `dense-explain 渲染失败：\n${error && error.stack ? error.stack : String(error)}`;
    root.append(box);
    throw error;
  }
}

// The bundle's own name (`DenseExplain`, set by the IIFE build) is the global
// the page calls; assigning `globalThis.DenseExplain` here would be overwritten
// by the IIFE result, so exports are the only surface.
export const debug = { React, ScrollApp };

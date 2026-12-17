import katex from 'katex';
import 'katex/dist/katex.min.css';

const addons = (globalThis.__DE_ADDONS__ = globalThis.__DE_ADDONS__ || {});
addons.katex = katex;
